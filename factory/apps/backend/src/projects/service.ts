import { resolve } from 'node:path';
import { and, asc, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { mergeProjectConfig, type ProjectConfig } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { canonicalPath, currentBranch, headInfo, recentCommits, statusPorcelain } from '../git/ops';
import { kick } from '../runtime';
import { parse } from '../validation';
import { runVerification as runVerificationNow } from '../verification/service';
import { inspectProject } from './inspect';

export const projectConfigSchema = z.object({
  todoDir: z.string().min(1).optional(),
  queueOrder: z.enum(['alphabetical', 'manual']).optional(),
  continuationPrompt: z.string().optional(),
  reviewPrompt: z.string().optional(),
  maintenancePrompt: z.string().optional(),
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
  const repoPath = canonicalPath(input.repoPath);
  // Match an existing row registered under a symlinked spelling of the
  // same directory, then normalize its stored path to the real one.
  const existing = db.select().from(t.projects).all()
    .find((project) => canonicalPath(project.repoPath) === repoPath);
  const config = mergeProjectConfig({ ...existing?.config, ...input.config });
  const inspected = inspectProject(repoPath, config);
  const detected = { ...inspected.detected, todoFiles: inspected.todoFiles };

  if (!existing) {
    const id = ulid();
    const name = input.name ?? repoPath.split('/').filter(Boolean).at(-1) ?? 'project';
    db.insert(t.projects).values({
      id,
      name,
      description: input.description ?? null,
      repoPath,
      remoteUrl: inspected.remoteUrl,
      defaultBranch: inspected.defaultBranch,
      language: inspected.language,
      packageManager: inspected.packageManager,
      config,
      meta: { detected },
      state: 'idle',
    }).run();
    return getProject(id);
  }

  db.update(t.projects).set({
    repoPath,
    name: input.name ?? existing.name,
    description: input.description ?? existing.description,
    remoteUrl: inspected.remoteUrl,
    defaultBranch: inspected.defaultBranch,
    language: inspected.language,
    packageManager: inspected.packageManager,
    config: input.config ? mergeProjectConfig({ ...existing.config, ...input.config }) : existing.config,
    meta: { ...existing.meta, detected },
    updatedAt: new Date(),
  }).where(eq(t.projects.id, existing.id)).run();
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
  const detected = { ...inspected.detected, todoFiles: inspected.todoFiles };
  db.update(t.projects).set({
    remoteUrl: inspected.remoteUrl,
    defaultBranch: inspected.defaultBranch,
    language: inspected.language,
    packageManager: inspected.packageManager,
    meta: { ...project.meta, detected },
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();
  return { projectId: project.id, todoFiles: inspected.todoFiles, inspected };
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

export function projectGitStatus(id: string) {
  const { repoPath } = getProject(id);
  const dirtyFiles = statusPorcelain(repoPath).split('\n').filter(Boolean);
  return {
    branch: currentBranch(repoPath),
    dirty: dirtyFiles.length > 0,
    dirtyFiles,
    head: headInfo(repoPath),
  };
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
