import type {
  Project, ProjectState, TaskStatus,
} from '@factory/shared';
import { transition } from '../transitions';
import { and, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '../../db/client';
import { loadTask, patchProject, patchTask, type TaskPatch } from '../../db/queries';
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

export function setTaskStatus(taskId: string, status: TaskStatus, patch: TaskPatch = {}) {
  const task = loadTask(taskId);
  if (!task) return;
  if (task.status === status && Object.keys(patch).length === 0) return;
  patchTask(taskId, { ...patch, status });
  if (task.status !== status) {
    eventLog.append({
      projectId: task.projectId,
      type: 'task.state.changed',
      payload: { taskId, from: task.status, to: status },
    });
  }
}

export function setCurrentTask(projectId: string, taskId: string) {
  patchProject(projectId, { currentTaskId: taskId });
}

export function setCurrentExecution(projectId: string, executionId: string) {
  patchProject(projectId, { currentExecutionId: executionId });
}

export function clearCurrent(project: Project) {
  patchProject(project.id, {
    currentTaskId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
  });
}

export function clearCurrentExecution(project: Project) {
  patchProject(project.id, { currentExecutionId: null });
}

