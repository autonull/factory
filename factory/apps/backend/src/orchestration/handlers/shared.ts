import type {
  Project, ProjectState, Task, TaskStatus,
} from '@factory/shared';
import { transition } from '../transitions';
import { resolveInRepo } from '../../files';
import { and, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '../../db/client';
import { loadTask } from '../../db/queries';
import { eventLog } from '../../events/log';
import * as t from '../../db/schema';

export async function createIntervention(
  project: Project,
  details: Record<string, unknown> & { reason: string; taskId?: string },
): Promise<string> {
  const taskId = details.taskId ?? null;
  const existing = db.select({ id: t.interventions.id }).from(t.interventions)
    .where(and(
      eq(t.interventions.projectId, project.id),
      eq(t.interventions.status, 'open'),
      eq(t.interventions.reason, details.reason),
      taskId ? eq(t.interventions.taskId, taskId) : sql`1 = 1`,
    ))
    .get();
  if (existing) return existing.id;

  return insertIntervention({
    projectId: project.id,
    taskId,
    executionId: project.currentExecutionId ?? null,
    reason: details.reason,
    details,
  });
}
/** Insert an intervention row plus its created event (no open-row dedup). */
export function insertIntervention(values: {
  projectId: string;
  taskId?: string | null;
  executionId?: string | null;
  reason: string;
  details: Record<string, unknown>;
}): string {
  const id = ulid();
  db.insert(t.interventions).values({
    id,
    projectId: values.projectId,
    taskId: values.taskId ?? null,
    executionId: values.executionId ?? null,
    reason: values.reason,
    details: values.details,
  }).run();
  eventLog.append({
    projectId: values.projectId,
    type: 'intervention.created',
    payload: { interventionId: id, reason: values.reason },
  });
  return id;
}

/** Block the task (status + intervention) and park the lane in `blocked`. */
export async function blockTask(
  project: Project,
  taskId: string,
  reason: string,
  details: Record<string, unknown> = {},
  fromState: ProjectState = project.state,
) {
  setTaskStatus(taskId, 'blocked');
  await createIntervention(project, { reason, taskId, ...details });
  return transition(project.id, fromState, 'blocked');
}

export function setTaskStatus(taskId: string, status: TaskStatus) {
  const task = loadTask(taskId);
  if (!task || task.status === status) return;
  db.update(t.tasks).set({ status, updatedAt: new Date() }).where(eq(t.tasks.id, taskId)).run();
  eventLog.append({
    projectId: task.projectId,
    type: 'task.state.changed',
    payload: { taskId, from: task.status, to: status },
  });
}

export function setCurrentTask(projectId: string, taskId: string) {
  db.update(t.projects).set({ currentTaskId: taskId, updatedAt: new Date() })
    .where(eq(t.projects.id, projectId)).run();
}

export function setCurrentExecution(projectId: string, executionId: string) {
  db.update(t.projects).set({ currentExecutionId: executionId, updatedAt: new Date() })
    .where(eq(t.projects.id, projectId)).run();
}

export function clearCurrent(project: Project) {
  db.update(t.projects).set({
    currentTaskId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();
}

export function clearCurrentExecution(project: Project) {
  db.update(t.projects).set({ currentExecutionId: null, updatedAt: new Date() })
    .where(eq(t.projects.id, project.id)).run();
}

export function resolveTaskPath(project: Project, task: Task): string {
  return resolveInRepo(project.repoPath, task.path);
}
