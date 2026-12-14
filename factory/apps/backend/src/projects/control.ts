import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { executions } from '../executions/service';
import { eventLog } from '../events/log';
import { kick } from '../runtime';
import { transition } from '../orchestration/transitions';
import { abortVerificationForProject } from '../verification/service';

const ACTIVE_TASK_STATUSES = ['active', 'checking', 'reviewing', 'verifying'];

function loadProject(id: string) {
  const project = db.select().from(t.projects).where(eq(t.projects.id, id)).get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');
  return project;
}

function resetCurrentTaskToPending(project: ReturnType<typeof loadProject>) {
  if (!project.currentTaskId) return;
  const task = db.select().from(t.tasks).where(eq(t.tasks.id, project.currentTaskId)).get();
  if (task && ACTIVE_TASK_STATUSES.includes(task.status)) {
    db.update(t.tasks)
      .set({ status: 'pending', currentExecutionId: null, updatedAt: new Date() })
      .where(eq(t.tasks.id, task.id))
      .run();
  }
}

export async function pauseProject(id: string, reason = 'human pause') {
  let project = loadProject(id);
  if (['paused', 'finished'].includes(project.state)) return project;
  abortVerificationForProject(id);
  // Transition first: once paused, the reconciler stops touching this lane,
  // so the stopped execution cannot be auto-restarted by a racing tick.
  // Reload-and-retry on a lost CAS race instead of silently no-oping:
  // the operator asked for a pause and must get one (or a clear error).
  let paused = false;
  for (let attempt = 0; attempt < 3 && !paused; attempt += 1) {
    project = loadProject(id);
    if (['paused', 'finished'].includes(project.state)) return project;
    paused = transition(id, project.state, 'paused');
  }
  if (!paused) {
    throw new AppError(409, 'project keeps changing state — try pausing again', 'pause_conflict');
  }
  resetCurrentTaskToPending(project);
  db.update(t.projects)
    .set({ currentExecutionId: null, updatedAt: new Date() })
    .where(eq(t.projects.id, id))
    .run();
  if (project.currentExecutionId) await executions.stop(project.currentExecutionId, reason);
  return loadProject(id);
}

/**
 * Master per-lane switch. Disabling parks the lane: the reconciler skips
 * disabled lanes entirely and the dispatch gate honours the flag, so no
 * new run can start. A lane disabled mid-run is paused first (current
 * execution stopped, task back to pending) — master off means off.
 * Re-enabling only lifts the gate; a paused lane still needs Resume.
 */
export async function setProjectEnabled(id: string, enabled: boolean) {
  const project = loadProject(id);
  if (project.enabled === enabled) return project;
  db.update(t.projects)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(t.projects.id, id))
    .run();
  eventLog.append({
    projectId: id,
    type: enabled ? 'project.enabled' : 'project.disabled',
    level: enabled ? 'info' : 'warn',
    payload: {},
  });
  if (!enabled && !['paused', 'finished', 'blocked', 'error'].includes(project.state)) {
    await pauseProject(id, 'lane disabled (master switch)');
  }
  return loadProject(id);
}
function resumeFromInactive(id: string, verb: string) {
  const project = loadProject(id);
  if (project.state === 'blocked') {
    throw new AppError(
      409,
      `project is blocked — resolve its open intervention first, then ${verb}`,
      'project_blocked',
    );
  }
  if (['paused', 'finished', 'error'].includes(project.state)) {
    let moved = false;
    for (let attempt = 0; attempt < 3 && !moved; attempt += 1) {
      const fresh = loadProject(id);
      if (!['paused', 'finished', 'error'].includes(fresh.state)) break;
      moved = transition(id, fresh.state, 'idle');
    }
    if (!moved && ['paused', 'finished', 'error'].includes(loadProject(id).state)) {
      throw new AppError(409, 'project keeps changing state — try resuming again', 'resume_conflict');
    }
  }
  kick();
  return loadProject(id);
}

export function resumeProject(id: string) {
  return resumeFromInactive(id, 'resume');
}

export function startProject(id: string) {
  return resumeFromInactive(id, 'start');
}

/**
 * Lane Stop: stop the current execution AND pause the lane, so the task is
 * not immediately re-dispatched. (Stopping a single execution without
 * pausing remains available through execution.stop.)
 */
export async function stopProjectExecution(id: string, reason = 'human stop') {
  return pauseProject(id, reason);
}

export async function stopExecution(id: string, reason: string) {
  const execution = db.select().from(t.executions).where(eq(t.executions.id, id)).get();
  if (!execution) throw new AppError(404, 'execution not found', 'not_found');
  if (['starting', 'running'].includes(execution.status)) {
    await executions.stop(execution.id, reason);
  }
  return db.select().from(t.executions).where(eq(t.executions.id, execution.id)).get();
}
