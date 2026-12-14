import { readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { env } from '../config';
import { db, sqlite } from '../db/client';
import * as t from '../db/schema';
import { flushAllOutput } from '../events/coalesce';
import { eventLog } from '../events/log';
import { executions } from '../executions/service';
import { selector } from '../models/selector';
import { seedModels } from '../models/seed';
import { seedPromptJobs } from '../maintenance/service';
import { reconciler } from '../orchestration/reconciler';
import { systemState } from './state';
import { stopBackups } from './backup';

function pidAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }
}

function sleepSync(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function procCmdline(pid: number): string {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
  } catch {
    return '';
  }
}

// The recorded pid may have been recycled while the factory was down.
// Only kill a process group that still looks like an agent (its command
// line names the configured OpenCode binary); otherwise leave it alone
// and let a human decide via an intervention instead.
export function processLooksLikeAgent(pid: number): boolean {
  const markers = new Set(['opencode', basename(env.OPENCODE_BIN)]);
  const matches = (text: string) => [...markers].some((marker) => marker && text.includes(marker));
  if (matches(procCmdline(pid))) return true;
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
      if (matches(procCmdline(Number(entry)))) return true;
    }
  } catch {
    // /proc unavailable: fall through to the leader check above.
  }
  return false;
}

type OrphanOutcome = 'dead' | 'killed' | 'not-agent' | 'survived';

function killOrphan(pid: number | null): OrphanOutcome {
  if (!pid || !pidAlive(pid)) return 'dead';
  if (!processLooksLikeAgent(pid)) return 'not-agent';
  const signal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig);
    } catch {
      try {
        process.kill(pid, sig);
      } catch {
        // Process already gone.
      }
    }
  };
  signal('SIGTERM');
  // Wait (bounded) so a restarted reconciler cannot dispatch into the same
  // worktree while the orphan agent is still dying.
  const deadline = Date.now() + 5_000;
  while (pidAlive(pid) && Date.now() < deadline) sleepSync(100);
  if (pidAlive(pid)) {
    signal('SIGKILL');
    const killDeadline = Date.now() + 3_000;
    while (pidAlive(pid) && Date.now() < killDeadline) sleepSync(100);
  }
  return pidAlive(pid) ? 'survived' : 'killed';
}

export function recover(): { crashed: number } {
  const running = db.select().from(t.executions)
    .where(sql`${t.executions.status} in ('starting','running')`)
    .all();
  const stranded = new Map<string, OrphanOutcome>();
  for (const execution of running) {
    const outcome = killOrphan(execution.pid);
    if (outcome === 'survived' || outcome === 'not-agent') {
      stranded.set(execution.projectId, outcome);
    }
    db.update(t.executions).set({
      status: 'crashed',
      error: 'recovered after restart',
      endedAt: new Date(),
    }).where(eq(t.executions.id, execution.id)).run();
    selector.releaseForExecution(execution.id);
  }

  // An agent that could not be identified or killed must never share its
  // worktree with a fresh execution: block the lane for a human instead.
  // (The bulk idle-reset below only touches transient states, not blocked.)
  for (const [projectId, outcome] of stranded) {
    const reason = outcome === 'survived' ? 'orphan_survived_restart' : 'orphan_unverified';
    const message = outcome === 'survived'
      ? 'previous agent process is still running after restart; lane blocked so it cannot share the worktree with a new execution'
      : 'recorded agent pid no longer looks like an agent process (pid may have been reused); lane blocked for a human decision';
    db.update(t.projects).set({
      state: 'blocked',
      currentExecutionId: null,
      lastError: message,
      updatedAt: new Date(),
    }).where(eq(t.projects.id, projectId)).run();
    const execution = running.find((candidate) => candidate.projectId === projectId);
    const id = ulid();
    db.insert(t.interventions).values({
      id,
      projectId,
      taskId: execution?.taskId ?? null,
      executionId: execution?.id ?? null,
      reason,
      details: { pid: execution?.pid ?? null, message },
    }).run();
    eventLog.append({
      projectId,
      type: 'intervention.created',
      payload: { interventionId: id, reason },
    });
  }

  db.update(t.projects).set({
    state: 'idle',
    currentTaskId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
    updatedAt: new Date(),
  }).where(sql`${t.projects.state} in (
    'selecting','preparing','executing','checking','reviewing','verifying','committing','advancing'
  )`).run();

  db.update(t.tasks).set({
    status: 'pending',
    currentExecutionId: null,
    updatedAt: new Date(),
  }).where(sql`${t.tasks.status} in ('active','checking','reviewing','verifying')`).run();

  db.update(t.verificationRuns).set({
    status: 'error',
    endedAt: new Date(),
    summary: { v: 1, suites: [], note: 'interrupted by restart' },
  }).where(eq(t.verificationRuns.status, 'running')).run();

  const tasks = db.select().from(t.tasks).all();
  for (const task of tasks) {
    if (task.meta.review?.outcome === 'pending') {
      db.update(t.tasks).set({
        meta: { ...task.meta, review: { ...task.meta.review, outcome: 'error' } },
        updatedAt: new Date(),
      }).where(eq(t.tasks.id, task.id)).run();
    }
  }

  selector.recomputeConcurrency();
  seedModels();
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
  await executions.stopAll(signal);
  flushAllOutput();
  const running = db.select().from(t.executions)
    .where(sql`${t.executions.status} in ('starting','running')`)
    .all();
  for (const execution of running) {
    db.update(t.executions).set({
      status: 'crashed',
      error: `shutdown: ${signal}`,
      endedAt: new Date(),
    }).where(eq(t.executions.id, execution.id)).run();
    selector.releaseForExecution(execution.id);
  }
  sqlite.close();
}
