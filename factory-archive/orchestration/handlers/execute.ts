import {
  TERMINAL_EXEC_STATUSES, type Execution, type Project,
} from '@factory/shared';
import { loadExecution, loadTurn, patchProject, patchTurnMeta } from '../../db/queries';
import { executions } from '../../executions/service';
import { isContextOverflowError } from '../../models/classify';
import { selector } from '../../models/selector';
import { gaugeFor, laneSessionOf } from '../../sessions/service';
import { transition } from '../transitions';
import { blockTask, clearCurrent, clearCurrentExecution, setTurnStatus } from './shared';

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
    if (execution.turnId) {
      setTurnStatus(execution.turnId, 'pending', { currentExecutionId: null });
    }
    clearCurrentExecution(project);
    return transition(project.id, 'executing', 'preparing');
  }

  if (execution.status === 'failed' || execution.status === 'crashed') {
    return executionFailure(project, execution);
  }

  if (Date.now() - (execution.startedAt?.getTime() ?? Date.now())
      > project.config.executionTimeoutMs + 60_000) {
    await executions.stop(execution.id, 'watchdog timeout');
    // stop() gives up after its grace race and deliberately blocks
    // task+lane (execution still non-terminal, agent may live on in
    // the worktree): executionFailure would overwrite that block
    // with 'pending' and let the lane re-dispatch into it.
    const settled = loadExecution(execution.id);
    if (settled && !TERMINAL_EXEC_STATUSES.includes(settled.status)) return;
    return executionFailure(project, { ...execution, status: 'crashed', error: 'watchdog timeout' });
  }
}

async function executionFailure(project: Project, execution: Execution) {
  selector.releaseForExecution(execution.id);
  const task = loadTurn(execution.turnId ?? project.currentTurnId);
  if (!task) {
    clearCurrent(project);
    return transition(project.id, 'executing', 'preparing');
  }

  // Overflow guard (§2.3): a Continue/Fork the provider refused for
  // context length must not retry-loop into the same full session —
  // block with the wrap-up/Fresh remedy named (synthetic handoff at
  // this point; the Session disclosure button runs it).
  const dispatch = execution.meta.dispatch;
  if (execution.error && (dispatch === 'continue' || dispatch === 'fork')
    && isContextOverflowError(execution.error)) {
    patchTurnMeta(task.id, {
      error: { message: execution.error, at: new Date().toISOString() },
    });
    const gauge = gaugeFor(laneSessionOf(project)?.contextTokens, laneSessionOf(project)?.contextLimit);
    clearCurrentExecution(project);
    return blockTask(project, task.id, 'context_full', {
      percent: gauge.percent, contextTokens: gauge.contextTokens, limit: gauge.limit,
      remedy: 'Wrap up & hand off (synthetic at this point), or queue a Fresh turn seeded from the plan file',
      overflowRefused: true,
    }, 'executing');
  }

  const failureCount = task.failureCount + 1;
  setTurnStatus(task.id, 'pending', { currentExecutionId: null, failureCount });
  patchTurnMeta(task.id, {
    error: { message: execution.error ?? 'execution failed', at: new Date().toISOString() },
  });
  patchProject(project.id, {
    currentExecutionId: null,
    lastError: execution.error ?? null,
  });

  if (failureCount >= project.config.maxExecutionFailures) {
    return blockTask(project, task.id, 'execution_failure_limit', {}, 'executing');
  }
  transition(project.id, 'executing', 'preparing');
}
