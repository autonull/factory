import { and, eq, inArray, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import type { Project, Task } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { parse } from '../validation';
import { BUILT_IN_PROMPT_JOBS } from '../prompts/seeds';
import { wakeAfterProjectChange } from '../tasks/service';

const createSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  prompt: z.string().min(1),
  schedule: z.string().default('on_idle'),
  cooldownMinutes: z.number().int().positive().default(1440),
  maxExecutions: z.number().int().positive().nullable().optional(),
  enabled: z.boolean().default(true),
  requireCommit: z.boolean().optional(),
  modelId: z.string().min(1).nullable().optional(),
});

const patchSchema = createSchema.omit({ projectId: true }).partial();

const runSchema = z.object({
  planPath: z.string().min(1).max(500).optional(),
  repeat: z.number().int().min(1).max(20).default(1),
});

export function listMaintenance(projectId?: string) {
  const query = db.select().from(t.maintenanceJobs);
  return (projectId ? query.where(eq(t.maintenanceJobs.projectId, projectId)) : query).all();
}

export function jobMeta(job: { meta: Record<string, unknown> | null }) {
  const meta = job.meta ?? {};
  return {
    requireCommit: meta.requireCommit !== false,
    modelId: typeof meta.modelId === 'string' && meta.modelId ? meta.modelId : null,
  };
}

export function preferredModelId(task: Pick<Task, 'maintenanceJobId'>): string | null {
  if (!task.maintenanceJobId) return null;
  const job = db.select({ meta: t.maintenanceJobs.meta }).from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, task.maintenanceJobId))
    .get();
  return job ? jobMeta(job).modelId : null;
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
    meta: {
      requireCommit: input.requireCommit ?? true,
      ...(input.modelId ? { modelId: input.modelId } : {}),
    },
  }).run();
  return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).get();
}

export function updateMaintenance(id: string, value: unknown) {
  const input = parse(patchSchema, value);
  const job = db.select().from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, id))
    .get();
  if (!job) throw new AppError(404, 'maintenance job not found', 'not_found');
  const { requireCommit, modelId, ...fields } = input;
  db.update(t.maintenanceJobs).set({
    ...fields,
    meta: {
      ...job.meta,
      ...(requireCommit !== undefined ? { requireCommit } : {}),
      ...(modelId !== undefined ? (modelId ? { modelId } : { modelId: null }) : {}),
    },
    updatedAt: new Date(),
  }).where(eq(t.maintenanceJobs.id, id)).run();
  return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).get();
}

export function deleteMaintenance(id: string) {
  const job = db.select().from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, id))
    .get();
  if (!job) throw new AppError(404, 'maintenance job not found', 'not_found');
  const queued = db.select({ id: t.tasks.id }).from(t.tasks)
    .where(and(
      eq(t.tasks.maintenanceJobId, id),
      inArray(t.tasks.status, ACTIVE_STATUSES),
    ))
    .get();
  if (queued) throw new AppError(409, 'prompt job has queued or active work', 'job_active');
  db.delete(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).run();
  return true;
}

export function runMaintenance(id: string, value: unknown = {}) {
  const input = parse(runSchema, value ?? {});
  const job = db.select().from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, id))
    .get();
  if (!job) throw new AppError(404, 'maintenance job not found', 'not_found');
  if (!job.enabled) throw new AppError(409, 'prompt job is disabled', 'job_disabled');
  if (job.maxExecutions != null && job.executionCount >= job.maxExecutions) {
    throw new AppError(409, 'prompt job reached its run limit', 'job_limit');
  }

  const created: Task[] = [];
  db.transaction((tx) => {
    const row = tx.select({ max: sql<number>`coalesce(max(${t.tasks.queuePosition}), -1)` })
      .from(t.tasks)
      .where(eq(t.tasks.projectId, job.projectId))
      .get();
    let position = Number(row?.max ?? -1);
    const repeat = input.repeat ?? 1;
    for (let index = 0; index < repeat; index += 1) {
      position += 1;
      const taskId = ulid();
      tx.insert(t.tasks).values({
        id: taskId,
        projectId: job.projectId,
        kind: 'maintenance',
        path: input.planPath?.trim() || job.name,
        maintenanceJobId: job.id,
        queuePosition: position,
        status: 'pending',
        meta: { promptJobName: job.name },
      }).run();
      created.push(tx.select().from(t.tasks).where(eq(t.tasks.id, taskId)).get() as Task);
    }
  });
  wakeAfterProjectChange(job.projectId);
  return created;
}

export function seedPromptJobs(projectId: string) {
  const project = db.select({ id: t.projects.id }).from(t.projects)
    .where(eq(t.projects.id, projectId))
    .get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');
  const existing = new Set(db.select({ name: t.maintenanceJobs.name }).from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.projectId, projectId))
    .all().map((row) => row.name));
  let created = 0;
  for (const job of BUILT_IN_PROMPT_JOBS) {
    if (existing.has(job.name)) continue;
    createMaintenance({
      projectId,
      name: job.name,
      description: job.description,
      prompt: job.prompt,
      schedule: 'manual',
      cooldownMinutes: 1440,
      enabled: true,
    });
    created += 1;
  }
  return { created, skipped: BUILT_IN_PROMPT_JOBS.length - created };
}

const ACTIVE_STATUSES = ['pending', 'active', 'checking', 'reviewing', 'verifying'] as const;

export function ensureMaintenanceTask(project: Project): Task | null {
  const jobs = db.select().from(t.maintenanceJobs)
    .where(and(
      eq(t.maintenanceJobs.projectId, project.id),
      eq(t.maintenanceJobs.enabled, true),
      eq(t.maintenanceJobs.schedule, 'on_idle'),
    ))
    .all();

  for (const job of jobs) {
    if (job.maxExecutions != null && job.executionCount >= job.maxExecutions) continue;
    const cutoff = new Date(Date.now() - job.cooldownMinutes * 60_000);
    if (job.lastRunAt && job.lastRunAt > cutoff) continue;

    const existing = db.select({ id: t.tasks.id }).from(t.tasks)
      .where(and(
        eq(t.tasks.projectId, project.id),
        eq(t.tasks.maintenanceJobId, job.id),
        inArray(t.tasks.status, ACTIVE_STATUSES),
      ))
      .get();
    if (existing) continue;

    const row = db.select({ max: sql<number>`coalesce(max(${t.tasks.queuePosition}), -1)` })
      .from(t.tasks)
      .where(eq(t.tasks.projectId, project.id))
      .get();
    const id = ulid();
    db.insert(t.tasks).values({
      id,
      projectId: project.id,
      kind: 'maintenance',
      path: job.name,
      maintenanceJobId: job.id,
      queuePosition: Number(row?.max ?? -1) + 1,
      status: 'pending',
    }).run();
    return db.select().from(t.tasks).where(eq(t.tasks.id, id)).get() as Task;
  }
  return null;
}
