import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { ACTIVE_EXEC_STATUSES, mergeProjectConfig } from '@factory/shared';
import type { Execution, Project, Turn, TurnMeta } from '@factory/shared';
import { ulid } from 'ulid';
import { db } from './client';
import { env } from '../config';
import { AppError } from '../errors';
import * as t from './schema';

function requireRow<T>(row: T | undefined, label: string): T {
  if (!row) throw new AppError(404, `${label} not found`, 'not_found');
  return row;
}

export function loadProject(id: string): Project | undefined {
  const row = db.select().from(t.projects).where(eq(t.projects.id, id)).get() as Project | undefined;
  // Rows registered before a config field existed must still get its
  // default: code reads project.config.maxTurnsPerRun etc. directly.
  return row ? { ...row, config: mergeProjectConfig(row.config) } : undefined;
}

export function requireProject(id: string): Project {
  return requireRow(loadProject(id), 'project');
}

export function loadTurn(id: string | null | undefined): Turn | undefined {
  if (!id) return undefined;
  return db.select().from(t.turns).where(eq(t.turns.id, id)).get() as Turn | undefined;
}

export function requireTurn(id: string): Turn {
  return requireRow(loadTurn(id), 'turn');
}

export function loadExecution(id: string | null | undefined): Execution | undefined {
  if (!id) return undefined;
  return db.select().from(t.executions).where(eq(t.executions.id, id)).get() as Execution | undefined;
}

export function loadModel(id: string) {
  return db.select().from(t.models).where(eq(t.models.id, id)).get();
}

export function requireModel(id: string) {
  return requireRow(loadModel(id), 'model');
}

export function loadProvider(id: string) {
  return db.select().from(t.providers).where(eq(t.providers.id, id)).get();
}

export function requireProvider(id: string) {
  return requireRow(loadProvider(id), 'provider');
}

function loadVerificationRun(id: string) {
  return db.select().from(t.verificationRuns).where(eq(t.verificationRuns.id, id)).get();
}

export function requireVerificationRun(id: string) {
  return requireRow(loadVerificationRun(id), 'verification run');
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
    currentTurnId: null,
    currentExecutionId: null,
    lastError: null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, projectId)).run();
}

export function loadMaintenanceJob(id: string) {
  return db.select().from(t.maintenanceJobs).where(eq(t.maintenanceJobs.id, id)).get();
}

export function requireMaintenanceJob(id: string) {
  return requireRow(loadMaintenanceJob(id), 'maintenance job');
}

export function findActiveExecution(projectId: string): Execution | undefined {
  return db.select().from(t.executions)
    .where(and(
      eq(t.executions.projectId, projectId),
      inArray(t.executions.status, ACTIVE_EXEC_STATUSES),
    ))
    .get() as Execution | undefined;
}

export function latestContinueExecution(projectId: string, turnId?: string | null): Execution | undefined {
  return db.select().from(t.executions)
    .where(and(
      eq(t.executions.projectId, projectId),
      turnId ? eq(t.executions.turnId, turnId) : sql`1 = 1`,
      eq(t.executions.template, 'continue'),
    ))
    .orderBy(desc(t.executions.startedAt))
    .get() as Execution | undefined;
}

export function requireExecution(id: string): Execution {
  return requireRow(loadExecution(id), 'execution');
}

export function loadIntervention(id: string) {
  return db.select().from(t.interventions).where(eq(t.interventions.id, id)).get();
}

export function requireIntervention(id: string) {
  return requireRow(loadIntervention(id), 'intervention');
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
export function resetTurnForRetry(task: Turn) {
  const { review: _review, error: _error, generator: _generator, ...meta } = task.meta;
  db.update(t.turns).set({
    status: 'pending',
    continuationCount: 0,
    failureCount: 0,
    reviewCount: 0,
    currentExecutionId: null,
    meta,
    updatedAt: new Date(),
  }).where(eq(t.turns.id, task.id)).run();
}

export function patchTurnMeta(turnId: string, patch: Partial<TurnMeta>) {
  const task = loadTurn(turnId);
  if (!task) return;
  db.update(t.turns)
    .set({ meta: { ...task.meta, ...patch }, updatedAt: new Date() })
    .where(eq(t.turns.id, turnId))
    .run();
}

/** Patch a project row by id (stamps updatedAt); `exec` lets callers
 * fold the write into an existing transaction. */
export function patchProject(
  id: string,
  patch: Partial<typeof t.projects.$inferInsert>,
  exec: Pick<typeof db, 'update'> = db,
) {
  exec.update(t.projects).set({ ...patch, updatedAt: new Date() })
    .where(eq(t.projects.id, id)).run();
}

/** Patch a task row by id (stamps updatedAt); see patchProject. */
export function patchTurn(
  id: string,
  patch: Partial<typeof t.turns.$inferInsert>,
  exec: Pick<typeof db, 'update'> = db,
) {
  exec.update(t.turns).set({ ...patch, updatedAt: new Date() })
    .where(eq(t.turns.id, id)).run();
}

export type TurnPatch = Partial<typeof t.turns.$inferInsert>;
