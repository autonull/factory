import { TERMINAL_EXEC_STATUSES } from '@factory/shared';
import type {
  Project, Turn, VerificationRun,
} from '@factory/shared';
import { loadExecution, loadTurn, patchProject, requireVerificationRun } from '../../db/queries';
import { eventLog } from '../../events/log';
import { selector } from '../../models/selector';
import { markReviewOutcome, readVerdict } from '../../review/service';
import { beginVerification, missingRequiredSuites, requiredSatisfied } from '../../verification/service';
import { needsVerification } from '../../gates/service';
import { transition } from '../transitions';
import { blockTask, clearCurrent, clearCurrentExecution, createIntervention, setTurnStatus } from './shared';

export async function startVerification(project: Project, task: Turn) {
  if (!needsVerification(project, task)) {
    transition(project.id, project.state, 'committing');
    return;
  }

  const verification = beginVerification(project.id, 'gate');
  if (verification.run.status === 'running') {
    setTurnStatus(task.id, 'verifying');
    transition(project.id, project.state, 'verifying');
    return;
  }
  if (!requiredSatisfied(project, verification.run)) {
    return verificationFailure(project, task, verification.run);
  }
  transition(project.id, project.state, 'committing');
}

async function verificationFailure(
  project: Project,
  task: Turn,
  run: VerificationRun,
) {
  if (project.config.verificationPolicy === 'advisory') {
    eventLog.append({
      projectId: project.id,
      type: 'verification.warning',
      payload: { runId: run.id, status: run.status, advisory: true },
    });
    return transition(project.id, project.state, 'committing');
  }

  setTurnStatus(task.id, 'blocked');
  const reason = run.status === 'error' ? 'verification_unavailable' : 'verification_failed';
  const missingSuites = missingRequiredSuites(project, run);
  await createIntervention(project, {
    reason,
    turnId: task.id,
    runId: run.id,
    status: run.status,
    ...(missingSuites.length > 0 ? { missingSuites } : {}),
  });
  transition(project.id, project.state, 'blocked');
}

export async function onReviewing(project: Project) {
  const execution = loadExecution(project.currentExecutionId);
  const task = loadTurn(execution?.turnId ?? project.currentTurnId);
  if (!task || !execution) {
    clearCurrent(project);
    return transition(project.id, 'reviewing', 'preparing');
  }
  if (!TERMINAL_EXEC_STATUSES.includes(execution.status)) return;

  selector.releaseForExecution(execution.id);
  const cycle = task.reviewCount + 1;

  if (execution.status !== 'completed') {
    markReviewOutcome(task.id, 'error', cycle);
    return blockTask(project, task.id, 'review_failed', {}, 'reviewing');
  }

  const verdict = readVerdict(execution);
  if (verdict.outcome === 'missing') {
    markReviewOutcome(task.id, 'error', cycle);
    return blockTask(project, task.id, 'review_missing_status', {}, 'reviewing');
  }

  clearCurrentExecution(project);

  if (verdict.outcome === 'approved') {
    markReviewOutcome(task.id, 'approved', cycle, task.meta.review?.feedback);
    return startVerification(project, task);
  }

  markReviewOutcome(task.id, 'changes_requested', cycle, verdict.feedback);
  setTurnStatus(task.id, 'pending', { reviewCount: cycle, currentExecutionId: null });

  if (cycle >= project.config.maxReviews) {
    return blockTask(project, task.id, 'review_limit', {}, 'reviewing');
  }
  transition(project.id, 'reviewing', 'preparing');
}

export async function onVerifying(project: Project) {
  let run: VerificationRun | null = null;
  try {
    run = project.currentVerificationRunId ? requireVerificationRun(project.currentVerificationRunId) : null;
  } catch {
    run = null;
  }
  const task = loadTurn(project.currentTurnId);
  if (!run || run.status === 'running') return;

  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'verifying', 'preparing');
  }
  if (requiredSatisfied(project, run)) {
    patchProject(project.id, { currentVerificationRunId: null });
    return transition(project.id, 'verifying', 'committing');
  }
  return verificationFailure(project, task, run);
}
