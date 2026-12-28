import type { TaskRow } from './store.js';
import type { ProjectRow } from './store.js';
import type { TaskStatus, Dispatch } from './store.js';
import type { AdapterChild } from './adapter.js';
import type { RunnerContext } from './runner-types.js';
import { extractPlanPath, fileDerivation, fileProgress, derivedPercent, reportedProgress } from './plan.js';
import { isContextOverflowError, isTransientProviderError, shouldAutoRetryTransientProviderError } from './models.js';
import { finalizeRun } from './finalize-run.js';
import { setTaskStatus } from './task-state.js';

/** Finalize a completed/yielded/stopped run: status, retries, session adoption, continuation. */
export async function concludeRun(
  ctx: RunnerContext,
  task: TaskRow & { repo_path: string },
  project: ProjectRow,
  runId: string,
  startedAt: number,
  outcome: {
    result: Awaited<AdapterChild['promise']> | null;
    usedModel: string | null;
    sessionId: string | null;
    yielded: boolean;
    lastError: string | null;
    attempted: string[];
  },
): Promise<void> {
  const { result, usedModel, sessionId, yielded, lastError, attempted } = outcome;
  const { db, config, events, outputBuffer, modelRegistry, contextWindowResolver, continuationScheduler, enqueue,
    logEvent, stoppingRunId, appendOutput, autoResumeAfterTimeout, maybeContinue } = ctx;
  const stopped = stoppingRunId === runId;
  const endedAt = Date.now();
  if (!stopped && !yielded) {
    const failed = !result || result.timedOut || result.exitCode !== 0;
    const error = failed ? lastError ?? result?.error ?? 'run failed' : null;
    const overflowRetry = failed && error !== null && isContextOverflowError(error)
      && task.dispatch !== 'fresh';
    const contextInfo = usedModel ? await contextWindowResolver.contextWindowFor(usedModel) : null;
    const planPath = task.plan_path ?? (task.kind === 'plan' ? task.path : extractPlanPath(task.prompt));
    const planProgress = planPath
      ? reportedProgress(outputBuffer.get(runId))
        ?? fileProgress(task.repo_path, planPath)
        ?? derivedPercent(fileDerivation(task.repo_path, planPath))
      : null;
    appendOutput(runId, failed ? `\n[run.failed] ${error ?? 'run failed'}\n` : '\n[run.done]\n');
    outputBuffer.flush(runId, db, config);
    const contextTokens = result?.contextTokens ?? null;
    const contextWindow = contextInfo?.window ?? null;
    finalizeRun(db, runId, {
      status: failed ? 'failed' : 'done',
      sessionId: result?.sessionId ?? sessionId,
      error,
      contextTokens,
      contextWindow,
      endedAt,
    });
    const timeoutFailures = (db.prepare("SELECT COUNT(*) AS n FROM runs WHERE task_id = ? AND error LIKE 'timeout after %'")
      .get(task.id) as { n: number }).n;
    const timeoutRetry = failed && autoResumeAfterTimeout(result, task, timeoutFailures);
    let providerRetry = false;
    if (failed && !overflowRetry && !timeoutRetry) {
      const rows = db.prepare("SELECT error FROM runs WHERE task_id = ? AND status = 'failed'")
        .all(task.id) as Array<{ error: string | null }>;
      const transientFailures = rows.filter((row) => isTransientProviderError(row.error)).length;
      providerRetry = shouldAutoRetryTransientProviderError(error, transientFailures);
    }
    let taskStatus: TaskStatus;
    let taskDispatch: Dispatch | undefined;
    if (overflowRetry) {
      taskStatus = 'queued';
      taskDispatch = 'fresh';
    } else if (timeoutRetry) {
      taskStatus = 'queued';
      taskDispatch = 'continue';
    } else if (providerRetry) {
      taskStatus = 'queued';
    } else {
      taskStatus = failed ? 'failed' : 'done';
    }
    const taskUpdated = { changes: setTaskStatus(db, task.id, taskStatus, { from: 'running', error, dispatch: taskDispatch, updatedAt: endedAt }) };
    const outputCount = outputBuffer.getStats(runId) ?? { messages: 0, bytes: 0 };
    logEvent(failed ? 'run.failed' : 'run.done', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      level: failed ? 'error' : 'info',
      payload: {
        error,
        sessionId: result?.sessionId ?? null,
        model: usedModel,
        contextTokens: result?.contextTokens ?? null,
        durationMs: endedAt - startedAt,
        outputMessages: outputCount.messages,
        outputBytes: outputCount.bytes,
        ...(contextInfo ? { contextWindowSource: contextInfo.source } : {}),
        ...(planProgress !== null ? { planProgress } : {}),
        ...(timeoutRetry ? { autoResume: true } : {}),
        ...(providerRetry ? { providerAutoRetry: true } : {}),
      },
    });
    if (!failed && result?.sessionId && result.sessionId !== project.session_id) {
      db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
    }
    if (providerRetry && taskUpdated.changes > 0) {
      for (const attemptedModel of attempted) modelRegistry.noteSuccess(attemptedModel);
    }
    if ((overflowRetry || timeoutRetry || providerRetry) && taskUpdated.changes > 0) {
      continuationScheduler.scheduleRetry(task.id, task.repo_path);
    }
    if (!failed && result && config.autoContinue) {
      const continuation = await maybeContinue(
        { db, config },
        task,
        task.repo_path,
        runId,
        result,
        usedModel ?? config.model,
        outputBuffer.get,
        contextWindowResolver.contextWindowFor,
        logEvent,
      );
      if (continuation) {
        continuationScheduler.scheduleContinuation(task, continuation);
      }
    }
  } else if (yielded) {
    appendOutput(runId, '\n[run.yielded] will resume later\n');
    outputBuffer.flush(runId, db, config);
    const contextTokens = result?.contextTokens ?? null;
    const contextInfo = usedModel ? await contextWindowResolver.contextWindowFor(usedModel) : null;
    const contextWindow = contextInfo?.window ?? null;
    const yieldedSessionId = result?.sessionId ?? sessionId;
    finalizeRun(db, runId, {
      status: 'yielded',
      sessionId: yieldedSessionId,
      error: null,
      contextTokens,
      contextWindow,
      endedAt,
    });
    if (yieldedSessionId && yieldedSessionId !== project.session_id) {
      db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(yieldedSessionId, project.id);
    }
    setTaskStatus(db, task.id, 'queued', { from: 'running', error: null, dispatch: 'continue', updatedAt: endedAt });
    logEvent('run.yielded', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      payload: { elapsedMs: endedAt - startedAt, resumed: true, maxRunTimeMs: config.maxRunTimeMs },
    });
    enqueue({ ...task, status: 'queued', dispatch: 'continue' } as TaskRow & { repo_path: string });
    events.emitSnapshot();
  } else if (result?.sessionId) {
    db.prepare('UPDATE runs SET session_id = ? WHERE id = ?').run(result.sessionId, runId);
    if (result.sessionId !== project.session_id) {
      db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
    }
  }
}


