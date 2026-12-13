import { asc, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import { TASK_STATUSES } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { parse } from '../validation';
import {
  reorderTasks, retryTask, skipTask, wakeAfterProjectChange,
} from './service';

const createTaskSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(['todo', 'maintenance']).default('todo'),
  queuePosition: z.number().int().nonnegative().optional(),
});

const patchTaskSchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  queuePosition: z.number().int().nonnegative().optional(),
});

const reorderSchema = z.object({
  projectId: z.string().min(1),
  taskId: z.string().min(1),
  position: z.number().int().nonnegative(),
});

function loadTask(id: string) {
  const task = db.select().from(t.tasks).where(eq(t.tasks.id, id)).get();
  if (!task) throw new AppError(404, 'task not found', 'not_found');
  return task;
}

export const taskRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Params: { id: string } }>('/api/v1/projects/:id/tasks', async (request, reply) => {
    const input = parse(createTaskSchema, request.body);
    const project = db.select({ id: t.projects.id }).from(t.projects)
      .where(eq(t.projects.id, request.params.id))
      .get();
    if (!project) throw new AppError(404, 'project not found', 'not_found');
    const max = db.select({ value: t.tasks.queuePosition }).from(t.tasks)
      .where(eq(t.tasks.projectId, project.id))
      .orderBy(asc(t.tasks.queuePosition))
      .all()
      .at(-1)?.value ?? -1;
    const id = ulid();
    db.insert(t.tasks).values({
      id,
      projectId: project.id,
      kind: input.kind,
      path: input.path,
      queuePosition: input.queuePosition ?? max + 1,
      status: 'pending',
    }).run();
    wakeAfterProjectChange(project.id);
    return reply.code(201).send(loadTask(id));
  });

  fastify.patch<{ Params: { id: string } }>('/api/v1/tasks/:id', async (request) => {
    const input = parse(patchTaskSchema, request.body);
    const task = loadTask(request.params.id);
    db.update(t.tasks).set({
      ...(input.status ? { status: input.status } : {}),
      ...(input.queuePosition !== undefined ? { queuePosition: input.queuePosition } : {}),
      updatedAt: new Date(),
    }).where(eq(t.tasks.id, task.id)).run();
    wakeAfterProjectChange(task.projectId);
    return loadTask(task.id);
  });

  fastify.post<{ Params: { id: string } }>('/api/v1/tasks/:id/retry', async (request) => {
    return retryTask(request.params.id);
  });

  fastify.post<{ Params: { id: string } }>('/api/v1/tasks/:id/skip', async (request) => {
    return skipTask(request.params.id);
  });

  fastify.post('/api/v1/tasks/reorder', async (request) => {
    return reorderTasks(parse(reorderSchema, request.body));
  });
};
