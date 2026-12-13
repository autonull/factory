import { resolve } from 'node:path';
import { and, asc, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { mergeProjectConfig, type ProjectConfig } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { recentCommits } from '../git/ops';
import { kick } from '../runtime';
import { parse } from '../validation';
import { runVerification as runVerificationNow } from '../verification/service';
import { inspectProject } from './inspect';

export const projectConfigSchema = z.object({
  todoDir: z.string().min(1).optional(),
  queueOrder: z.enum(['alphabetical', 'manual']).optional(),
  continuationPrompt: z.string().optional(),
  reviewPolicy: z.enum(['disabled', 'always']).optional(),
  maxContinuations: z.number().int().positive().optional(),
  maxReviews: z.number().int().nonnegative().optional(),
  maxExecutionFailures: z.number().int().positive().optional(),
  verificationPolicy: z.enum(['required', 'advisory', 'none']).optional(),
  verificationRequiredSuites: z.array(z.string()).optional(),
  gitPolicy: z.enum(['opencode_managed', 'factory_managed', 'human_approval']).optional(),
  requireCleanWorktree: z.boolean().optional(),
  allowDefaultBranch: z.boolean().optional(),
  streamingEnabled: z.boolean().optional(),
  executionTimeoutMs: z.number().int().positive().optional(),
  verificationTimeoutMs: z.number().int().positive().optional(),
  modelPreferences: z.array(z.string()).optional(),
  env: z.record(z.string()).optional(),
});

const createProjectSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  repoPath: z.string().min(1),
  config: projectConfigSchema.optional(),
});

const patchProjectSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  config: projectConfigSchema.optional(),
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function nextPositions(projectId: string, count: number): number {
  const row = db.select({ max: sql<number>`coalesce(max(${t.tasks.queuePosition}), -1)` })
    .from(t.tasks)
    .where(eq(t.tasks.projectId, projectId))
    .get();
  return Number(row?.max ?? -1) + 1 + count;
}

function insertTasks(tx: Tx, projectId: string, paths: string[], startPosition: number) {
  paths.forEach((path, index) => {
    tx.insert(t.tasks).values({
      id: ulid(),
      projectId,
      kind: 'todo',
      path,
      queuePosition: startPosition + index,
      status: 'pending',
    }).run();
  });
}

export function listProjects() {
  return db.select().from(t.projects).all();
}

export function getProject(id: string) {
  const project = db.select().from(t.projects).where(eq(t.projects.id, id)).get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');
  return project;
}

export function registerProject(value: unknown) {
  const input = parse(createProjectSchema, value);
  const repoPath = resolve(input.repoPath);
  const existing = db.select().from(t.projects)
    .where(eq(t.projects.repoPath, repoPath))
    .get();
  const config = mergeProjectConfig({ ...existing?.config, ...input.config });
  const inspected = inspectProject(repoPath, config);

  if (!existing) {
    const id = ulid();
    const name = input.name ?? repoPath.split('/').filter(Boolean).at(-1) ?? 'project';
    db.transaction((tx) => {
      tx.insert(t.projects).values({
        id,
        name,
        description: input.description ?? null,
        repoPath,
        remoteUrl: inspected.remoteUrl,
        defaultBranch: inspected.defaultBranch,
        language: inspected.language,
        packageManager: inspected.packageManager,
        config,
        meta: { detected: inspected.detected },
        state: 'idle',
      }).run();
      insertTasks(tx, id, inspected.todoFiles, 0);
    });
    kick();
    return getProject(id);
  }

  const known = new Set(
    db.select({ path: t.tasks.path }).from(t.tasks)
      .where(eq(t.tasks.projectId, existing.id))
      .all()
      .map((task) => task.path),
  );
  const added = inspected.todoFiles.filter((path) => !known.has(path));
  db.transaction((tx) => {
    tx.update(t.projects).set({
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      remoteUrl: inspected.remoteUrl,
      defaultBranch: inspected.defaultBranch,
      language: inspected.language,
      packageManager: inspected.packageManager,
      config: input.config ? mergeProjectConfig({ ...existing.config, ...input.config }) : existing.config,
      meta: { ...existing.meta, detected: inspected.detected },
      updatedAt: new Date(),
    }).where(eq(t.projects.id, existing.id)).run();
    if (added.length > 0) insertTasks(tx, existing.id, added, nextPositions(existing.id, 0));
  });
  if (existing.state === 'finished' && added.length > 0) {
    db.update(t.projects).set({ state: 'idle' }).where(eq(t.projects.id, existing.id)).run();
  }
  kick();
  return getProject(existing.id);
}

export function updateProject(id: string, value: unknown) {
  const input = parse(patchProjectSchema, value);
  const project = getProject(id);
  const config: ProjectConfig | undefined = input.config
    ? mergeProjectConfig({ ...project.config, ...input.config })
    : undefined;
  db.update(t.projects).set({
    ...(input.name ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(config ? { config } : {}),
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();
  return getProject(project.id);
}

export function deleteProject(id: string) {
  getProject(id);
  const active = db.select({ id: t.executions.id }).from(t.executions)
    .where(and(
      eq(t.executions.projectId, id),
      sql`${t.executions.status} in ('starting','running')`,
    ))
    .get();
  if (active) throw new AppError(409, 'project has an active execution', 'execution_active');
  db.delete(t.projects).where(eq(t.projects.id, id)).run();
}

export function inspectProjectById(id: string) {
  const project = getProject(id);
  const inspected = inspectProject(project.repoPath, project.config);
  const known = new Set(
    db.select({ path: t.tasks.path }).from(t.tasks)
      .where(eq(t.tasks.projectId, project.id))
      .all()
      .map((task) => task.path),
  );
  const added = inspected.todoFiles.filter((path) => !known.has(path));
  db.transaction((tx) => {
    tx.update(t.projects).set({
      remoteUrl: inspected.remoteUrl,
      defaultBranch: inspected.defaultBranch,
      language: inspected.language,
      packageManager: inspected.packageManager,
      meta: { ...project.meta, detected: inspected.detected },
      updatedAt: new Date(),
    }).where(eq(t.projects.id, project.id)).run();
    if (added.length > 0) insertTasks(tx, project.id, added, nextPositions(project.id, 0));
  });
  if (added.length > 0 && project.state === 'finished') {
    db.update(t.projects).set({ state: 'idle' }).where(eq(t.projects.id, project.id)).run();
  }
  if (added.length > 0) kick();
  return { projectId: project.id, added, inspected };
}

export function listProjectTasks(id: string) {
  return db.select().from(t.tasks)
    .where(eq(t.tasks.projectId, id))
    .orderBy(asc(t.tasks.queuePosition))
    .all();
}

export function projectCommits(id: string) {
  return recentCommits(getProject(id).repoPath);
}

export function projectVerification(id: string) {
  return db.select().from(t.verificationRuns)
    .where(eq(t.verificationRuns.projectId, id))
    .orderBy(asc(t.verificationRuns.startedAt))
    .all();
}

export function runProjectVerification(id: string, force = false) {
  return runVerificationNow(id, force);
}
