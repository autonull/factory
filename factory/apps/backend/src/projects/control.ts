import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { eventLog } from '../events/log';
import { executions } from '../executions/service';
import { kick } from '../runtime';
import { transition } from '../orchestration/transitions';

function loadProject(id: string) {
  const project = db.select().from(t.projects).where(eq(t.projects.id, id)).get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');
  return project;
}

export async function pauseProject(id: string, reason = 'human pause') {
  const project = loadProject(id);
  if (project.currentExecutionId) await executions.stop(project.currentExecutionId, reason);
  if (project.state !== 'paused') {
    db.update(t.projects).set({
      state: 'paused',
      currentExecutionId: null,
      stateEnteredAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(t.projects.id, id)).run();
    eventLog.append({
      projectId: id,
      type: 'project.state.changed',
      payload: { from: project.state, to: 'paused' },
    });
  }
  return loadProject(id);
}

export function resumeProject(id: string) {
  const project = loadProject(id);
  if (project.state === 'paused') transition(id, 'paused', 'idle');
  else if (project.state === 'finished') transition(id, 'finished', 'idle');
  kick();
  return loadProject(id);
}

export function startProject(id: string) {
  const project = loadProject(id);
  if (project.state === 'paused') transition(id, 'paused', 'idle');
  if (project.state === 'finished') transition(id, 'finished', 'idle');
  kick();
  return loadProject(id);
}

export async function stopProjectExecution(id: string, reason = 'human stop') {
  const project = loadProject(id);
  if (project.currentExecutionId) await executions.stop(project.currentExecutionId, reason);
  kick();
  return loadProject(id);
}

export async function stopExecution(id: string, reason: string) {
  const execution = db.select().from(t.executions).where(eq(t.executions.id, id)).get();
  if (!execution) throw new AppError(404, 'execution not found', 'not_found');
  if (['starting', 'running'].includes(execution.status)) {
    await executions.stop(execution.id, reason);
  }
  return db.select().from(t.executions).where(eq(t.executions.id, execution.id)).get();
}
