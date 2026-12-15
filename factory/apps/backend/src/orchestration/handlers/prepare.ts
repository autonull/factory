import { ACTIVE_TASK_STATUSES, resolveConfigAgent } from '@factory/shared';
import type {
  DispatchKind, Project, Task,
} from '@factory/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { findActiveExecution, loadTask } from '../../db/queries';
import { eventLog } from '../../events/log';
import { executions } from '../../executions/service';
import { headSha } from '../../git/ops';
import { preDispatchGates, probeDirtyFiles } from '../../gates/service';
import { laneSessionOf } from '../../sessions/service';
import { ensureMaintenanceTask, preferredAgent, preferredModelId } from '../../maintenance/service';
import { selector } from '../../models/selector';
import { transition } from '../transitions';
import * as t from '../../db/schema';
import { blockTask, clearCurrent, setCurrentExecution, setCurrentTask } from './shared';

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

  // Pre-dispatch gate chain (`.8` S3, `gates/`): repo → todo →
  // generator/failure limits → context threshold →
  // clean-tree-on-fresh. Multiplicity is the selector below
  // (queue-order reach across providers, §2.6): slot-full is a
  // wait there, never a block here.
  const gateDispatch: DispatchKind = task.meta.dispatch === 'fresh' || task.meta.dispatch === 'fork'
    ? task.meta.dispatch
    : laneSessionOf(project)?.currentSessionId
      ? 'continue'
      : 'fresh';
  const decisions = preDispatchGates(project, task, {
    dispatch: gateDispatch,
    dirtyFiles: probeDirtyFiles(project, task),
  });
  for (const decision of decisions) {
    if (decision.action === 'warn') {
      eventLog.append({
        projectId: project.id,
        type: 'context.warn',
        level: 'warn',
        payload: { taskId: task.id, gate: decision.gate, ...decision.details },
      });
    }
  }
  const blocked = decisions.find((decision) => decision.action === 'block');
  if (blocked) {
    return blockTask(project, task.id, blocked.reason!, blocked.details ?? {}, 'preparing');
  }

  const preferredId = preferredModelId(task);
  const selection = selector.select(project, preferredId);
  if (!selection) {
    // A healthy provider at its slot cap is a wait, not an outage:
    // stay in `preparing` (no task block, no intervention) and let
    // the next reconciler tick retry once a slot frees — or the
    // operator raises the provider's slots in the Models UI (R3).
    if (selector.hasCapacityWait()) return;
    return blockTask(project, task.id, 'no_available_model', {}, 'preparing');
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
  const execution = await executions.createReserved(selection, {
    projectId: project.id,
    taskId: task.id,
    agent,
    template,
    baseSha: headSha(project.repoPath),
  });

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
