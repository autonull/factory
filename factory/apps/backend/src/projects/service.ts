import { isAbsolute, resolve } from 'node:path';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { mergeProjectConfig, type ProjectConfig } from '@factory/shared';
import { factoryRoot } from '../config';
import { db } from '../db/client';
import { requireProject } from '../db/queries';
import * as t from '../db/schema';
import { AppError } from '../errors';
import {
  canonicalPath, currentBranch, expandHome, headInfo, recentCommits, statusPorcelain,
} from '../git/ops';
import { seedPromptJobs } from '../maintenance/service';
import { parse } from '../validation';
import { runVerification as runVerificationNow } from '../verification/service';
import { inspectProject } from './inspect';

export const projectConfigSchema = z.object({
  todoDir: z.string().min(1).optional(),
  continuationPrompt: z.string().optional(),
  reviewPrompt: z.string().optional(),
  maintenancePrompt: z.string().optional(),
  reviewPolicy: z.enum(['disabled', 'always']).optional(),
  // Upper bounds: absurd values (a typo'd extra digit) must fail validation
  // instead of silently disabling caps — a timeout above 2^31ms overflows
  // Node's setTimeout and fires after ~1ms.
  maxContinuations: z.number().int().positive().max(100).optional(),
  maxReviews: z.number().int().nonnegative().max(20).optional(),
  maxExecutionFailures: z.number().int().positive().max(50).optional(),
  verificationPolicy: z.enum(['required', 'advisory', 'none']).optional(),
  verificationRequiredSuites: z.array(z.string()).optional(),
  gitPolicy: z.enum(['opencode_managed', 'factory_managed', 'human_approval']).optional(),
  requireCleanWorktree: z.boolean().optional(),
  streamingEnabled: z.boolean().optional(),
  executionTimeoutMs: z.number().int().positive().max(86_400_000).optional(),
  verificationTimeoutMs: z.number().int().positive().max(86_400_000).optional(),
  modelPreferences: z.array(z.string()).optional(),
  agent: z.string().min(1).max(100).optional(),
  stageAgents: z.object({
    continue: z.string().min(1).max(100).optional(),
    review: z.string().min(1).max(100).optional(),
    maintenance: z.string().min(1).max(100).optional(),
  }).optional(),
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
  return requireProject(id);
}

const TOMBSTONE_KEY = 'unregisteredRepos';

export function unregisteredRepoPaths(): Set<string> {
  const row = db.select().from(t.settings).where(eq(t.settings.key, TOMBSTONE_KEY)).get();
  const value = row?.value;
  return new Set(Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);
}

function setUnregisteredRepoPaths(paths: Set<string>) {
  const value = [...paths];
  db.delete(t.settings).where(eq(t.settings.key, TOMBSTONE_KEY)).run();
  db.insert(t.settings).values({ key: TOMBSTONE_KEY, value }).run();
}

/** Operator-typed paths: `~/…` expands, relatives resolve against the
 * workspace root (the factory's parent), matching where repos live. */
function resolveRegisterPath(input: string): string {
  const expanded = expandHome(input.trim());
  const absolute = isAbsolute(expanded)
    ? expanded
    : resolve(resolve(factoryRoot, '..'), expanded);
  return canonicalPath(absolute);
}

export function registerProject(value: unknown) {
  const input = parse(createProjectSchema, value);
  const repoPath = resolveRegisterPath(input.repoPath);
  // Explicit registration (form/script) revives a previously unregistered repo.
  const tombstones = unregisteredRepoPaths();
  if (tombstones.delete(repoPath)) setUnregisteredRepoPaths(tombstones);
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
    // Built-in prompt jobs seed from backend config at registration
    // (there is no prompt-editor screen; see TODO.factory.6).
    seedPromptJobs(id);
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
  // A typo'd required-suite name can never match a run summary, so every
  // task would block at the gate forever. Reject unknown names up front
  // (when detection data exists to judge by).
  const required = input.config?.verificationRequiredSuites;
  if (required) {
    const detected = (project.meta.detected as { suites?: Array<{ name: string }> } | undefined)?.suites;
    if (Array.isArray(detected)) {
      const known = new Set(detected.map((suite) => suite.name));
      const unknown = required.filter((name) => !name || !known.has(name));
      if (unknown.length > 0) {
        throw new AppError(
          400,
          `unknown verificationRequiredSuites: ${unknown.map((name) => name || '(empty)').join(', ')}`
            + ` — detected suites: ${[...known].join(', ') || '(none)'}`,
          'unknown_suites',
        );
      }
    }
  }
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
  const project = getProject(id);
  const active = db.select({ id: t.executions.id }).from(t.executions)
    .where(and(
      eq(t.executions.projectId, id),
      sql`${t.executions.status} in ('starting','running')`,
    ))
    .get();
  if (active) throw new AppError(409, 'project has an active execution', 'execution_active');
  db.delete(t.projects).where(eq(t.projects.id, id)).run();
  // Tombstone: portfolio auto-sync must not resurrect an unregistered repo.
  const tombstones = unregisteredRepoPaths();
  tombstones.add(canonicalPath(project.repoPath));
  setUnregisteredRepoPaths(tombstones);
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
  // UI-facing reads get a short fuse: WS requests are serialized per
  // client, so a 30s git hang would freeze the whole tab. A timeout here
  // throws and surfaces as the panel's error state — honest and brief.
  const dirtyFiles = statusPorcelain(repoPath, 5_000).split('\n').filter(Boolean);
  return {
    branch: currentBranch(repoPath, 5_000),
    dirty: dirtyFiles.length > 0,
    dirtyFiles,
    head: headInfo(repoPath, 5_000),
  };
}

export function projectVerification(id: string) {
  return db.select().from(t.verificationRuns)
    .where(eq(t.verificationRuns.projectId, id))
    .orderBy(desc(t.verificationRuns.startedAt))
    .limit(100)
    .all();
}

export function runProjectVerification(id: string, force = false) {
  return runVerificationNow(id, force);
}
