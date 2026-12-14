import type {
  Execution, Project,
} from '@factory/shared';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { loadExecution, loadTask, patchTaskMeta } from '../../db/queries';
import { executions } from '../../executions/service';
import { selector } from '../../models/selector';
import { transition } from '../transitions';
import * as t from '../../db/schema';
import { blockTask, clearCurrent, setTaskStatus } from './shared';

export async function onExecuting(project: Project) {
  if (!project.currentExecutionId) return transition(project.id, 'executing', 'preparing');
  const execution = loadExecution(project.currentExecutionId);
  if (!execution) {
    clearCurrent(project);
    return transition(project.id, 'executing', 'preparing');
  }
  if (execution.status === 'completed') return transition(project.id, 'executing', 'checking');

  if (execution.status === 'stopped') {
    selector.releaseForExecution(execution.id);
    if (execution.taskId) {
      setTaskStatus(execution.taskId, 'pending');
      db.update(t.tasks).set({ currentExecutionId: null }).where(eq(t.tasks.id, execution.taskId)).run();
    }
    db.update(t.projects).set({ currentExecutionId: null }).where(eq(t.projects.id, project.id)).run();
    return transition(project.id, 'executing', 'preparing');
  }

  if (execution.status === 'failed' || execution.status === 'crashed') {
    return executionFailure(project, execution);
  }

  if (Date.now() - (execution.startedAt?.getTime() ?? Date.now())
      > project.config.executionTimeoutMs + 60_000) {
    await executions.stop(execution.id, 'watchdog timeout');
    return executionFailure(project, { ...execution, status: 'crashed', error: 'watchdog timeout' });
  }
}

async function executionFailure(project: Project, execution: Execution) {
  selector.releaseForExecution(execution.id);
  const task = loadTask(execution.taskId ?? project.currentTaskId);
  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'executing', 'preparing');
  }

  const failureCount = task.failureCount + 1;
  setTaskStatus(task.id, 'pending');
  db.update(t.tasks).set({
    currentExecutionId: null,
    failureCount,
    updatedAt: new Date(),
  }).where(eq(t.tasks.id, task.id)).run();
  patchTaskMeta(task.id, {
    error: { message: execution.error ?? 'execution failed', at: new Date().toISOString() },
  });
  db.update(t.projects).set({
    currentExecutionId: null,
    lastError: execution.error ?? null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();

  if (failureCount >= project.config.maxExecutionFailures) {
    await blockTask(project, task.id, 'execution_failure_limit');
    return transition(project.id, 'executing', 'blocked');
  }
  transition(project.id, 'executing', 'preparing');
}
