import type {
  Project,
} from '@factory/shared';
import { loadExecution, loadTurn, patchTurn, patchTurnMeta } from '../../db/queries';
import { executions } from '../../executions/service';
import { deriveTaskWork, generatorAdvance, reviewLimitGuard } from '../../gates/service';
import { selector } from '../../models/selector';
import { beginReview } from '../../review/service';
import { detectCompletion } from '../completion';
import { transition } from '../transitions';
import { blockTask, clearCurrent, clearCurrentExecution, setCurrentExecution, setTurnStatus } from './shared';
import { startVerification } from './verify';

export async function onChecking(project: Project) {
  const execution = loadExecution(project.currentExecutionId);
  const task = loadTurn(execution?.turnId ?? project.currentTurnId);
  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'checking', 'advancing');
  }

  selector.releaseForExecution(execution?.id);

  if (task.kind === 'maintenance') {
    patchTurn(task.id, { failureCount: 0, currentExecutionId: null });
    clearCurrentExecution(project);
    patchTurnMeta(task.id, { lastProgress: 'maintenance execution completed' });
    return startVerification(project, task);
  }

  const result = detectCompletion(project.repoPath, task);
  const derivation = deriveTaskWork(project, task);
  patchTurnMeta(task.id, {
    lastProgress: result.summary,
    ...(derivation.percent !== undefined ? { progress: derivation.percent } : { progress: undefined }),
    ...(derivation.feedback !== undefined ? { feedback: derivation.feedback } : { feedback: undefined }),
  });

  if (!result.complete) {
    // Continue-plan generator (`.8` S3): advance guardrail counters
    // over derived work; the gate blocks when a limit is reached.
    // `continuationCount` column mirrors turnsThisRun for display.
    const { state, decision } = generatorAdvance(project, task, derivation);
    patchTurnMeta(task.id, { generator: state });
    setTurnStatus(task.id, 'pending', {
      currentExecutionId: null,
      continuationCount: state.turnsThisRun,
    });
    clearCurrentExecution(project);

    if (decision.action === 'block') {
      return blockTask(project, task.id, decision.reason!, decision.details ?? {}, 'checking');
    }
    return transition(project.id, 'checking', 'preparing');
  }

  patchTurn(task.id, { failureCount: 0 });

  if (project.config.reviewPolicy === 'always'
      && task.meta.review?.outcome !== 'approved') {
    const reviewGuard = reviewLimitGuard(project, task);
    if (reviewGuard.action === 'block') {
      return blockTask(project, task.id, reviewGuard.reason!, reviewGuard.details ?? {}, 'checking');
    }

    const review = await beginReview(project, task);
    if (!review) {
      return blockTask(project, task.id, 'no_available_model', {}, 'checking');
    }
    setTurnStatus(task.id, 'reviewing');
    setCurrentExecution(project.id, review.id);
    if (transition(project.id, 'checking', 'reviewing')) {
      void executions.start(review.id);
    } else {
      await executions.stop(review.id, 'review state changed');
    }
    return;
  }

  return startVerification(project, task);
}
