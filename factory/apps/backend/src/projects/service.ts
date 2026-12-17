import { isAbsolute, resolve } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import {
  GIT_POLICIES, REVIEW_POLICIES, VERIFICATION_POLICIES, mergeProjectConfig, type ProjectConfig,
} from '@factory/shared';
import { factoryRoot } from '../config';
import { db } from '../db/client';
import { findActiveExecution, getSetting, patchProject, requireProject, setSetting } from '../db/queries';
import * as t from '../db/schema';
import { AppError } from '../errors';
import {
  canonicalPath, currentBranch, expandHome, headInfo, recentCommits, statusPorcelain,
  isRepoRoot, remoteDefaultBranch, remoteUrl, repoRoot,
} from '../git/ops';
import { existsSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { seedPromptJobs } from '../maintenance/service';
import { packageManager, readJson } from './inspect';
import { clearLaneSession, sessionAfterRepoMove } from '../sessions/service';
import { parse } from '../validation';
import { inspectProject } from './inspect';

const projectConfigSchema = z.object({
  todoDir: z.string().min(1).optional(),
  continuationPrompt: z.string().optional(),
  reviewPrompt: z.string().optional(),
  maintenancePrompt: z.string().optional(),
  reviewPolicy: z.enum(REVIEW_POLICIES).optional(),
  // Upper bounds: absurd values (a typo'd extra digit) must fail validation
  // instead of silently disabling caps — a timeout above 2^31ms overflows
  // Node's setTimeout and fires after ~1ms.
  maxTurnsPerRun: z.number().int().positive().max(100).optional(),
  maxTurnsPerItem: z.number().int().positive().max(100).optional(),
  maxReviews: z.number().int().nonnegative().max(20).optional(),
  maxExecutionFailures: z.number().int().positive().max(50).optional(),
  verificationPolicy: z.enum(VERIFICATION_POLICIES).optional(),
  verificationRequiredSuites: z.array(z.string()).optional(),
  gitPolicy: z.enum(GIT_POLICIES).optional(),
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


const TOMBSTONE_KEY = 'unregisteredRepos';

export function unregisteredRepoPaths(): Set<string> {
  const value = getSetting<unknown>(TOMBSTONE_KEY);
  return new Set(Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);
}

function setUnregisteredRepoPaths(paths: Set<string>) {
  setSetting(TOMBSTONE_KEY, [...paths]);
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

/** The inspect-derived columns every write path stamps onto the row. */
function inspectedFields(inspected: ReturnType<typeof inspectProject>) {
  return {
    remoteUrl: inspected.remoteUrl,
    defaultBranch: inspected.defaultBranch,
    language: inspected.language,
    packageManager: inspected.packageManager,
  };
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
      ...inspectedFields(inspected),
      config,
      meta: { detected },
      state: 'idle',
    }).run();
    // Built-in prompt jobs seed from backend config at registration
    // (there is no prompt-editor screen; see TODO.factory.6).
    seedPromptJobs(id);
    return requireProject(id);
  }

  patchProject(existing.id, {
    repoPath,
    name: input.name ?? existing.name,
    description: input.description ?? existing.description,
    ...inspectedFields(inspected),
    config: input.config ? config : existing.config,
    // A repo-path move orphans the lane session (§2.8.3): sessions
    // live in the old repo's tool store, so the pointer clears and
    // the id is surfaced for adoption instead of silently continuing
    // a different repo's thread. Same-canonical-path re-registration
    // (symlink normalization) is not a move.
    meta: {
      ...existing.meta,
      detected,
      session: sessionAfterRepoMove(
        existing.meta.session,
        canonicalPath(existing.repoPath) !== repoPath,
      ),
    },
  });
  return requireProject(existing.id);
}

export function updateProject(id: string, value: unknown) {
  const input = parse(patchProjectSchema, value);
  const project = requireProject(id);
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
  patchProject(project.id, {
    ...(input.name ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(config ? { config } : {}),
  });
  return requireProject(project.id);
}

export function deleteProject(id: string) {
  const project = requireProject(id);
  if (findActiveExecution(id)) throw new AppError(409, 'project has an active execution', 'execution_active');
  clearLaneSession(id);
  db.delete(t.projects).where(eq(t.projects.id, id)).run();
  // Tombstone: portfolio auto-sync must not resurrect an unregistered repo.
  const tombstones = unregisteredRepoPaths();
  tombstones.add(canonicalPath(project.repoPath));
  setUnregisteredRepoPaths(tombstones);
}

export function inspectProjectById(id: string) {
  const project = requireProject(id);
  const inspected = inspectProject(project.repoPath, project.config);
  const detected = { ...inspected.detected, todoFiles: inspected.todoFiles };
  patchProject(project.id, {
    ...inspectedFields(inspected),
    meta: { ...project.meta, detected },
  });
  return { projectId: project.id, todoFiles: inspected.todoFiles, inspected };
}

export function inspectProjectPath(repoPathInput: string) {
  if (!isAbsolute(repoPathInput)) {
    throw new AppError(400, 'repoPath must be absolute', 'invalid_repo_path');
  }
  const repoPath = resolve(repoPathInput);
  if (!existsSync(repoPath)) {
    throw new AppError(400, `repoPath does not exist: ${repoPathInput}`, 'repo_not_found');
  }
  if (!statSync(repoPath).isDirectory()) {
    throw new AppError(400, `repoPath is not a directory: ${repoPathInput}`, 'not_a_directory');
  }
  if (!isRepoRoot(repoPath)) {
    const root = repoRoot(repoPath);
    if (root) {
      throw new AppError(
        400,
        `repoPath is inside the repository rooted at ${root} — register the root instead`,
        'not_git_repository',
      );
    }
    throw new AppError(400, `repoPath is not a git repository: ${repoPathInput}`, 'not_git_repository');
  }

  const pkg = readJson(resolve(repoPath, 'package.json'));
  const python = existsSync(resolve(repoPath, 'pyproject.toml'))
    || existsSync(resolve(repoPath, 'requirements.txt'));
  const language = pkg && python ? 'mixed' : pkg ? 'typescript' : python ? 'python' : null;
  const pm = packageManager(repoPath);

  return {
    name: basename(repoPath),
    language,
    packageManager: pm,
    remoteUrl: remoteUrl(repoPath),
    defaultBranch: remoteDefaultBranch(repoPath) ?? 'main',
    isGitRepo: true,
    hasPackageJson: !!pkg,
  };
}

export function listProjectTasks(id: string) {
  return db.select().from(t.turns)
    .where(eq(t.turns.projectId, id))
    .orderBy(asc(t.turns.queuePosition))
    .all();
}

export function projectCommits(id: string) {
  return recentCommits(requireProject(id).repoPath);
}

export function projectGitStatus(id: string) {
  const { repoPath } = requireProject(id);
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


