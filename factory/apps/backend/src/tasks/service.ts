import { and, asc, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { TASK_STATUSES, type Task } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { kick } from '../runtime';
import { parse } from '../validation';

const createTaskSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(['todo', 'maintenance']).default('todo'),
  queuePosition: z.number().int().nonnegative().optional(),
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
  requireCommit: z.boolean().default(true),
  repeat: z.number().int().min(1).max(20).default(1),
  front: z.boolean().default(false),
});

function loadTask(id: string) {
  const task = db.select().from(t.tasks).where(eq(t.tasks.id, id)).get();
  if (!task) throw new AppError(404, 'task not found', 'not_found');
  return task;
}

const ACTIVE_TASK_STATUSES = ['active', 'checking', 'reviewing', 'verifying'];

function assertNotRunning(task: ReturnType<typeof loadTask>) {
  const running = task.currentExecutionId
    || ACTIVE_TASK_STATUSES.includes(task.status)
    || db.select({ id: t.executions.id }).from(t.executions)
      .where(and(
        eq(t.executions.taskId, task.id),
        sql`${t.executions.status} in ('starting','running')`,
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

function wakeAfterProjectChange(projectId: string) {
  const project = db.select({ id: t.projects.id, state: t.projects.state }).from(t.projects)
    .where(eq(t.projects.id, projectId))
    .get();
  if (project?.state === 'finished') {
    db.update(t.projects).set({ state: 'idle' }).where(eq(t.projects.id, projectId)).run();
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
export function frontQueueStart(tx: QueueExec, projectId: string, repeat: number): number {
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
  tx: QueueExec,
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
  tx.insert(t.tasks).values({
    id,
    projectId: values.projectId,
    kind: values.kind,
    path: values.path,
    queuePosition: values.queuePosition,
    status: 'pending',
    ...(values.maintenanceJobId !== undefined ? { maintenanceJobId: values.maintenanceJobId } : {}),
    ...(values.meta !== undefined ? { meta: values.meta } : {}),
  }).run();
  return tx.select().from(t.tasks).where(eq(t.tasks.id, id)).get() as Task;
}

export function createTask(projectId: string, value: unknown) {
  const input = parse(createTaskSchema, value);
  const project = db.select({ id: t.projects.id }).from(t.projects)
    .where(eq(t.projects.id, projectId))
    .get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');
  const existing = db.select({ id: t.tasks.id }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, projectId),
      eq(t.tasks.path, input.path),
      sql`${t.tasks.status} not in ('completed','skipped','failed')`,
    ))
    .get();
  if (existing) throw new AppError(409, 'task is already queued', 'task_exists');

  const id = ulid();
  db.insert(t.tasks).values({
    id,
    projectId,
    kind: input.kind,
    path: input.path,
    queuePosition: input.queuePosition ?? nextQueuePosition(projectId),
    status: 'pending',
  }).run();
  wakeAfterProjectChange(projectId);
  return loadTask(id);
}

export function createPromptTask(projectId: string, value: unknown) {
  const input = parse(createPromptTaskSchema, value);
  const project = db.select({ id: t.projects.id }).from(t.projects)
    .where(eq(t.projects.id, projectId))
    .get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');

  const name = (input.name?.trim() || 'One-off prompt').slice(0, 120);
  const promptPreview = input.prompt.split('\n').map((line) => line.trim())
    .find(Boolean)?.slice(0, 80);
  const created: ReturnType<typeof loadTask>[] = [];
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
        },
      }));
    }
  });
  wakeAfterProjectChange(projectId);
  return created;
}

export function createTasks(projectId: string, value: unknown) {
  const input = parse(createTasksSchema, value);
  const project = db.select({ id: t.projects.id }).from(t.projects)
    .where(eq(t.projects.id, projectId))
    .get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');
  const activePaths = new Set(db.select({ path: t.tasks.path }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, projectId),
      sql`${t.tasks.status} not in ('completed','skipped','failed')`,
    ))
    .all()
    .map((row) => row.path));
  let max = maxQueuePosition(projectId);
  const created: string[] = [];
  const skipped: Array<{ path: string; reason: string }> = [];
  for (const path of input.paths) {
    if (activePaths.has(path)) {
      skipped.push({ path, reason: 'already_queued' });
      continue;
    }
    activePaths.add(path);
    const id = ulid();
    max += 1;
    db.insert(t.tasks).values({
      id,
      projectId,
      kind: 'todo',
      path,
      queuePosition: max,
      status: 'pending',
    }).run();
    created.push(id);
  }
  wakeAfterProjectChange(projectId);
  return {
    created: created.map((id) => loadTask(id)),
    skipped,
  };
}

export function deleteTask(id: string) {
  const task = loadTask(id);
  if (ACTIVE_TASK_STATUSES.includes(task.status) || task.currentExecutionId) {
    throw new AppError(409, 'task has an active execution', 'task_active');
  }
  dismissTaskInterventions(task.id);
  db.delete(t.tasks).where(eq(t.tasks.id, task.id)).run();
  const project = db.select().from(t.projects).where(eq(t.projects.id, task.projectId)).get();
  if (project?.currentTaskId === task.id) {
    db.update(t.projects).set({
      ...(project.state === 'blocked' ? { state: 'idle' as const } : {}),
      currentTaskId: null,
      currentExecutionId: null,
      updatedAt: new Date(),
    }).where(eq(t.projects.id, project.id)).run();
  }
  wakeAfterProjectChange(task.projectId);
  return true;
}

export function updateTask(id: string, value: unknown) {
  const input = parse(patchTaskSchema, value);
  const task = loadTask(id);
  db.update(t.tasks).set({
    ...(input.status ? { status: input.status } : {}),
    ...(input.queuePosition !== undefined ? { queuePosition: input.queuePosition } : {}),
    updatedAt: new Date(),
  }).where(eq(t.tasks.id, task.id)).run();
  wakeAfterProjectChange(task.projectId);
  return loadTask(task.id);
}

export function retryTask(id: string) {
  const task = loadTask(id);
  assertNotRunning(task);
  const { review: _review, error: _error, ...meta } = task.meta;
  db.update(t.tasks).set({
    status: 'pending',
    // A retry restarts the loop: clear the counters that blocked it.
    continuationCount: 0,
    failureCount: 0,
    reviewCount: 0,
    currentExecutionId: null,
    meta,
    updatedAt: new Date(),
  }).where(eq(t.tasks.id, task.id)).run();
  const project = db.select().from(t.projects).where(eq(t.projects.id, task.projectId)).get();
  if (project?.currentTaskId === task.id && ['blocked', 'error'].includes(project.state)) {
    db.update(t.projects).set({
      state: 'idle',
      currentTaskId: null,
      currentExecutionId: null,
      lastError: null,
      updatedAt: new Date(),
    }).where(eq(t.projects.id, project.id)).run();
  }
  // wakeAfterProjectChange also un-finishes a finished lane, so a retried
  // task on a finished project actually runs instead of sitting pending.
  wakeAfterProjectChange(task.projectId);
  return loadTask(task.id);
}

export function skipTask(id: string) {
  const task = loadTask(id);
  assertNotRunning(task);
  dismissTaskInterventions(task.id);
  db.update(t.tasks).set({
    status: 'skipped',
    currentExecutionId: null,
    updatedAt: new Date(),
  }).where(eq(t.tasks.id, task.id)).run();
  const project = db.select().from(t.projects).where(eq(t.projects.id, task.projectId)).get();
  if (project?.currentTaskId === task.id) {
    db.update(t.projects).set({
      ...(project.state === 'blocked' ? { state: 'idle' as const } : {}),
      currentTaskId: null,
      currentExecutionId: null,
      updatedAt: new Date(),
    }).where(eq(t.projects.id, project.id)).run();
  }
  wakeAfterProjectChange(task.projectId);
  return loadTask(task.id);
}

export function reorderTasks(input: { projectId: string; taskId: string; position: number }) {
  const queue = db.select({ id: t.tasks.id }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, input.projectId),
      eq(t.tasks.status, 'pending'),
    ))
    .orderBy(asc(t.tasks.queuePosition))
    .all();
  if (!queue.some((task) => task.id === input.taskId)) {
    throw new AppError(400, 'task is not pending in this queue', 'not_queued');
  }
  const ids = queue.map((task) => task.id).filter((id) => id !== input.taskId);
  ids.splice(Math.min(input.position, ids.length), 0, input.taskId);
  db.transaction((tx) => {
    ids.forEach((id, position) => {
      tx.update(t.tasks).set({ queuePosition: position, updatedAt: new Date() })
        .where(eq(t.tasks.id, id))
        .run();
    });
  });
  kick();
  return ids;
}

export { wakeAfterProjectChange };
