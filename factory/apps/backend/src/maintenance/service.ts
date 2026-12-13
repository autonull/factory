import { eq } from 'drizzle-orm';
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

export function listMaintenance(projectId?: string) {
  const query = db.select().from(t.maintenanceJobs);
  return (projectId ? query.where(eq(t.maintenanceJobs.projectId, projectId)) : query).all();
}

export function createMaintenance(value: unknown) {
  const input = parse(createSchema, value);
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
  return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).get();
}

export function updateMaintenance(id: string, value: unknown) {
  const input = parse(patchSchema, value);
  const job = db.select().from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, id))
    .get();
  if (!job) throw new AppError(404, 'maintenance job not found', 'not_found');
  db.update(t.maintenanceJobs).set({
    ...input,
    updatedAt: new Date(),
  }).where(eq(t.maintenanceJobs.id, id)).run();
  return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).get();
}
