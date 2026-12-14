import type {
  Project,
} from '@factory/shared';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { loadExecution, loadTask, patchTaskMeta } from '../../db/queries';
import { executions } from '../../executions/service';
import { selector } from '../../models/selector';
import { beginReview } from '../../review/service';
import { detectCompletion } from '../completion';
import { transition } from '../transitions';
import * as t from '../../db/schema';
import { blockTask, clearCurrent, setTaskStatus } from './shared';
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
    db.update(t.tasks).set({ failureCount: 0, currentExecutionId: null }).where(eq(t.tasks.id, task.id)).run();
    db.update(t.projects)
      .set({ currentExecutionId: null, updatedAt: new Date() })
      .where(eq(t.projects.id, project.id))
      .run();
    patchTaskMeta(task.id, { lastProgress: 'maintenance execution completed' });
    return startVerification(project, task);
  }

  const result = detectCompletion(project.repoPath, task);
  patchTaskMeta(task.id, { lastProgress: result.summary });

  if (!result.complete) {
    const continuationCount = task.continuationCount + 1;
    setTaskStatus(task.id, 'pending');
    db.update(t.tasks).set({
      currentExecutionId: null,
      continuationCount,
      updatedAt: new Date(),
    }).where(eq(t.tasks.id, task.id)).run();
    db.update(t.projects)
      .set({ currentExecutionId: null, updatedAt: new Date() })
      .where(eq(t.projects.id, project.id))
      .run();

    if (continuationCount >= project.config.maxContinuations) {
      await blockTask(project, task.id, 'continuation_limit');
      return transition(project.id, 'checking', 'blocked');
    }
    return transition(project.id, 'checking', 'preparing');
  }

  db.update(t.tasks).set({ failureCount: 0 }).where(eq(t.tasks.id, task.id)).run();

  if (project.config.reviewPolicy === 'always'
      && task.meta.review?.outcome !== 'approved') {
    if (task.meta.review?.outcome === 'changes_requested'
        && task.reviewCount >= project.config.maxReviews) {
      await blockTask(project, task.id, 'review_limit');
      return transition(project.id, 'checking', 'blocked');
    }

    const review = await beginReview(project, task);
    if (!review) {
      await blockTask(project, task.id, 'no_available_model');
      return transition(project.id, 'checking', 'blocked');
    }
    setTaskStatus(task.id, 'reviewing');
    db.update(t.projects)
      .set({ currentExecutionId: review.id, updatedAt: new Date() })
      .where(eq(t.projects.id, project.id))
      .run();
    if (transition(project.id, 'checking', 'reviewing')) {
      void executions.start(review.id);
    } else {
      await executions.stop(review.id, 'review state changed');
    }
    return;
  }

  return startVerification(project, task);
}
