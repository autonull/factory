import { and, asc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { kick } from '../runtime';

function loadTask(id: string) {
  const task = db.select().from(t.tasks).where(eq(t.tasks.id, id)).get();
  if (!task) throw new AppError(404, 'task not found', 'not_found');
  return task;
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

export function retryTask(id: string) {
  const task = loadTask(id);
  db.update(t.tasks).set({
    status: 'pending',
    failureCount: 0,
    currentExecutionId: null,
    meta: { ...task.meta, error: undefined },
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
  kick();
  return loadTask(task.id);
}

export function skipTask(id: string) {
  const task = loadTask(id);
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
  kick();
  return loadTask(task.id);
}

export function reorderTasks(input: { projectId: string; taskId: string; position: number }) {
  const queue = db.select({ id: t.tasks.id }).from(t.tasks)
    .where(and(
      eq(t.tasks.projectId, input.projectId),
      eq(t.tasks.kind, 'todo'),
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
