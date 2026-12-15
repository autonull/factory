import type {
  Project, ProjectState, TurnStatus,
} from '@factory/shared';
import { transition } from '../transitions';
import { and, eq, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '../../db/client';
import { loadTurn, patchProject, patchTurn, type TurnPatch } from '../../db/queries';
import { eventLog } from '../../events/log';
import * as t from '../../db/schema';

export async function createIntervention(
  project: Project,
  details: Record<string, unknown> & { reason: string; turnId?: string },
): Promise<string> {
  const turnId = details.turnId ?? null;
  const existing = db.select({ id: t.interventions.id }).from(t.interventions)
    .where(and(
      eq(t.interventions.projectId, project.id),
      eq(t.interventions.status, 'open'),
      eq(t.interventions.reason, details.reason),
      turnId ? eq(t.interventions.turnId, turnId) : sql`1 = 1`,
    ))
    .get();
  if (existing) return existing.id;

  return insertIntervention({
    projectId: project.id,
    turnId,
    executionId: project.currentExecutionId ?? null,
    reason: details.reason,
    details,
  });
}
/** Insert an intervention row plus its created event (no open-row dedup). */
export function insertIntervention(values: {
  projectId: string;
  turnId?: string | null;
  executionId?: string | null;
  reason: string;
  details: Record<string, unknown>;
}): string {
  const id = ulid();
  db.insert(t.interventions).values({
    id,
    projectId: values.projectId,
    turnId: values.turnId ?? null,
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
  turnId: string,
  reason: string,
  details: Record<string, unknown> = {},
  fromState: ProjectState = project.state,
) {
  setTurnStatus(turnId, 'blocked');
  await createIntervention(project, { reason, turnId, ...details });
  return transition(project.id, fromState, 'blocked');
}

export function setTurnStatus(turnId: string, status: TurnStatus, patch: TurnPatch = {}) {
  const task = loadTurn(turnId);
  if (!task) return;
  if (task.status === status && Object.keys(patch).length === 0) return;
  patchTurn(turnId, { ...patch, status });
  if (task.status !== status) {
    eventLog.append({
      projectId: task.projectId,
      type: 'turn.state.changed',
      payload: { turnId, from: task.status, to: status },
    });
  }
}

export function setCurrentTask(projectId: string, turnId: string) {
  patchProject(projectId, { currentTurnId: turnId });
}

export function setCurrentExecution(projectId: string, executionId: string) {
  patchProject(projectId, { currentExecutionId: executionId });
}

export function clearCurrent(project: Project) {
  patchProject(project.id, {
    currentTurnId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
  });
}

export function clearCurrentExecution(project: Project) {
  patchProject(project.id, { currentExecutionId: null });
}

