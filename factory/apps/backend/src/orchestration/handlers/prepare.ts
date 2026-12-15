import { ACTIVE_TASK_STATUSES, resolveConfigAgent } from '@factory/shared';
import type {
  Execution, Project, Task,
} from '@factory/shared';
import { isFile } from '../../files';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { findActiveExecution, loadProject, loadTask } from '../../db/queries';
import { eventLog } from '../../events/log';
import { executions } from '../../executions/service';
import { headSha, isRepoRoot, statusPorcelain } from '../../git/ops';
import { ensureMaintenanceTask, preferredAgent, preferredModelId } from '../../maintenance/service';
import { selector } from '../../models/selector';
import { transition } from '../transitions';
import * as t from '../../db/schema';
import { blockTask, clearCurrent, resolveTaskPath, setCurrentExecution, setCurrentTask } from './shared';

export type Work = { taskId: string; kind: 'todo' | 'maintenance' };

/** Statuses a handler may pick the lane's current task up in. */
const DISPATCHABLE_STATUSES: readonly string[] = ['pending', ...ACTIVE_TASK_STATUSES];

/** The lane's current task when `accept`able, else the next queued work. */
function currentOrNextWork(project: Project, accept: (task: Task) => boolean): Work | null {
  const current = project.currentTaskId ? loadTask(project.currentTaskId) : null;
  return current && accept(current)
    ? { taskId: current.id, kind: current.kind }
    : selectNextWork(project);
}

export async function onIdle(project: Project) {
  // A task interrupted by pause keeps currentTaskId (reset to pending);
  // resume it before queue order so pause/resume continues the same work.
  const work = currentOrNextWork(project, (task) => task.status === 'pending');
  if (!work) {
    clearCurrent(project);
    return transition(project.id, 'idle', 'finished');
  }
  setCurrentTask(project.id, work.taskId);
  transition(project.id, 'idle', 'selecting');
}

export async function onSelecting(project: Project) {
  const work = currentOrNextWork(project, (task) => DISPATCHABLE_STATUSES.includes(task.status));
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
  if (!task || !DISPATCHABLE_STATUSES.includes(task.status)) {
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
    // A healthy provider at its slot cap is a wait, not an outage:
    // stay in `preparing` (no task block, no intervention) and let
    // the next reconciler tick retry once a slot frees — or the
    // operator raises the provider's slots in the Models UI (R3).
    if (selector.hasCapacityWait()) return;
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

  const template = task.kind === 'maintenance' ? 'maintenance' : 'continue';
  // Agent precedence mirrors the model pin: per-run task pin, then the
  // prompt job's agent, then per-stage/project config, else default.
  const agent = task.meta.agent?.trim()
    || preferredAgent(task)
    || resolveConfigAgent(project.config, template);
  let execution: Execution;
  try {
    execution = await executions.create({
      projectId: project.id,
      taskId: task.id,
      modelId: selection.modelId,
      providerId: selection.providerId,
      agent,
      template,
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
