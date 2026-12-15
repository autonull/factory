import type {
  Project,
} from '@factory/shared';
import { loadExecution, loadTask, patchTask, patchTaskMeta } from '../../db/queries';
import { executions } from '../../executions/service';
import { selector } from '../../models/selector';
import { beginReview } from '../../review/service';
import { detectCompletion } from '../completion';
import { transition } from '../transitions';
import { blockTask, clearCurrent, clearCurrentExecution, setCurrentExecution, setTaskStatus } from './shared';
import { startVerification } from './verify';

export async function onChecking(project: Project) {
  const execution = loadExecution(project.currentExecutionId);
  const task = loadTask(execution?.taskId ?? project.currentTaskId);
  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'checking', 'advancing');
  }

  selector.releaseForExecution(execution?.id);

  if (task.kind === 'maintenance') {
    patchTask(task.id, { failureCount: 0, currentExecutionId: null });
    clearCurrentExecution(project);
    patchTaskMeta(task.id, { lastProgress: 'maintenance execution completed' });
    return startVerification(project, task);
  }

  const result = detectCompletion(project.repoPath, task);
  patchTaskMeta(task.id, { lastProgress: result.summary });

  if (!result.complete) {
    const continuationCount = task.continuationCount + 1;
    setTaskStatus(task.id, 'pending', { currentExecutionId: null, continuationCount });
    clearCurrentExecution(project);

    if (continuationCount >= project.config.maxContinuations) {
      return blockTask(project, task.id, 'continuation_limit', {}, 'checking');
    }
    return transition(project.id, 'checking', 'preparing');
  }

  patchTask(task.id, { failureCount: 0 });

  if (project.config.reviewPolicy === 'always'
      && task.meta.review?.outcome !== 'approved') {
    if (task.meta.review?.outcome === 'changes_requested'
        && task.reviewCount >= project.config.maxReviews) {
      return blockTask(project, task.id, 'review_limit', {}, 'checking');
    }

    const review = await beginReview(project, task);
    if (!review) {
      return blockTask(project, task.id, 'no_available_model', {}, 'checking');
    }
    setTaskStatus(task.id, 'reviewing');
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
