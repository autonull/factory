import { and, desc, eq } from 'drizzle-orm';
import type { InterventionDecision, InterventionStatus, Project, Task } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { boundedLimit, loadExecution, loadIntervention, loadProject, loadTask, requireIntervention, resetProjectToIdle, resetTaskForRetry } from '../db/queries';
import { eventLog } from '../events/log';
import {
  changedFiles, commitAll, headSha, isAncestor, logSince, revList, statusPorcelain,
} from '../git/ops';
import { kick } from '../runtime';

function listWhere(condition: ReturnType<typeof eq> | undefined, limit: number) {
  const query = db.select().from(t.interventions);
  return (condition ? query.where(condition) : query)
    .orderBy(desc(t.interventions.createdAt))
    .limit(boundedLimit(limit, 500))
    .all();
}

export function listInterventions(status?: InterventionStatus, limit = 500) {
  return listWhere(status ? eq(t.interventions.status, status) : undefined, limit);
}

export function listProjectInterventions(projectId: string, limit = 500) {
  return listWhere(eq(t.interventions.projectId, projectId), limit);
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
    // Scope the approval commit to paths changed since the execution
    // base instead of sweeping the whole tree with `git add -A`.
    const paths = base ? changedFiles(project.repoPath, base) : undefined;
    const sha = commitAll(project.repoPath, `factory: approved ${task.path}`, paths);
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
    resetProjectToIdle(project.id, tx);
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
  status: InterventionDecision,
  resolution?: string,
) {
  const intervention = requireIntervention(id);

  // CAS: only an open intervention can be decided. A double-click or a
  // second tab resolving again is a no-op, never a second approval
  // commit of whatever happens to be dirty now.
  const decided = db.update(t.interventions).set({
    status,
    resolution: resolution ?? null,
    resolvedAt: new Date(),
  }).where(and(eq(t.interventions.id, intervention.id), eq(t.interventions.status, 'open')))
    .returning({ id: t.interventions.id }).all();
  if (decided.length === 0) {
    return loadIntervention(intervention.id);
  }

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
          try {
            approveCommit(project, task, intervention.id);
          } catch (error) {
            // Reopen: a failed approval must not strand the lane blocked
            // with zero open interventions (Resume would 409 forever).
            db.update(t.interventions).set({ status: 'open', resolvedAt: null, resolution: null })
              .where(eq(t.interventions.id, intervention.id)).run();
            throw error;
          }
          return loadIntervention(intervention.id);
        }
      }
      // Resolve means "I handled the cause — run it again": re-queue the
      // blocked task (counters reset like Retry) instead of stranding it.
      // Dismiss abandons it: the task stays blocked, Retry in Queue revives it.
      if (status === 'resolved') {
        const task = loadTask(intervention.taskId ?? project.currentTaskId);
        if (task && task.status === 'blocked') resetTaskForRetry(task);
      }
      resetProjectToIdle(project.id);
      kick();
    }
  }
  return loadIntervention(intervention.id);
}
