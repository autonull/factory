import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { ACTIVE_EXEC_STATUSES } from '@factory/shared';
import type { Execution, Project, Task, TaskMeta } from '@factory/shared';
import { ulid } from 'ulid';
import { db } from './client';
import { env } from '../config';
import { AppError } from '../errors';
import * as t from './schema';

export function loadProject(id: string): Project | undefined {
  return db.select().from(t.projects).where(eq(t.projects.id, id)).get() as Project | undefined;
}

export function requireProject(id: string): Project {
  const project = loadProject(id);
  if (!project) throw new AppError(404, 'project not found', 'not_found');
  return project;
}

export function loadTask(id: string | null | undefined): Task | undefined {
  if (!id) return undefined;
  return db.select().from(t.tasks).where(eq(t.tasks.id, id)).get() as Task | undefined;
}

export function requireTask(id: string): Task {
  const task = loadTask(id);
  if (!task) throw new AppError(404, 'task not found', 'not_found');
  return task;
}

export function loadExecution(id: string | null | undefined): Execution | undefined {
  if (!id) return undefined;
  return db.select().from(t.executions).where(eq(t.executions.id, id)).get() as Execution | undefined;
}

export function loadModel(id: string) {
  return db.select().from(t.models).where(eq(t.models.id, id)).get();
}

export function requireModel(id: string) {
  const model = loadModel(id);
  if (!model) throw new AppError(404, 'model not found', 'not_found');
  return model;
}

export function loadProvider(id: string) {
  return db.select().from(t.providers).where(eq(t.providers.id, id)).get();
}

export function requireProvider(id: string) {
  const provider = loadProvider(id);
  if (!provider) throw new AppError(404, 'provider not found', 'not_found');
  return provider;
}

function loadVerificationRun(id: string) {
  return db.select().from(t.verificationRuns).where(eq(t.verificationRuns.id, id)).get();
}

export function requireVerificationRun(id: string) {
  const run = loadVerificationRun(id);
  if (!run) throw new AppError(404, 'verification run not found', 'not_found');
  return run;
}

/** Clamp a client-supplied list limit to [1, max] (fallback when absent/NaN). */
export function boundedLimit(limit: number, fallback: number, max = 500): number {
  return Math.min(Math.max(Math.trunc(limit) || fallback, 1), max);
}

/** Return a lane to idle with no current work pointers (retry/resolve paths). */
export function resetProjectToIdle(
  projectId: string,
  exec: Pick<typeof db, 'update'> = db,
) {
  exec.update(t.projects).set({
    state: 'idle',
    currentTaskId: null,
    currentExecutionId: null,
    lastError: null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, projectId)).run();
}

export function loadMaintenanceJob(id: string) {
  return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).get();
}

export function requireMaintenanceJob(id: string) {
  const job = loadMaintenanceJob(id);
  if (!job) throw new AppError(404, 'maintenance job not found', 'not_found');
  return job;
}

export function findActiveExecution(projectId: string): Execution | undefined {
  return db.select().from(t.executions)
    .where(and(
      eq(t.executions.projectId, projectId),
      inArray(t.executions.status, ACTIVE_EXEC_STATUSES),
    ))
    .get() as Execution | undefined;
}

export function latestContinueExecution(projectId: string, taskId?: string | null): Execution | undefined {
  return db.select().from(t.executions)
    .where(and(
      eq(t.executions.projectId, projectId),
      taskId ? eq(t.executions.taskId, taskId) : sql`1 = 1`,
      eq(t.executions.template, 'continue'),
    ))
    .orderBy(desc(t.executions.startedAt))
    .get() as Execution | undefined;
}

/** Provider row for `name` (first by that name), creating a default custom provider when absent. */
export function ensureProviderByName(name: string) {
  const existing = db.select().from(t.providers).where(eq(t.providers.name, name)).get();
  if (existing) return existing;
  const id = ulid();
  db.insert(t.providers).values({
    id,
    name,
    connection: 'default',
    type: 'custom',
    maxConcurrency: env.FACTORY_MODEL_CONCURRENCY,
    health: 'unknown',
  }).run();
  return loadProvider(id);
}
export function requireExecution(id: string): Execution {
  const execution = loadExecution(id);
  if (!execution) throw new AppError(404, 'execution not found', 'not_found');
  return execution;
}
export function loadIntervention(id: string) {
  return db.select().from(t.interventions).where(eq(t.interventions.id, id)).get();
}
export function requireIntervention(id: string) {
  const intervention = loadIntervention(id);
  if (!intervention) throw new AppError(404, 'intervention not found', 'not_found');
  return intervention;
}
/** Settings KV read: the JSON value stored for `key`, if any. */
export function getSetting<T>(key: string): T | undefined {
  const row = db.select().from(t.settings).where(eq(t.settings.key, key)).get();
  return row?.value as T | undefined;
}
/** Settings KV write (upsert). */
export function setSetting(key: string, value: unknown) {
  db.insert(t.settings).values({ key, value })
    .onConflictDoUpdate({
      target: t.settings.key,
      set: { value, updatedAt: new Date() },
    })
    .run();
}
/**
 * Reset a blocked/failed task to pending for a fresh loop: counters that
 * blocked it cleared, stale review/error meta dropped (retry + resolve).
 */
export function resetTaskForRetry(task: Task) {
  const { review: _review, error: _error, ...meta } = task.meta;
  db.update(t.tasks).set({
    status: 'pending',
    continuationCount: 0,
    failureCount: 0,
    reviewCount: 0,
    currentExecutionId: null,
    meta,
    updatedAt: new Date(),
  }).where(eq(t.tasks.id, task.id)).run();
}
export function patchTaskMeta(taskId: string, patch: Partial<TaskMeta>) {
  const task = loadTask(taskId);
  if (!task) return;
  db.update(t.tasks)
    .set({ meta: { ...task.meta, ...patch }, updatedAt: new Date() })
    .where(eq(t.tasks.id, taskId))
    .run();
}
