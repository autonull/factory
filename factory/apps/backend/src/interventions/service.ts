import { and, desc, eq } from 'drizzle-orm';
import type { Project, Task } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { loadExecution, loadProject, loadTask } from '../db/queries';
import { eventLog } from '../events/log';
import { AppError } from '../errors';
import {
  commitAll, headSha, isAncestor, logSince, revList, statusPorcelain,
} from '../git/ops';
import { kick } from '../runtime';

export function listInterventions(status?: 'open' | 'resolved' | 'dismissed') {
  const query = db.select().from(t.interventions);
  return (status ? query.where(eq(t.interventions.status, status)) : query)
    .orderBy(desc(t.interventions.createdAt))
    .all();
}

export function listProjectInterventions(projectId: string) {
  return db.select().from(t.interventions)
    .where(eq(t.interventions.projectId, projectId))
    .orderBy(desc(t.interventions.createdAt))
    .all();
}

function approveCommit(project: Project, task: Task, interventionId: string) {
  const execution = loadExecution(task.currentExecutionId ?? project.currentExecutionId);
  const since = (execution?.startedAt ?? new Date()).toISOString();
  const base = execution?.baseSha ?? null;
  const head = headSha(project.repoPath);
  let shas: string[] = [];
  if (base && head && base !== head && isAncestor(project.repoPath, base, head)) {
    shas = revList(project.repoPath, base, head);
  } else if (!base || head !== base) {
    shas = logSince(project.repoPath, since);
  }
  if (shas.length === 0 && statusPorcelain(project.repoPath)) {
    const sha = commitAll(project.repoPath, `factory: approved ${task.path}`);
    if (sha) shas = [sha];
  }

  db.transaction((tx) => {
    tx.update(t.tasks).set({
      status: 'completed',
      currentExecutionId: null,
      updatedAt: new Date(),
      meta: { ...task.meta, ...(shas.length > 0 ? { commits: shas } : {}) },
    }).where(eq(t.tasks.id, task.id)).run();
    if (execution) {
      tx.update(t.executions).set({
        meta: { ...execution.meta, ...(shas.length > 0 ? { commits: shas } : {}) },
      }).where(eq(t.executions.id, execution.id)).run();
    }
    tx.update(t.projects).set({
      state: 'idle',
      currentTaskId: null,
      currentExecutionId: null,
      lastError: null,
      updatedAt: new Date(),
    }).where(eq(t.projects.id, project.id)).run();
  });
  eventLog.append({
    projectId: project.id,
    type: 'commit.approved',
    payload: { interventionId, taskId: task.id, commits: shas },
  });
  kick();
}

export function resolveIntervention(
  id: string,
  status: 'resolved' | 'dismissed',
  resolution?: string,
) {
  const intervention = db.select().from(t.interventions).where(eq(t.interventions.id, id)).get();
  if (!intervention) throw new AppError(404, 'intervention not found', 'not_found');

  db.update(t.interventions).set({
    status,
    resolution: resolution ?? null,
    resolvedAt: new Date(),
  }).where(eq(t.interventions.id, intervention.id)).run();

  const remaining = db.select({ id: t.interventions.id }).from(t.interventions)
    .where(and(
      eq(t.interventions.projectId, intervention.projectId),
      eq(t.interventions.status, 'open'),
    ))
    .get();
  if (!remaining) {
    const project = loadProject(intervention.projectId);
    if (project?.state === 'blocked') {
      if (intervention.reason === 'commit_approval_required' && status === 'resolved') {
        const task = loadTask(intervention.taskId ?? project.currentTaskId);
        if (task) {
          approveCommit(project, task, intervention.id);
          return db.select().from(t.interventions)
            .where(eq(t.interventions.id, intervention.id))
            .get();
        }
      }
      db.update(t.projects).set({
        state: 'idle',
        currentTaskId: null,
        currentExecutionId: null,
        lastError: null,
        updatedAt: new Date(),
      }).where(eq(t.projects.id, project.id)).run();
      kick();
    }
  }
  return db.select().from(t.interventions).where(eq(t.interventions.id, intervention.id)).get();
}
