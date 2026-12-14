import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { ulid } from 'ulid';
import type {
  Project, Suite, VerificationRun, VerificationStatus, VerificationSummary,
} from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { env } from '../config';
import { findActiveExecution, loadProject, patchTaskMeta } from '../db/queries';
import { AppError } from '../errors';
import { eventLog } from '../events/log';
import { changedFiles, headSha } from '../git/ops';
import { kick } from '../runtime';
import { inputHash } from './hash';
import { runSuites } from './runner';

const REUSABLE: VerificationStatus[] = ['passed', 'failed', 'partial'];

// Live runs by id so pause/stop/delete can abort suites instead of
// letting them overlap a fresh agent execution in the same worktree.
const activeRuns = new Map<string, AbortController>();

export function abortVerificationForProject(projectId: string): void {
  const running = db.select({ id: t.verificationRuns.id }).from(t.verificationRuns)
    .where(and(
      eq(t.verificationRuns.projectId, projectId),
      eq(t.verificationRuns.status, 'running'),
    ))
    .all();
  for (const run of running) activeRuns.get(run.id)?.abort('aborted by operator');
}

function configExtra(project: Project): string {
  return JSON.stringify({
    env: Object.fromEntries(Object.entries(project.config.env).toSorted()),
    requiredSuites: [...project.config.verificationRequiredSuites].toSorted(),
  });
}

export interface BeginVerificationResult {
  run: VerificationRun;
  reused: boolean;
  suites: Suite[];
}

function suitesFor(project: Project): Suite[] {
  const detected = project.meta.detected as { suites?: Suite[] } | undefined;
  if (!Array.isArray(detected?.suites)) return [];
  const timeoutMs = project.config.verificationTimeoutMs;
  return detected.suites.map((suite) => (
    timeoutMs && timeoutMs > 0 ? { ...suite, timeoutMs } : suite
  ));
}

function findReusable(projectId: string, hash: string) {
  const cutoff = new Date(Date.now() - env.VERIFICATION_REUSE_DAYS * 24 * 60 * 60 * 1000);
  return db.select().from(t.verificationRuns)
    .where(and(
      eq(t.verificationRuns.projectId, projectId),
      eq(t.verificationRuns.inputHash, hash),
      inArray(t.verificationRuns.status, REUSABLE),
      gte(t.verificationRuns.startedAt, cutoff),
    ))
    .orderBy(desc(t.verificationRuns.startedAt))
    .get() as VerificationRun | undefined;
}

function patchVerificationMeta(taskId: string | null, run: VerificationRun) {
  if (!taskId) return;
  const status = run.status === 'running' ? 'pending'
    : run.status === 'partial' ? 'failed'
    : run.status;
  patchTaskMeta(taskId, {
    verification: { status, runId: run.id },
  });
}

function finish(
  runId: string,
  status: VerificationStatus,
  summary: VerificationSummary,
  error?: string,
) {
  const run = db.update(t.verificationRuns).set({
    status,
    summary: error ? { ...summary, note: summary.note ?? error } : summary,
    endedAt: new Date(),
  }).where(eq(t.verificationRuns.id, runId)).returning().all()[0] as VerificationRun | undefined;
  if (!run) return;

  patchVerificationMeta(run.taskId, run);
  eventLog.append({
    projectId: run.projectId,
    type: 'verification.finished',
    payload: {
      runId: run.id,
      status: run.status,
      suites: run.summary?.suites.map((suite) => ({
        name: suite.name,
        status: suite.status ?? (suite.failed > 0 ? 'failed' : 'passed'),
      })) ?? [],
    },
  });
  kick();
}

export function beginVerification(
  projectId: string,
  trigger: 'initial' | 'gate' | 'manual' = 'gate',
  force = false,
): BeginVerificationResult {
  const project = loadProject(projectId);
  if (!project) throw new AppError(404, 'project not found', 'not_found');

  // Manual runs race agent edits in the same worktree; the gate path
  // (trigger 'gate') only runs with no active execution by construction.
  if (trigger === 'manual' && findActiveExecution(projectId)) {
    throw new AppError(
      409,
      'an execution is active in this project — wait for it to finish before running verification manually',
      'execution_active',
    );
  }

  const suites = suitesFor(project);

  // Never run two suite sets concurrently in one worktree: a manual run
  // while the gate is running returns the in-flight run (unless forced).
  if (!force) {
    const running = db.select().from(t.verificationRuns)
      .where(and(
        eq(t.verificationRuns.projectId, project.id),
        eq(t.verificationRuns.status, 'running'),
      ))
      .orderBy(desc(t.verificationRuns.startedAt))
      .get() as VerificationRun | undefined;
    if (running) return { run: running, reused: false, suites };
  }

  const baseSha = headSha(project.repoPath);
  const hash = inputHash(project.repoPath, suites, baseSha, configExtra(project));

  if (!force) {
    const reused = findReusable(project.id, hash);
    if (reused) {
      db.update(t.projects)
        .set({ currentVerificationRunId: reused.id, updatedAt: new Date() })
        .where(eq(t.projects.id, project.id))
        .run();
      patchVerificationMeta(reused.taskId, reused);
      eventLog.append({
        projectId: project.id,
        type: 'verification.reused',
        payload: { runId: reused.id, status: reused.status, inputHash: hash },
      });
      return { run: reused, reused: true, suites };
    }
  }

  const id = ulid();
  const taskId = project.currentTaskId;
  const row = db.insert(t.verificationRuns).values({
    id,
    projectId: project.id,
    taskId,
    trigger,
    baseSha,
    inputHash: hash,
    status: suites.length === 0 ? 'skipped' : 'running',
    ...(suites.length === 0
      ? {
          summary: { v: 1, suites: [], note: 'no suites detected' } satisfies VerificationSummary,
          endedAt: new Date(),
        }
      : {}),
  }).returning().all()[0] as VerificationRun;

  db.update(t.projects)
    .set({ currentVerificationRunId: id, updatedAt: new Date() })
    .where(eq(t.projects.id, project.id))
    .run();
  patchVerificationMeta(taskId, row);

  if (suites.length === 0) {
    eventLog.append({
      projectId: project.id,
      type: 'verification.finished',
      payload: { runId: id, status: 'skipped', suites: [] },
    });
    kick();
    return { run: row, reused: false, suites };
  }

  eventLog.append({
    projectId: project.id,
    type: 'verification.started',
    payload: { runId: id, trigger, suites: suites.map((suite) => suite.name) },
  });

  const controller = new AbortController();
  activeRuns.set(id, controller);
  void runSuites(project.repoPath, suites, project.config.env, controller.signal)
    .then((result) => {
      // Rehash at finish: edits (or commits) during the run invalidate
      // the result — a passed gate must never commit untested content.
      let status = result.status;
      let summary = result.summary;
      if (controller.signal.aborted) {
        status = 'error';
        summary = { ...summary, note: summary.note ?? 'aborted' };
      } else if (status !== 'error') {
        try {
          const current = loadProject(projectId);
          const now = current
            ? inputHash(current.repoPath, suites, baseSha, configExtra(current))
            : null;
          if (now !== hash) {
            status = 'error';
            summary = {
              ...summary,
              note: 'work tree changed during verification — result discarded',
            };
          }
        } catch (error) {
          status = 'error';
          summary = {
            ...summary,
            note: `verification recheck failed: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
      }
      finish(id, status, summary);
    })
    .catch((error: Error) => finish(
      id,
      'error',
      { v: 1, suites: [], note: error.message },
      error.message,
    ))
    .finally(() => activeRuns.delete(id));

  return { run: row, reused: false, suites };
}

export function requiredSatisfied(project: Project, run: VerificationRun | null): boolean {
  if (!run) return false;
  if (run.status === 'error' || run.status === 'failed' || run.status === 'partial') return false;
  if (run.status !== 'passed' && run.status !== 'skipped') return false;

  const required = project.config.verificationRequiredSuites;
  const suites = run.summary?.suites ?? [];
  if (required.length === 0) return true;
  return required.every((name) => {
    const suite = suites.find((candidate) => candidate.name === name);
    return !!suite && suite.status !== 'failed' && suite.status !== 'error';
  });
}

export function verificationSummary(projectId: string): string {
  const project = loadProject(projectId);
  if (!project) return '';
  const run = db.select().from(t.verificationRuns)
    .where(eq(t.verificationRuns.projectId, projectId))
    .orderBy(desc(t.verificationRuns.startedAt))
    .get() as VerificationRun | undefined;
  if (!run) return 'No verification has run.';

  const lines = [
    `Verification ${run.status} (${run.trigger}) at ${run.endedAt?.toISOString() ?? 'unknown'}.`,
    `Base commit: ${run.baseSha ?? 'none'}.`,
  ];
  for (const suite of run.summary?.suites ?? []) {
    const state = suite.status ?? (suite.failed > 0 ? 'failed' : 'passed');
    lines.push(
      `${suite.name}: ${state.toUpperCase()} — ${suite.passed} passed, `
      + `${suite.failed} failed, ${suite.skipped} skipped (${suite.durationMs}ms)`,
    );
  }

  const changed = changedFiles(project.repoPath, run.baseSha);
  const stale = (run.summary?.suites ?? []).filter((suite) => {
    const patterns = (loadProject(projectId)?.meta.detected as { suites?: Suite[] } | undefined)
      ?.suites?.find((candidate) => candidate.name === suite.name)?.filePatterns ?? [];
    return patterns.some((pattern) => changed.some((file) => matches(pattern, file)));
  });
  if (stale.length > 0) {
    lines.push(`Stale suites since the last run: ${stale.map((suite) => suite.name).join(', ')}.`);
  }
  return lines.join('\n');
}

function matches(pattern: string, file: string): boolean {
  if (pattern === file) return true;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '.*')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${escaped}$`).test(file);
}

export function listVerification(projectId?: string) {
  const query = db.select().from(t.verificationRuns);
  return (projectId ? query.where(eq(t.verificationRuns.projectId, projectId)) : query)
    .orderBy(desc(t.verificationRuns.startedAt))
    .limit(100)
    .all();
}

export function getVerification(id: string) {
  const run = db.select().from(t.verificationRuns)
    .where(eq(t.verificationRuns.id, id))
    .get();
  if (!run) throw new AppError(404, 'verification run not found', 'not_found');
  return run;
}

export function runVerification(projectId: string, force = false) {
  return beginVerification(projectId, 'manual', force).run;
}

export function currentRun(projectId: string): VerificationRun | null {
  return db.select().from(t.verificationRuns)
    .where(eq(t.verificationRuns.projectId, projectId))
    .orderBy(desc(t.verificationRuns.startedAt))
    .get() as VerificationRun | null;
}
