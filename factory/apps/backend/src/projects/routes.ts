import { resolve } from 'node:path';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import { mergeProjectConfig, type ProjectConfig, type TaskStatus } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { recentCommits } from '../git/ops';
import { kick } from '../runtime';
import { parse } from '../validation';
import { inspectProject } from './inspect';

const configSchema = z.object({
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
  config: configSchema.optional(),
});

const patchProjectSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  config: configSchema.optional(),
});

function nextPositions(projectId: string, count: number): number {
  const row = db.select({ max: sql<number>`coalesce(max(${t.tasks.queuePosition}), -1)` })
    .from(t.tasks)
    .where(eq(t.tasks.projectId, projectId))
    .get();
  return Number(row?.max ?? -1) + 1 + count;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function insertTasks(
  tx: Tx,
  projectId: string,
  paths: string[],
  startPosition: number,
  kind: 'todo' | 'maintenance' = 'todo',
) {
  paths.forEach((path, index) => {
    tx.insert(t.tasks).values({
      id: ulid(),
      projectId,
      kind,
      path,
      queuePosition: startPosition + index,
      status: 'pending',
    }).run();
  });
}

export const projectRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/v1/projects', async () => db.select().from(t.projects).all());

  fastify.post('/api/v1/projects', async (request, reply) => {
    const input = parse(createProjectSchema, request.body);
    const repoPath = resolve(input.repoPath);
    const existing = db.select().from(t.projects)
      .where(eq(t.projects.repoPath, repoPath))
      .get();
    const config = mergeProjectConfig({ ...existing?.config, ...input.config });
    const inspected = inspectProject(repoPath, config);

    if (!existing) {
      const id = ulid();
      const name = input.name ?? input.repoPath.split('/').filter(Boolean).at(-1) ?? 'project';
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
      return reply.code(201).send(db.select().from(t.projects).where(eq(t.projects.id, id)).get());
    }

    const existingTasks = db.select({ path: t.tasks.path }).from(t.tasks)
      .where(eq(t.tasks.projectId, existing.id))
      .all();
    const known = new Set(existingTasks.map((task) => task.path));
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
      if (added.length > 0) {
        insertTasks(tx, existing.id, added, nextPositions(existing.id, 0));
      }
    });
    if (existing.state === 'finished' && added.length > 0) {
      db.update(t.projects).set({ state: 'idle' }).where(eq(t.projects.id, existing.id)).run();
    }
    kick();
    return db.select().from(t.projects).where(eq(t.projects.id, existing.id)).get();
  });

  fastify.get<{ Params: { id: string } }>('/api/v1/projects/:id', async (request) => {
    const project = db.select().from(t.projects).where(eq(t.projects.id, request.params.id)).get();
    if (!project) throw new AppError(404, 'project not found', 'not_found');
    return project;
  });

  fastify.patch<{ Params: { id: string } }>('/api/v1/projects/:id', async (request) => {
    const input = parse(patchProjectSchema, request.body);
    const project = db.select().from(t.projects).where(eq(t.projects.id, request.params.id)).get();
    if (!project) throw new AppError(404, 'project not found', 'not_found');
    const config: ProjectConfig | undefined = input.config
      ? mergeProjectConfig({ ...project.config, ...input.config })
      : undefined;
    db.update(t.projects).set({
      ...(input.name ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(config ? { config } : {}),
      updatedAt: new Date(),
    }).where(eq(t.projects.id, project.id)).run();
    return db.select().from(t.projects).where(eq(t.projects.id, project.id)).get();
  });

  fastify.delete<{ Params: { id: string } }>('/api/v1/projects/:id', async (request, reply) => {
    const project = db.select({ id: t.projects.id }).from(t.projects)
      .where(eq(t.projects.id, request.params.id)).get();
    if (!project) throw new AppError(404, 'project not found', 'not_found');
    const active = db.select({ id: t.executions.id }).from(t.executions)
      .where(and(
        eq(t.executions.projectId, project.id),
        sql`${t.executions.status} in ('starting','running')`,
      ))
      .get();
    if (active) throw new AppError(409, 'project has an active execution', 'execution_active');
    db.delete(t.projects).where(eq(t.projects.id, project.id)).run();
    return reply.code(204).send();
  });

  fastify.post<{ Params: { id: string } }>('/api/v1/projects/:id/inspect', async (request) => {
    const project = db.select().from(t.projects).where(eq(t.projects.id, request.params.id)).get();
    if (!project) throw new AppError(404, 'project not found', 'not_found');
    const inspected = inspectProject(project.repoPath, project.config);
    const existingTasks = db.select({ path: t.tasks.path }).from(t.tasks)
      .where(eq(t.tasks.projectId, project.id))
      .all();
    const known = new Set(existingTasks.map((task) => task.path));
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
    return {
      projectId: project.id,
      added,
      inspected,
    };
  });

  fastify.get<{ Params: { id: string } }>('/api/v1/projects/:id/tasks', async (request) => {
    return db.select().from(t.tasks)
      .where(eq(t.tasks.projectId, request.params.id))
      .orderBy(asc(t.tasks.queuePosition))
      .all();
  });

  fastify.get<{ Params: { id: string } }>('/api/v1/projects/:id/commits', async (request) => {
    const project = db.select({ repoPath: t.projects.repoPath }).from(t.projects)
      .where(eq(t.projects.id, request.params.id)).get();
    if (!project) throw new AppError(404, 'project not found', 'not_found');
    return recentCommits(project.repoPath);
  });

  fastify.get<{ Params: { id: string } }>('/api/v1/projects/:id/verification', async (request) => {
    return db.select().from(t.verificationRuns)
      .where(eq(t.verificationRuns.projectId, request.params.id))
      .orderBy(asc(t.verificationRuns.startedAt))
      .all();
  });

  fastify.post<{ Params: { id: string } }>('/api/v1/projects/:id/verification/run', async (request, reply) => {
    return reply.code(501).send({
      status: 'skipped',
      note: 'verification ships in milestone C',
      projectId: request.params.id,
    });
  });
};

export const taskStatuses: TaskStatus[] = [
  'pending', 'active', 'checking', 'reviewing', 'verifying',
  'completed', 'blocked', 'paused', 'skipped', 'failed',
];


