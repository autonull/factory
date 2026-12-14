import { isFile } from '../files';
import { isAbsolute, resolve } from 'node:path';
import { and, asc, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import type {
  Execution, Project, Task, TaskStatus, VerificationRun,
} from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { env } from '../config';
import {
  findActiveExecution, latestContinueExecution, loadExecution, loadProject,
  loadTask, patchTaskMeta,
} from '../db/queries';
import { eventLog } from '../events/log';
import { activeExecutions } from '../executions/repository';
import { executions } from '../executions/service';
import { associateCommits } from '../git/associate';
import { currentBranch, headSha, isRepoRoot, statusPorcelain } from '../git/ops';
import { ensureMaintenanceTask, preferredModelId } from '../maintenance/service';
import { selector } from '../models/selector';
import { beginReview, markReviewOutcome, readVerdict } from '../review/service';
import {
  beginVerification, getVerification, requiredSatisfied,
} from '../verification/service';
import { detectCompletion } from './completion';
import { transition } from './transitions';

type Work = { taskId: string; kind: 'todo' | 'maintenance' };

export async function onIdle(project: Project) {
  // A task interrupted by pause keeps currentTaskId (reset to pending);
  // resume it before queue order so pause/resume continues the same work.
  const current = project.currentTaskId ? loadTask(project.currentTaskId) : null;
  const work = current?.status === 'pending'
    ? { taskId: current.id, kind: current.kind }
    : selectNextWork(project);
  if (!work) {
    clearCurrent(project);
    return transition(project.id, 'idle', 'finished');
  }
  setCurrentTask(project.id, work.taskId);
  transition(project.id, 'idle', 'selecting');
}

export async function onSelecting(project: Project) {
  const task = loadTask(project.currentTaskId);
  const work = task && ['pending', 'active', 'checking', 'reviewing', 'verifying'].includes(task.status)
    ? { taskId: task.id, kind: task.kind }
    : selectNextWork(project);
  if (!work) {
    clearCurrent(project);
    return transition(project.id, 'selecting', 'finished');
  }
  if (project.currentTaskId !== work.taskId) setCurrentTask(project.id, work.taskId);
  transition(project.id, 'selecting', 'preparing');
}

export async function onPreparing(project: Project) {
  const active = findActiveExecution(project.id);
  if (active) {
    setCurrentExecution(project.id, active.id);
    return transition(project.id, 'preparing', 'executing');
  }

  // Per-project parallelism: lanes are independent (one active execution
  // per lane, enforced by the state machine above); breadth across lanes
  // is bounded by per-provider concurrency slots in the selector, and
  // each lane has a master enable switch honoured here and in the tick.
  if (!project.enabled) return;

  const task = loadTask(project.currentTaskId);
  if (!task || !['pending', 'active', 'checking', 'reviewing', 'verifying'].includes(task.status)) {
    clearCurrent(project);
    return transition(project.id, 'preparing', 'selecting');
  }

  if (!isRepoRoot(project.repoPath)) {
    await blockTask(project, task.id, 'repo_missing', { repoPath: project.repoPath });
    return transition(project.id, 'preparing', 'blocked');
  }
  if (task.kind === 'todo' && !isFile(resolveTaskPath(project, task))) {
    await blockTask(project, task.id, 'todo_missing');
    return transition(project.id, 'preparing', 'blocked');
  }
  if (task.continuationCount >= project.config.maxContinuations
      || task.failureCount >= project.config.maxExecutionFailures) {
    await blockTask(project, task.id, 'retry_limit');
    return transition(project.id, 'preparing', 'blocked');
  }
  // Clean-tree gate applies to a task's first dispatch only. Internal
  // continuations/failover retries inherit the previous attempt's partial
  // edits by design; blocking them here would defeat model failover.
  // (Operator Retry resets executionCount, so a manual retry re-checks.)
  const dirtyFiles = project.config.requireCleanWorktree !== false && task.executionCount === 0
    ? statusPorcelain(project.repoPath)
    : '';
  if (dirtyFiles) {
    await blockTask(project, task.id, 'dirty_worktree', {
      dirtyFiles: dirtyFiles.split('\n').filter(Boolean).slice(0, 50)
        .map((line) => line.slice(3)),
    });
    return transition(project.id, 'preparing', 'blocked');
  }

  const preferredId = preferredModelId(task);
  const selection = selector.select(project, preferredId);
  if (!selection) {
    await blockTask(project, task.id, 'no_available_model');
    return transition(project.id, 'preparing', 'blocked');
  }
  if (preferredId && selection.modelId !== preferredId) {
    eventLog.append({
      projectId: project.id,
      type: 'model.fallback',
      level: 'warn',
      payload: {
        taskId: task.id,
        preferredModelId: preferredId,
        selectedModelId: selection.modelId,
        selectedIdentifier: selection.identifier,
      },
    });
  }

  let execution: Execution;
  try {
    execution = await executions.create({
      projectId: project.id,
      taskId: task.id,
      modelId: selection.modelId,
      providerId: selection.providerId,
      template: task.kind === 'maintenance' ? 'maintenance' : 'continue',
      baseSha: headSha(project.repoPath),
    });
  } catch (error) {
    selector.releaseReservation(selection.providerId);
    throw error;
  }

  db.update(t.tasks)
    .set({
      executionCount: sql`${t.tasks.executionCount} + 1`,
      currentExecutionId: execution.id,
      status: 'active',
      updatedAt: new Date(),
    })
    .where(eq(t.tasks.id, task.id))
    .run();
  setCurrentExecution(project.id, execution.id);
  if (!transition(project.id, 'preparing', 'executing')) {
    // Pause won the race while preparing: do not start the execution.
    await executions.stop(execution.id, 'project paused during preparation');
    return;
  }
  void executions.start(execution.id);
}

export async function onExecuting(project: Project) {
  if (!project.currentExecutionId) return transition(project.id, 'executing', 'preparing');
  const execution = loadExecution(project.currentExecutionId);
  if (!execution) {
    clearCurrent(project);
    return transition(project.id, 'executing', 'preparing');
  }
  if (execution.status === 'completed') return transition(project.id, 'executing', 'checking');

  if (execution.status === 'stopped') {
    selector.releaseForExecution(execution.id);
    if (execution.taskId) {
      setTaskStatus(execution.taskId, 'pending');
      db.update(t.tasks).set({ currentExecutionId: null }).where(eq(t.tasks.id, execution.taskId)).run();
    }
    db.update(t.projects).set({ currentExecutionId: null }).where(eq(t.projects.id, project.id)).run();
    return transition(project.id, 'executing', 'preparing');
  }

  if (execution.status === 'failed' || execution.status === 'crashed') {
    return executionFailure(project, execution);
  }

  if (Date.now() - (execution.startedAt?.getTime() ?? Date.now())
      > project.config.executionTimeoutMs + 60_000) {
    await executions.stop(execution.id, 'watchdog timeout');
    return executionFailure(project, { ...execution, status: 'crashed', error: 'watchdog timeout' });
  }
}

async function executionFailure(project: Project, execution: Execution) {
  selector.releaseForExecution(execution.id);
  const task = loadTask(execution.taskId ?? project.currentTaskId);
  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'executing', 'preparing');
  }

  const failureCount = task.failureCount + 1;
  setTaskStatus(task.id, 'pending');
  db.update(t.tasks).set({
    currentExecutionId: null,
    failureCount,
    updatedAt: new Date(),
  }).where(eq(t.tasks.id, task.id)).run();
  patchTaskMeta(task.id, {
    error: { message: execution.error ?? 'execution failed', at: new Date().toISOString() },
  });
  db.update(t.projects).set({
    currentExecutionId: null,
    lastError: execution.error ?? null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();

  if (failureCount >= project.config.maxExecutionFailures) {
    await blockTask(project, task.id, 'execution_failure_limit');
    return transition(project.id, 'executing', 'blocked');
  }
  transition(project.id, 'executing', 'preparing');
}

export async function onChecking(project: Project) {
  const execution = loadExecution(project.currentExecutionId);
  const task = loadTask(execution?.taskId ?? project.currentTaskId);
  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'checking', 'advancing');
  }

  selector.releaseForExecution(execution?.id);

  if (task.kind === 'maintenance') {
    db.update(t.tasks).set({ failureCount: 0, currentExecutionId: null }).where(eq(t.tasks.id, task.id)).run();
    db.update(t.projects)
      .set({ currentExecutionId: null, updatedAt: new Date() })
      .where(eq(t.projects.id, project.id))
      .run();
    patchTaskMeta(task.id, { lastProgress: 'maintenance execution completed' });
    return startVerification(project, task);
  }

  const result = detectCompletion(project.repoPath, task);
  patchTaskMeta(task.id, { lastProgress: result.summary });

  if (!result.complete) {
    const continuationCount = task.continuationCount + 1;
    setTaskStatus(task.id, 'pending');
    db.update(t.tasks).set({
      currentExecutionId: null,
      continuationCount,
      updatedAt: new Date(),
    }).where(eq(t.tasks.id, task.id)).run();
    db.update(t.projects)
      .set({ currentExecutionId: null, updatedAt: new Date() })
      .where(eq(t.projects.id, project.id))
      .run();

    if (continuationCount >= project.config.maxContinuations) {
      await blockTask(project, task.id, 'continuation_limit');
      return transition(project.id, 'checking', 'blocked');
    }
    return transition(project.id, 'checking', 'preparing');
  }

  db.update(t.tasks).set({ failureCount: 0 }).where(eq(t.tasks.id, task.id)).run();

  if (project.config.reviewPolicy === 'always'
      && task.meta.review?.outcome !== 'approved') {
    if (task.meta.review?.outcome === 'changes_requested'
        && task.reviewCount >= project.config.maxReviews) {
      await blockTask(project, task.id, 'review_limit');
      return transition(project.id, 'checking', 'blocked');
    }

    const review = await beginReview(project, task);
    if (!review) {
      await blockTask(project, task.id, 'no_available_model');
      return transition(project.id, 'checking', 'blocked');
    }
    setTaskStatus(task.id, 'reviewing');
    db.update(t.projects)
      .set({ currentExecutionId: review.id, updatedAt: new Date() })
      .where(eq(t.projects.id, project.id))
      .run();
    if (transition(project.id, 'checking', 'reviewing')) {
      void executions.start(review.id);
    } else {
      await executions.stop(review.id, 'review state changed');
    }
    return;
  }

  return startVerification(project, task);
}

function needsVerification(project: Project, task: Task): boolean {
  if (project.config.verificationPolicy === 'none') return false;
  if (project.config.verificationPolicy === 'advisory' && task.kind === 'maintenance') return false;
  return true;
}

async function startVerification(project: Project, task: Task) {
  if (!needsVerification(project, task)) {
    transition(project.id, project.state, 'committing');
    return;
  }

  const verification = beginVerification(project.id, 'gate');
  if (verification.run.status === 'running') {
    setTaskStatus(task.id, 'verifying');
    transition(project.id, project.state, 'verifying');
    return;
  }
  if (!requiredSatisfied(project, verification.run)) {
    return verificationFailure(project, task, verification.run);
  }
  transition(project.id, project.state, 'committing');
}

async function verificationFailure(
  project: Project,
  task: Task,
  run: VerificationRun,
) {
  if (project.config.verificationPolicy === 'advisory') {
    eventLog.append({
      projectId: project.id,
      type: 'verification.warning',
      payload: { runId: run.id, status: run.status, advisory: true },
    });
    return transition(project.id, project.state, 'committing');
  }

  setTaskStatus(task.id, 'blocked');
  const reason = run.status === 'error' ? 'verification_unavailable' : 'verification_failed';
  const missingSuites = project.config.verificationRequiredSuites.filter((name) => {
    const suite = (run.summary?.suites ?? []).find((candidate) => candidate.name === name);
    return !suite || suite.status === 'failed' || suite.status === 'error';
  });
  await createIntervention(project, {
    reason,
    taskId: task.id,
    runId: run.id,
    status: run.status,
    ...(missingSuites.length > 0 ? { missingSuites } : {}),
  });
  transition(project.id, project.state, 'blocked');
}

export async function onCommitting(project: Project) {
  const task = loadTask(project.currentTaskId);
  if (!task) return transition(project.id, 'committing', 'advancing');

  const execution = latestContinueExecution(project.id, task.id);
  const result = associateCommits(project, task, execution);
  if (result.kind === 'intervention') {
    await createIntervention(project, {
      reason: result.reason ?? 'commit_intervention',
      taskId: task.id,
      ...result.details,
    });
    return transition(project.id, 'committing', 'blocked');
  }

  if (result.warning) {
    eventLog.append({
      projectId: project.id,
      type: 'commit.warning',
      level: 'warn',
      payload: { taskId: task.id, warning: result.warning },
    });
  }
  if (result.shas.length === 0) {
    // Honest completion reporting: a clean no-op run is valid (audits,
    // quick prompts), but "completed" with zero commits must be visible
    // as such — otherwise a prompt job that silently did nothing reads
    // as a success in the queue history.
    eventLog.append({
      projectId: project.id,
      type: 'commit.no_changes',
      level: 'info',
      payload: { taskId: task.id, executionId: execution?.id ?? null },
    });
  }
  patchTaskMeta(task.id, { commits: result.shas, commitWarning: result.warning });
  if (execution && result.shas.length > 0) {
    db.update(t.executions).set({
      meta: { ...execution.meta, commits: result.shas },
    }).where(eq(t.executions.id, execution.id)).run();
  }
  db.update(t.projects)
    .set({ currentExecutionId: null, updatedAt: new Date() })
    .where(eq(t.projects.id, project.id))
    .run();
  transition(project.id, 'committing', 'advancing');
}

export async function onAdvancing(project: Project) {
  const task = loadTask(project.currentTaskId);
  if (task) {
    setTaskStatus(task.id, 'completed');
    db.update(t.tasks).set({
      currentExecutionId: null,
      updatedAt: new Date(),
    }).where(eq(t.tasks.id, task.id)).run();
    if (task.maintenanceJobId) {
      db.update(t.maintenanceJobs).set({
        lastRunAt: new Date(),
        executionCount: sql`${t.maintenanceJobs.executionCount} + 1`,
      }).where(eq(t.maintenanceJobs.id, task.maintenanceJobId)).run();
    }
  }
  db.update(t.projects).set({
    currentTaskId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();

  const more = selectNextWork({
    ...project,
    currentTaskId: null,
    currentExecutionId: null,
  }) !== null;
  transition(project.id, 'advancing', more ? 'selecting' : 'finished');
}

export async function onReviewing(project: Project) {
  const execution = loadExecution(project.currentExecutionId);
  const task = loadTask(execution?.taskId ?? project.currentTaskId);
  if (!task || !execution) {
    clearCurrent(project);
    return transition(project.id, 'reviewing', 'preparing');
  }
  if (!['completed', 'failed', 'crashed', 'stopped'].includes(execution.status)) return;

  selector.releaseForExecution(execution.id);
  const cycle = task.reviewCount + 1;

  if (execution.status !== 'completed') {
    markReviewOutcome(task.id, 'error', cycle);
    await blockTask(project, task.id, 'review_failed');
    return transition(project.id, 'reviewing', 'blocked');
  }

  const verdict = readVerdict(execution);
  if (verdict.outcome === 'missing') {
    markReviewOutcome(task.id, 'error', cycle);
    await blockTask(project, task.id, 'review_missing_status');
    return transition(project.id, 'reviewing', 'blocked');
  }

  db.update(t.projects)
    .set({ currentExecutionId: null, updatedAt: new Date() })
    .where(eq(t.projects.id, project.id))
    .run();

  if (verdict.outcome === 'approved') {
    markReviewOutcome(task.id, 'approved', cycle, task.meta.review?.feedback);
    return startVerification(project, task);
  }

  const reviewCount = task.reviewCount + 1;
  markReviewOutcome(task.id, 'changes_requested', cycle, verdict.feedback);
  setTaskStatus(task.id, 'pending');
  db.update(t.tasks).set({
    reviewCount,
    currentExecutionId: null,
    updatedAt: new Date(),
  }).where(eq(t.tasks.id, task.id)).run();

  if (reviewCount >= project.config.maxReviews) {
    await blockTask(project, task.id, 'review_limit');
    return transition(project.id, 'reviewing', 'blocked');
  }
  transition(project.id, 'reviewing', 'preparing');
}

export async function onVerifying(project: Project) {
  let run: VerificationRun | null = null;
  try {
    run = project.currentVerificationRunId ? getVerification(project.currentVerificationRunId) : null;
  } catch {
    run = null;
  }
  const task = loadTask(project.currentTaskId);
  if (!run || run.status === 'running') return;

  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'verifying', 'preparing');
  }
  if (requiredSatisfied(project, run)) {
    db.update(t.projects)
      .set({ currentVerificationRunId: null, updatedAt: new Date() })
      .where(eq(t.projects.id, project.id))
      .run();
    return transition(project.id, 'verifying', 'committing');
  }
  return verificationFailure(project, task, run);
}

export function selectNextWork(project: Project): Work | null {
  // One queue per project: pending work runs in queuePosition order,
  // regardless of kind. on_idle prompt jobs are appended only when
  // nothing is already queued.
  const pending = db.select().from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, project.id),
      eq(t.tasks.status, 'pending'),
    ))
    .orderBy(asc(t.tasks.queuePosition))
    .get();
  if (pending) return { taskId: pending.id, kind: pending.kind };

  const maintenance = ensureMaintenanceTask(project);
  return maintenance ? { taskId: maintenance.id, kind: 'maintenance' } : null;
}

export function hasEligibleWork(project: Project): boolean {
  return selectNextWork(project) !== null;
}

export async function wakeProject(projectId: string, kick: () => void) {
  const project = loadProject(projectId);
  if (!project) return;
  if (project.state === 'finished') transition(project.id, 'finished', 'idle');
  if (project.state === 'idle') kick();
}

export async function createIntervention(
  project: Project,
  details: Record<string, unknown> & { reason: string; taskId?: string },
): Promise<string> {
  const taskId = details.taskId ?? null;
  const existing = db.select({ id: t.interventions.id }).from(t.interventions)
    .where(and(
      eq(t.interventions.projectId, project.id),
      eq(t.interventions.status, 'open'),
      eq(t.interventions.reason, details.reason),
      taskId ? eq(t.interventions.taskId, taskId) : sql`1 = 1`,
    ))
    .get();
  if (existing) return existing.id;

  const id = ulid();
  db.insert(t.interventions).values({
    id,
    projectId: project.id,
    taskId,
    executionId: project.currentExecutionId ?? null,
    reason: details.reason,
    details,
  }).run();
  eventLog.append({
    projectId: project.id,
    type: 'intervention.created',
    payload: { interventionId: id, reason: details.reason },
  });
  return id;
}

async function blockTask(
  project: Project,
  taskId: string,
  reason: string,
  details: Record<string, unknown> = {},
) {
  setTaskStatus(taskId, 'blocked');
  await createIntervention(project, { reason, taskId, ...details });
}

export function setTaskStatus(taskId: string, status: TaskStatus) {
  const task = loadTask(taskId);
  if (!task || task.status === status) return;
  db.update(t.tasks).set({ status, updatedAt: new Date() }).where(eq(t.tasks.id, taskId)).run();
  eventLog.append({
    projectId: task.projectId,
    type: 'task.state.changed',
    payload: { taskId, from: task.status, to: status },
  });
}

function setCurrentTask(projectId: string, taskId: string) {
  db.update(t.projects).set({ currentTaskId: taskId, updatedAt: new Date() })
    .where(eq(t.projects.id, projectId)).run();
}

function setCurrentExecution(projectId: string, executionId: string) {
  db.update(t.projects).set({ currentExecutionId: executionId, updatedAt: new Date() })
    .where(eq(t.projects.id, projectId)).run();
}

function clearCurrent(project: Project) {
  db.update(t.projects).set({
    currentTaskId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();
}

function resolveTaskPath(project: Project, task: Task): string {
  return isAbsolute(task.path) ? task.path : resolve(project.repoPath, task.path);
}
