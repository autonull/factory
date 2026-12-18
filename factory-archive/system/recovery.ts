import { readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { ACTIVE_EXEC_STATUSES, ACTIVE_TURN_STATUSES } from '@factory/shared';
import { eq, inArray, sql } from 'drizzle-orm';
import { env } from '../config';
import { db, sqlite } from '../db/client';
import { patchProject, patchTurn } from '../db/queries';
import * as t from '../db/schema';
import { flushAllOutput } from '../events/coalesce';
import { executions } from '../executions/service';
import { selector } from '../models/selector';
import { seedModels } from '../models/seed';
import { seedPromptJobs } from '../maintenance/service';
import { insertIntervention } from '../orchestration/handlers/shared';
import { reconciler } from '../orchestration/reconciler';
import { systemState } from './state';
import { stopBackups } from './backup';
import { stopRetention } from './retention';
import { killProcessGroupByPid, pidAlive, procCmdline, processGroupAlive } from './process';

const pidOrGroupAlive = (pid: number) => pidAlive(pid) || processGroupAlive(pid);

function sleepSync(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// The recorded pid may have been recycled while the factory was down.
// Only kill a process group that still looks like an agent (its command
// line names the configured OpenCode binary); otherwise leave it alone
// and let a human decide via an intervention instead.
function processLooksLikeAgent(pid: number): boolean {
  const markers = new Set(['opencode', basename(env.OPENCODE_BIN)]);
  const matches = (text: string) => [...markers].some((marker) => marker && text.includes(marker));
  if (matches(procCmdline(pid) ?? '')) return true;
  // The leader may already be gone while group members remain.
  try {
    for (const entry of readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      let stat: string;
      try {
        stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
      } catch {
        continue;
      }
      const rest = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/);
      if (Number(rest[2]) !== pid) continue; // pgrp field
      if (matches(procCmdline(Number(entry)) ?? '')) return true;
    }
  } catch {
    // /proc unavailable: fall through to the leader check above.
  }
  return false;
}

type OrphanOutcome = 'dead' | 'killed' | 'not-agent' | 'survived';

function killOrphan(pid: number | null): OrphanOutcome {
  if (!pid || !pidOrGroupAlive(pid)) return 'dead';
  if (!processLooksLikeAgent(pid)) return 'not-agent';
  const signal = (sig: NodeJS.Signals) => killProcessGroupByPid(pid, sig);
  signal('SIGTERM');
  // Wait (bounded) so a restarted reconciler cannot dispatch into the same
  // worktree while the orphan agent is still dying.
  const deadline = Date.now() + 5_000;
  while (pidOrGroupAlive(pid) && Date.now() < deadline) sleepSync(100);
  if (pidOrGroupAlive(pid)) {
    signal('SIGKILL');
    const killDeadline = Date.now() + 3_000;
    while (pidOrGroupAlive(pid) && Date.now() < killDeadline) sleepSync(100);
  }
  return pidOrGroupAlive(pid) ? 'survived' : 'killed';
}

/** Mark a still-active execution crashed (restart/shutdown) and free its slot. */
function markCrashed(execution: { id: string }, error: string) {
  db.update(t.executions).set({
    status: 'crashed',
    error,
    endedAt: new Date(),
  }).where(eq(t.executions.id, execution.id)).run();
  selector.releaseForExecution(execution.id);
}

export function recover(): { crashed: number } {
  const running = db.select().from(t.executions)
    .where(inArray(t.executions.status, ACTIVE_EXEC_STATUSES))
    .all();
  const stranded = new Map<string, OrphanOutcome>();
  for (const execution of running) {
    const outcome = killOrphan(execution.pid);
    if (outcome === 'survived' || outcome === 'not-agent') {
      stranded.set(execution.projectId, outcome);
    }
    markCrashed(execution, 'recovered after restart');
  }

  // An agent that could not be identified or killed must never share its
  // worktree with a fresh execution: block the lane for a human instead.
  // (The bulk idle-reset below only touches transient states, not blocked.)
  for (const [projectId, outcome] of stranded) {
    const reason = outcome === 'survived' ? 'orphan_survived_restart' : 'orphan_unverified';
    const message = outcome === 'survived'
      ? 'previous agent process is still running after restart; lane blocked so it cannot share the worktree with a new execution'
      : 'recorded agent pid no longer looks like an agent process (pid may have been reused); lane blocked for a human decision';
    patchProject(projectId, {
      state: 'blocked',
      currentExecutionId: null,
      lastError: message,
    });
    const execution = running.find((candidate) => candidate.projectId === projectId);
    insertIntervention({
      projectId,
      turnId: execution?.turnId ?? null,
      executionId: execution?.id ?? null,
      reason,
      details: { pid: execution?.pid ?? null, message },
    });
  }

  db.update(t.projects).set({
    state: 'idle',
    currentTurnId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
    updatedAt: new Date(),
  }).where(sql`${t.projects.state} in (
    'selecting','preparing','executing','checking','reviewing','verifying','committing','advancing'
  )`).run();

  db.update(t.turns).set({
    status: 'pending',
    currentExecutionId: null,
    updatedAt: new Date(),
  }).where(inArray(t.turns.status, ACTIVE_TURN_STATUSES)).run();

  db.update(t.verificationRuns).set({
    status: 'error',
    endedAt: new Date(),
    summary: { v: 1, suites: [], note: 'interrupted by restart' },
  }).where(eq(t.verificationRuns.status, 'running')).run();

  const tasks = db.select().from(t.turns).all();
  for (const task of tasks) {
    if (task.meta.review?.outcome === 'pending') {
      patchTurn(task.id, {
        meta: { ...task.meta, review: { ...task.meta.review, outcome: 'error' } },
      });
    }
  }

  selector.recomputeConcurrency();
  seedModels();
  // Ensure providers are healthy (recovery may leave them unknown)
  db.update(t.providers).set({ health: 'healthy', updatedAt: new Date() }).run();
  // Built-in prompt jobs are config-seeded per project; heal rows
  // registered before seeding-on-register existed (idempotent).
  for (const project of db.select({ id: t.projects.id }).from(t.projects).all()) {
    seedPromptJobs(project.id);
  }
  return { crashed: running.length };
}

export async function shutdown(signal: string) {
  systemState.stop();
  reconciler.stop();
  stopBackups();
  stopRetention();
  await executions.stopAll(signal);
  flushAllOutput();
  const running = db.select().from(t.executions)
    .where(inArray(t.executions.status, ACTIVE_EXEC_STATUSES))
    .all();
  for (const execution of running) {
    markCrashed(execution, `shutdown: ${signal}`);
  }
  sqlite.close();
}
