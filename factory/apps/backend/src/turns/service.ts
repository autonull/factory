import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { ACTIVE_EXEC_STATUSES, ACTIVE_TURN_STATUSES, DISPATCH_KINDS, TURN_STATUSES, TERMINAL_TURN_STATUSES, TURN_FLAVORS, type Turn } from '@factory/shared';
import { db } from '../db/client';
import { loadProject, patchProject, patchTurn, requireProject, requireTurn, resetProjectToIdle, resetTurnForRetry } from '../db/queries';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { kick } from '../runtime';
import { parse } from '../validation';

const createTurnSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(['todo', 'maintenance']).default('todo'),
  queuePosition: z.number().int().nonnegative().optional(),
  dispatch: z.enum(DISPATCH_KINDS).optional(),
  flavor: z.enum(TURN_FLAVORS).optional(),
});

const createTurnsSchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(200),
});

const patchTurnSchema = z.object({
  status: z.enum(TURN_STATUSES).optional(),
  queuePosition: z.number().int().nonnegative().optional(),
});

const createPromptTurnSchema = z.object({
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

function assertNotRunning(task: Turn) {
  const running = task.currentExecutionId
    || ACTIVE_TURN_STATUSES.includes(task.status)
    || db.select({ id: t.executions.id }).from(t.executions)
      .where(and(
        eq(t.executions.turnId, task.id),
        inArray(t.executions.status, ACTIVE_EXEC_STATUSES),
      ))
      .get();
  if (running) {
    throw new AppError(
      409,
      'task has a running execution — stop it first (Stop pauses the lane)',
      'turn_active',
    );
  }
}

function dismissTaskInterventions(turnId: string) {
  db.update(t.interventions)
    .set({ status: 'dismissed', resolvedAt: new Date() })
    .where(and(eq(t.interventions.turnId, turnId), eq(t.interventions.status, 'open')))
    .run();
}

/** Clear the project's current pointers when they name this task
 * (delete/skip path; blocked lanes also un-block to idle). */
function clearProjectCurrent(task: Turn) {
  const project = loadProject(task.projectId);
  if (project?.currentTurnId === task.id) {
    patchProject(project.id, {
      ...(project.state === 'blocked' ? { state: 'idle' as const } : {}),
      currentTurnId: null,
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
  const row = exec.select({ value: sql<number>`coalesce(max(${t.turns.queuePosition}), -1)` })
    .from(t.turns)
    .where(eq(t.turns.projectId, projectId))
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
  const firstPending = tx.select({ pos: t.turns.queuePosition }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.status, 'pending'),
    ))
    .orderBy(asc(t.turns.queuePosition))
    .get();
  if (!firstPending) return maxQueuePosition(projectId, tx);
  tx.update(t.turns)
    .set({ queuePosition: sql`${t.turns.queuePosition} + ${repeat}` })
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.status, 'pending'),
    ))
    .run();
  return firstPending.pos - 1;
}

export function insertQueuedTurn(
  tx: QueueExec = db,
  values: {
    projectId: string;
    kind: Turn['kind'];
    path: string;
    queuePosition: number;
    maintenanceJobId?: string | null;
    meta?: Turn['meta'];
  },
): Turn {
  const id = ulid();
  return tx.insert(t.turns).values({
    id,
    projectId: values.projectId,
    kind: values.kind,
    path: values.path,
    queuePosition: values.queuePosition,
    status: 'pending',
    ...(values.maintenanceJobId !== undefined ? { maintenanceJobId: values.maintenanceJobId } : {}),
    ...(values.meta !== undefined ? { meta: values.meta } : {}),
  }).returning().all()[0] as Turn;
}

export function createTurn(projectId: string, value: unknown) {
  const input = parse(createTurnSchema, value);
  requireProject(projectId);
  const existing = db.select({ id: t.turns.id }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      eq(t.turns.path, input.path),
      notInArray(t.turns.status, TERMINAL_TURN_STATUSES),
    ))
    .get();
  if (existing) throw new AppError(409, 'task is already queued', 'task_exists');

  const task = insertQueuedTurn(db, {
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

export function createPromptTurn(projectId: string, value: unknown) {
  const input = parse(createPromptTurnSchema, value);
  requireProject(projectId);

  const name = (input.name?.trim() || 'One-off prompt').slice(0, 120);
  const promptPreview = input.prompt.split('\n').map((line) => line.trim())
    .find(Boolean)?.slice(0, 80);
  const created: Turn[] = [];
  db.transaction((tx) => {
    const repeat = input.repeat ?? 1;
    let position = input.front
      ? frontQueueStart(tx, projectId, repeat)
      : maxQueuePosition(projectId, tx);
    for (let index = 0; index < repeat; index += 1) {
      position += 1;
      created.push(insertQueuedTurn(tx, {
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

export function createTurns(projectId: string, value: unknown) {
  const input = parse(createTurnsSchema, value);
  requireProject(projectId);
  const activePaths = new Set(db.select({ path: t.turns.path }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, projectId),
      notInArray(t.turns.status, TERMINAL_TURN_STATUSES),
    ))
    .all()
    .map((row) => row.path));
  let max = maxQueuePosition(projectId);
  const created: Turn[] = [];
  const skipped: Array<{ path: string; reason: string }> = [];
  db.transaction((tx) => {
    for (const path of input.paths) {
      if (activePaths.has(path)) {
        skipped.push({ path, reason: 'already_queued' });
        continue;
      }
      activePaths.add(path);
      max += 1;
      created.push(insertQueuedTurn(tx, {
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

export function deleteTurn(id: string) {
  const task = requireTurn(id);
  assertNotRunning(task);
  dismissTaskInterventions(task.id);
  db.delete(t.turns).where(eq(t.turns.id, task.id)).run();
  clearProjectCurrent(task);
  wakeAfterProjectChange(task.projectId);
  return true;
}

export function updateTurn(id: string, value: unknown) {
  const input = parse(patchTurnSchema, value);
  const task = requireTurn(id);
  patchTurn(task.id, {
    ...(input.status ? { status: input.status } : {}),
    ...(input.queuePosition !== undefined ? { queuePosition: input.queuePosition } : {}),
  });
  wakeAfterProjectChange(task.projectId);
  return requireTurn(task.id);
}

export function retryTurn(id: string) {
  const task = requireTurn(id);
  assertNotRunning(task);
  // A retry restarts the loop: clear the counters that blocked it.
  resetTurnForRetry(task);
  const project = loadProject(task.projectId);
  if (project?.currentTurnId === task.id && ['blocked', 'error'].includes(project.state)) {
    resetProjectToIdle(project.id);
  }
  // wakeAfterProjectChange also un-finishes a finished lane, so a retried
  // task on a finished project actually runs instead of sitting pending.
  wakeAfterProjectChange(task.projectId);
  return requireTurn(task.id);
}

export function skipTurn(id: string) {
  const task = requireTurn(id);
  assertNotRunning(task);
  dismissTaskInterventions(task.id);
  patchTurn(task.id, { status: 'skipped', currentExecutionId: null });
  clearProjectCurrent(task);
  wakeAfterProjectChange(task.projectId);
  return requireTurn(task.id);
}

export function reorderTurns(input: { projectId: string; turnId: string; position: number }) {
  const queue = db.select({ id: t.turns.id, queuePosition: t.turns.queuePosition }).from(t.turns)
    .where(and(
      eq(t.turns.projectId, input.projectId),
      eq(t.turns.status, 'pending'),
    ))
    .orderBy(asc(t.turns.queuePosition))
    .all();
  if (!queue.some((task) => task.id === input.turnId)) {
    throw new AppError(400, 'task is not pending in this queue', 'not_queued');
  }
  const current = new Map(queue.map((task) => [task.id, task.queuePosition]));
  const ids = queue.map((task) => task.id).filter((id) => id !== input.turnId);
  ids.splice(Math.min(input.position, ids.length), 0, input.turnId);
  db.transaction((tx) => {
    ids.forEach((id, position) => {
      if (current.get(id) === position) return;
      tx.update(t.turns).set({ queuePosition: position, updatedAt: new Date() })
        .where(eq(t.turns.id, id))
        .run();
    });
  });
  kick();
  return ids;
}

export { wakeAfterProjectChange };
