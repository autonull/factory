import { ACTIVE_EXEC_STATUSES, ACTIVE_TURN_STATUSES, PROJECT_STATES, type Project, type ProjectState } from '@factory/shared';
import { loadTurn, patchProject, patchTurn, requireExecution, requireProject } from '../db/queries';
import { AppError } from '../errors';
import { executions } from '../executions/service';
import { eventLog } from '../events/log';
import { kick } from '../runtime';
import { transition } from '../orchestration/transitions';
import { abortVerificationForProject } from '../verification/service';

function resetCurrentTaskToPending(project: Project) {
  if (!project.currentTurnId) return;
  const task = loadTurn(project.currentTurnId);
  if (task && ACTIVE_TURN_STATUSES.includes(task.status)) {
    patchTurn(task.id, { status: 'pending', currentExecutionId: null });
  }
}

type TransitionOutcome = 'moved' | 'settled' | 'exhausted';

/** Reload-and-retry CAS transition (`.7` P1-10: pause/resume loop
 * dedupe). Up to 3 attempts; `settledStates` already satisfy the
 * caller (another actor got there first — not a conflict);
 * `exhausted` means every reload lost the race. */
function transitionWithRetry(
  id: string,
  settledStates: ProjectState[],
  target: ProjectState,
): TransitionOutcome {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const fresh = requireProject(id);
    if (settledStates.includes(fresh.state)) return 'settled';
    if (transition(id, fresh.state, target)) return 'moved';
  }
  return 'exhausted';
}

export async function pauseProject(id: string, reason = 'human pause') {
  let project = requireProject(id);
  if (['paused', 'finished'].includes(project.state)) return project;
  abortVerificationForProject(id);
  // Transition first: once paused, the reconciler stops touching this lane,
  // so the stopped execution cannot be auto-restarted by a racing tick.
  // Reload-and-retry on a lost CAS race instead of silently no-oping:
  // the operator asked for a pause and must get one (or a clear error).
  const outcome = transitionWithRetry(id, ['paused', 'finished'], 'paused');
  if (outcome === 'settled') return requireProject(id);
  if (outcome === 'exhausted') {
    throw new AppError(409, 'project keeps changing state — try pausing again', 'pause_conflict');
  }
  project = requireProject(id);
  resetCurrentTaskToPending(project);
  patchProject(id, { currentExecutionId: null });
  if (project.currentExecutionId) await executions.stop(project.currentExecutionId, reason);
  return requireProject(id);
}

/**
 * Master per-lane switch. Disabling parks the lane: the reconciler skips
 * disabled lanes entirely and the dispatch gate honours the flag, so no
 * new run can start. A lane disabled mid-run is paused first (current
 * execution stopped, task back to pending) — master off means off.
 * Re-enabling only lifts the gate; a paused lane still needs Resume.
 */
export async function setProjectEnabled(id: string, enabled: boolean) {
  const project = requireProject(id);
  if (project.enabled === enabled) return project;
  patchProject(id, { enabled });
  eventLog.append({
    projectId: id,
    type: enabled ? 'project.enabled' : 'project.disabled',
    level: enabled ? 'info' : 'warn',
    payload: {},
  });
  if (!enabled && !['paused', 'finished', 'blocked', 'error'].includes(project.state)) {
    await pauseProject(id, 'lane disabled (master switch)');
  }
  return requireProject(id);
}
function resumeFromInactive(id: string, verb: string) {
  const project = requireProject(id);
  if (project.state === 'blocked') {
    throw new AppError(
      409,
      `project is blocked — resolve its open intervention first, then ${verb}`,
      'project_blocked',
    );
  }
  const resumable: ProjectState[] = ['paused', 'finished', 'error'];
  if (resumable.includes(project.state)) {
    // Any state outside the resume set means another actor already
    // moved the lane — settled, not a conflict.
    const outcome = transitionWithRetry(
      id,
      PROJECT_STATES.filter((state) => !resumable.includes(state)),
      'idle',
    );
    if (outcome === 'exhausted') {
      throw new AppError(409, 'project keeps changing state — try resuming again', 'resume_conflict');
    }
  }
  kick();
  return requireProject(id);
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
  const execution = requireExecution(id);
  if (ACTIVE_EXEC_STATUSES.includes(execution.status)) {
    await executions.stop(execution.id, reason);
  }
  return requireExecution(execution.id);
}
