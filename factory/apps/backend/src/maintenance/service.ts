import { and, eq, inArray } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import type { Project, Task } from '@factory/shared';
import { db } from '../db/client';
import { requireProject } from '../db/queries';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { parse } from '../validation';
import { BUILT_IN_PROMPT_JOBS } from '../prompts/seeds';
import { insertQueuedTask, maxQueuePosition, nextQueuePosition, wakeAfterProjectChange } from '../tasks/service';

const createSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().min(1).max(500),
  description: z.string().optional(),
  prompt: z.string().min(1).max(100_000),
  schedule: z.string().default('on_idle'),
  cooldownMinutes: z.number().int().positive().max(525_600).default(1440),
  maxExecutions: z.number().int().positive().nullable().optional(),
  enabled: z.boolean().default(true),
  requireCommit: z.boolean().optional(),
  modelId: z.string().min(1).nullable().optional(),
  agent: z.string().min(1).max(100).nullable().optional(),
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
    agent: typeof meta.agent === 'string' && meta.agent ? meta.agent : null,
  };
}

export function preferredAgent(task: Pick<Task, 'maintenanceJobId'>): string | null {
  if (!task.maintenanceJobId) return null;
  const job = db.select({ meta: t.maintenanceJobs.meta }).from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, task.maintenanceJobId))
    .get();
  return job ? jobMeta(job).agent : null;
}

export function preferredModelId(task: Pick<Task, 'maintenanceJobId'>): string | null {
  if (!task.maintenanceJobId) return null;
  const job = db.select({ meta: t.maintenanceJobs.meta }).from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, task.maintenanceJobId))
    .get();
  return job ? jobMeta(job).modelId : null;
}

function assertModelExists(modelId: string | null | undefined) {
  if (!modelId) return;
  const model = db.select({ id: t.models.id }).from(t.models)
    .where(eq(t.models.id, modelId))
    .get();
  if (!model) throw new AppError(400, 'preferred model not found', 'model_missing');
}

export function createMaintenance(value: unknown) {
  const input = parse(createSchema, value);
  assertModelExists(input.modelId);
  const project = requireProject(input.projectId);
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
      ...(input.agent ? { agent: input.agent } : {}),
    },
  }).run();
  // Wake a finished lane so a new on_idle job can actually run.
  wakeAfterProjectChange(project.id);
  return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).get();
}

export function updateMaintenance(id: string, value: unknown) {
  const input = parse(patchSchema, value);
  const job = db.select().from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, id))
    .get();
  if (!job) throw new AppError(404, 'maintenance job not found', 'not_found');
  assertModelExists(input.modelId);
  const { requireCommit, modelId, agent, ...fields } = input;
  db.update(t.maintenanceJobs).set({
    ...fields,
    meta: {
      ...job.meta,
      ...(requireCommit !== undefined ? { requireCommit } : {}),
      ...(modelId !== undefined ? (modelId ? { modelId } : { modelId: null }) : {}),
      ...(agent !== undefined ? (agent ? { agent } : { agent: null }) : {}),
    },
    updatedAt: new Date(),
  }).where(eq(t.maintenanceJobs.id, id)).run();
  wakeAfterProjectChange(job.projectId);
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
    let position = maxQueuePosition(job.projectId, tx);
    const repeat = input.repeat ?? 1;
    for (let index = 0; index < repeat; index += 1) {
      position += 1;
      created.push(insertQueuedTask(tx, {
        projectId: job.projectId,
        kind: 'maintenance',
        path: input.planPath?.trim() || job.name,
        maintenanceJobId: job.id,
        queuePosition: position,
        meta: { promptJobName: job.name },
      }));
    }
  });
  wakeAfterProjectChange(job.projectId);
  return created;
}

export function seedPromptJobs(projectId: string) {
  requireProject(projectId);
  const existing = db.select().from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.projectId, projectId))
    .all();
  // Built-ins are config-managed (prompts/seeds.ts is the editor): a
  // seed-named row's prompt/description syncs to config on every seed
  // (registration + boot heal), so config edits reach existing projects.
  // Only those two fields sync — enabled/schedule/meta stay operator-set,
  // and non-seed jobs are never touched. Duplicate seed-named rows (the
  // API allows them) all sync.
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const job of BUILT_IN_PROMPT_JOBS) {
    const rows = existing.filter((row) => row.name === job.name);
    if (rows.length === 0) {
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
    } else if (rows.some((row) => row.prompt !== job.prompt || (row.description ?? null) !== job.description)) {
      db.update(t.maintenanceJobs)
        .set({ prompt: job.prompt, description: job.description, updatedAt: new Date() })
        .where(and(eq(t.maintenanceJobs.projectId, projectId), eq(t.maintenanceJobs.name, job.name)))
        .run();
      updated += rows.length;
    } else {
      skipped += 1;
    }
  }
  return { created, updated, skipped };
}

// Blocked/paused tasks still represent this job's work: without them an
// on_idle job whose task blocked (or was skipped while blocked) would be
// re-created immediately, and deleting the job would strand its task.
const ACTIVE_STATUSES = [
  'pending', 'active', 'checking', 'reviewing', 'verifying', 'blocked', 'paused',
] as const;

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

    const id = ulid();
    db.insert(t.tasks).values({
      id,
      projectId: project.id,
      kind: 'maintenance',
      path: job.name,
      maintenanceJobId: job.id,
      queuePosition: nextQueuePosition(project.id),
      status: 'pending',
    }).run();
    // Cooldown starts at dispatch, not completion: a blocked/skipped task
    // must not make the same job immediately eligible again.
    db.update(t.maintenanceJobs)
      .set({ lastRunAt: new Date(), updatedAt: new Date() })
      .where(eq(t.maintenanceJobs.id, job.id))
      .run();
    return db.select().from(t.tasks).where(eq(t.tasks.id, id)).get() as Task;
  }
  return null;
}
