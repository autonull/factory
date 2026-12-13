import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { parse } from '../validation';

const createSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  prompt: z.string().min(1),
  schedule: z.string().default('on_idle'),
  cooldownMinutes: z.number().int().positive().default(1440),
  maxExecutions: z.number().int().positive().nullable().optional(),
  enabled: z.boolean().default(true),
});

const patchSchema = createSchema.omit({ projectId: true }).partial();

export const maintenanceRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/v1/maintenance', async (request) => {
    const projectId = (request.query as { projectId?: string }).projectId;
    const query = db.select().from(t.maintenanceJobs);
    return (projectId ? query.where(eq(t.maintenanceJobs.projectId, projectId)) : query).all();
  });

  fastify.post('/api/v1/maintenance', async (request, reply) => {
    const input = parse(createSchema, request.body);
    const project = db.select({ id: t.projects.id }).from(t.projects)
      .where(eq(t.projects.id, input.projectId))
      .get();
    if (!project) throw new AppError(404, 'project not found', 'not_found');
    const id = ulid();
    db.insert(t.maintenanceJobs).values({
      id,
      projectId: project.id,
      name: input.name,
      description: input.description ?? null,
      prompt: input.prompt,
      schedule: input.schedule,
      cooldownMinutes: input.cooldownMinutes,
      maxExecutions: input.maxExecutions ?? null,
      enabled: input.enabled,
    }).run();
    return reply.code(201).send(db.select().from(t.maintenanceJobs)
      .where(eq(t.maintenanceJobs.id, id)).get());
  });

  fastify.patch<{ Params: { id: string } }>('/api/v1/maintenance/:id', async (request) => {
    const input = parse(patchSchema, request.body);
    const job = db.select().from(t.maintenanceJobs)
      .where(eq(t.maintenanceJobs.id, request.params.id))
      .get();
    if (!job) throw new AppError(404, 'maintenance job not found', 'not_found');
    db.update(t.maintenanceJobs).set({
      ...input,
      updatedAt: new Date(),
    }).where(eq(t.maintenanceJobs.id, job.id)).run();
    return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, job.id)).get();
  });
};
