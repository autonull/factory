import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { ACTIVE_EXEC_STATUSES, ACTIVE_TASK_STATUSES, DISPATCH_KINDS, TASK_STATUSES, TERMINAL_TASK_STATUSES, TURN_FLAVORS, type Task } from '@factory/shared';
import { db } from '../db/client';
import { loadProject, patchProject, patchTask, requireProject, requireTask, resetProjectToIdle, resetTaskForRetry } from '../db/queries';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { kick } from '../runtime';
import { parse } from '../validation';

const createTaskSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(['todo', 'maintenance']).default('todo'),
  queuePosition: z.number().int().nonnegative().optional(),
  dispatch: z.enum(DISPATCH_KINDS).optional(),
  flavor: z.enum(TURN_FLAVORS).optional(),
});

const createTasksSchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(200),
});

const patchTaskSchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  queuePosition: z.number().int().nonnegative().optional(),
});

const createPromptTaskSchema = z.object({
  prompt: z.string().min(1).max(100_000),
  planPath: z.string().min(1).max(500).optional(),
  // Prompt-job names can exceed 120 chars; stored task names truncate to 120.
  name: z.string().min(1).max(500).optional(),
  agent: z.string().min(1).max(100).optional(),
  requireCommit: z.boolean().default(true),
  repeat: z.number().int().min(1).max(20).default(1),
  front: z.boolean().default(false),
  dispatch: z.enum(DISPATCH_KINDS).optional(),
  flavor: z.enum(TURN_FLAVORS).optional(),
});

function assertNotRunning(task: Task) {
  const running = task.currentExecutionId
    || ACTIVE_TASK_STATUSES.includes(task.status)
    || db.select({ id: t.executions.id }).from(t.executions)
      .where(and(
        eq(t.executions.taskId, task.id),
        inArray(t.executions.status, ACTIVE_EXEC_STATUSES),
      ))
      .get();
  if (running) {
    throw new AppError(
      409,
      'task has a running execution — stop it first (Stop pauses the lane)',
      'task_active',
    );
  }
}

function dismissTaskInterventions(taskId: string) {
  db.update(t.interventions)
    .set({ status: 'dismissed', resolvedAt: new Date() })
    .where(and(eq(t.interventions.taskId, taskId), eq(t.interventions.status, 'open')))
    .run();
}

/** Clear the project's current pointers when they name this task
 * (delete/skip path; blocked lanes also un-block to idle). */
function clearProjectCurrent(task: Task) {
  const project = loadProject(task.projectId);
  if (project?.currentTaskId === task.id) {
    patchProject(project.id, {
      ...(project.state === 'blocked' ? { state: 'idle' as const } : {}),
      currentTaskId: null,
      currentExecutionId: null,
    });
  }
}

function wakeAfterProjectChange(projectId: string) {
  if (loadProject(projectId)?.state === 'finished') {
    patchProject(projectId, { state: 'idle' });
  }
  kick();
}

type QueueExec = Pick<typeof db, 'select' | 'insert' | 'update'>;

/** Highest queue position for a project (-1 when the queue is empty). */
export function maxQueuePosition(projectId: string, exec: QueueExec = db): number {
  const row = exec.select({ value: sql<number>`coalesce(max(${t.tasks.queuePosition}), -1)` })
    .from(t.tasks)
    .where(eq(t.tasks.projectId, projectId))
    .get();
  return Number(row?.value ?? -1);
}

export function nextQueuePosition(projectId: string, exec: QueueExec = db): number {
  return maxQueuePosition(projectId, exec) + 1;
}

/**
 * Starting position (before ++ pre-increment) for front-of-queue inserts:
 * shift pending work back by `repeat` so new tasks take the front slots.
 */
function frontQueueStart(tx: QueueExec, projectId: string, repeat: number): number {
  const firstPending = tx.select({ pos: t.tasks.queuePosition }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, projectId),
      eq(t.tasks.status, 'pending'),
    ))
    .orderBy(asc(t.tasks.queuePosition))
    .get();
  if (!firstPending) return maxQueuePosition(projectId, tx);
  tx.update(t.tasks)
    .set({ queuePosition: sql`${t.tasks.queuePosition} + ${repeat}` })
    .where(and(
      eq(t.tasks.projectId, projectId),
      eq(t.tasks.status, 'pending'),
    ))
    .run();
  return firstPending.pos - 1;
}

export function insertQueuedTask(
  tx: QueueExec = db,
  values: {
    projectId: string;
    kind: Task['kind'];
    path: string;
    queuePosition: number;
    maintenanceJobId?: string | null;
    meta?: Task['meta'];
  },
): Task {
  const id = ulid();
  return tx.insert(t.tasks).values({
    id,
    projectId: values.projectId,
    kind: values.kind,
    path: values.path,
    queuePosition: values.queuePosition,
    status: 'pending',
    ...(values.maintenanceJobId !== undefined ? { maintenanceJobId: values.maintenanceJobId } : {}),
    ...(values.meta !== undefined ? { meta: values.meta } : {}),
  }).returning().all()[0] as Task;
}

export function createTask(projectId: string, value: unknown) {
  const input = parse(createTaskSchema, value);
  requireProject(projectId);
  const existing = db.select({ id: t.tasks.id }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, projectId),
      eq(t.tasks.path, input.path),
      notInArray(t.tasks.status, TERMINAL_TASK_STATUSES),
    ))
    .get();
  if (existing) throw new AppError(409, 'task is already queued', 'task_exists');

  const task = insertQueuedTask(db, {
    projectId,
    kind: input.kind ?? 'todo',
    path: input.path,
    queuePosition: input.queuePosition ?? nextQueuePosition(projectId),
    ...((input.dispatch || input.flavor)
      ? {
        meta: {
          ...(input.dispatch ? { dispatch: input.dispatch } : {}),
          ...(input.flavor ? { flavor: input.flavor } : {}),
        },
      }
      : {}),
  });
  wakeAfterProjectChange(projectId);
  return task;
}

export function createPromptTask(projectId: string, value: unknown) {
  const input = parse(createPromptTaskSchema, value);
  requireProject(projectId);

  const name = (input.name?.trim() || 'One-off prompt').slice(0, 120);
  const promptPreview = input.prompt.split('\n').map((line) => line.trim())
    .find(Boolean)?.slice(0, 80);
  const created: Task[] = [];
  db.transaction((tx) => {
    const repeat = input.repeat ?? 1;
    let position = input.front
      ? frontQueueStart(tx, projectId, repeat)
      : maxQueuePosition(projectId, tx);
    for (let index = 0; index < repeat; index += 1) {
      position += 1;
      created.push(insertQueuedTask(tx, {
        projectId,
        kind: 'maintenance',
        path: input.planPath?.trim() || name,
        queuePosition: position,
        meta: {
          promptJobName: name,
          promptOverride: input.prompt,
          promptPreview,
          requireCommit: input.requireCommit,
          ...(input.agent ? { agent: input.agent } : {}),
          ...(input.dispatch ? { dispatch: input.dispatch } : {}),
          ...(input.flavor ? { flavor: input.flavor } : {}),
        },
      }));
    }
  });
  wakeAfterProjectChange(projectId);
  return created;
}

export function createTasks(projectId: string, value: unknown) {
  const input = parse(createTasksSchema, value);
  requireProject(projectId);
  const activePaths = new Set(db.select({ path: t.tasks.path }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, projectId),
      notInArray(t.tasks.status, TERMINAL_TASK_STATUSES),
    ))
    .all()
    .map((row) => row.path));
  let max = maxQueuePosition(projectId);
  const created: Task[] = [];
  const skipped: Array<{ path: string; reason: string }> = [];
  db.transaction((tx) => {
    for (const path of input.paths) {
      if (activePaths.has(path)) {
        skipped.push({ path, reason: 'already_queued' });
        continue;
      }
      activePaths.add(path);
      max += 1;
      created.push(insertQueuedTask(tx, {
        projectId,
        kind: 'todo',
        path,
        queuePosition: max,
      }));
    }
  });
  wakeAfterProjectChange(projectId);
  return { created, skipped };
}

export function deleteTask(id: string) {
  const task = requireTask(id);
  assertNotRunning(task);
  dismissTaskInterventions(task.id);
  db.delete(t.tasks).where(eq(t.tasks.id, task.id)).run();
  clearProjectCurrent(task);
  wakeAfterProjectChange(task.projectId);
  return true;
}

export function updateTask(id: string, value: unknown) {
  const input = parse(patchTaskSchema, value);
  const task = requireTask(id);
  patchTask(task.id, {
    ...(input.status ? { status: input.status } : {}),
    ...(input.queuePosition !== undefined ? { queuePosition: input.queuePosition } : {}),
  });
  wakeAfterProjectChange(task.projectId);
  return requireTask(task.id);
}

export function retryTask(id: string) {
  const task = requireTask(id);
  assertNotRunning(task);
  // A retry restarts the loop: clear the counters that blocked it.
  resetTaskForRetry(task);
  const project = loadProject(task.projectId);
  if (project?.currentTaskId === task.id && ['blocked', 'error'].includes(project.state)) {
    resetProjectToIdle(project.id);
  }
  // wakeAfterProjectChange also un-finishes a finished lane, so a retried
  // task on a finished project actually runs instead of sitting pending.
  wakeAfterProjectChange(task.projectId);
  return requireTask(task.id);
}

export function skipTask(id: string) {
  const task = requireTask(id);
  assertNotRunning(task);
  dismissTaskInterventions(task.id);
  patchTask(task.id, { status: 'skipped', currentExecutionId: null });
  clearProjectCurrent(task);
  wakeAfterProjectChange(task.projectId);
  return requireTask(task.id);
}

export function reorderTasks(input: { projectId: string; taskId: string; position: number }) {
  const queue = db.select({ id: t.tasks.id, queuePosition: t.tasks.queuePosition }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, input.projectId),
      eq(t.tasks.status, 'pending'),
    ))
    .orderBy(asc(t.tasks.queuePosition))
    .all();
  if (!queue.some((task) => task.id === input.taskId)) {
    throw new AppError(400, 'task is not pending in this queue', 'not_queued');
  }
  const current = new Map(queue.map((task) => [task.id, task.queuePosition]));
  const ids = queue.map((task) => task.id).filter((id) => id !== input.taskId);
  ids.splice(Math.min(input.position, ids.length), 0, input.taskId);
  db.transaction((tx) => {
    ids.forEach((id, position) => {
      if (current.get(id) === position) return;
      tx.update(t.tasks).set({ queuePosition: position, updatedAt: new Date() })
        .where(eq(t.tasks.id, id))
        .run();
    });
  });
  kick();
  return ids;
}

export { wakeAfterProjectChange };
