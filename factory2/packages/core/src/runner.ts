import type { Database } from 'better-sqlite3';
import type { FactoryConfig } from './config.js';
import {
  type EventFields,
  type TaskRow,
  type RunRow,
  type TaskStatus,
  type Dispatch,
  requireProject,
  requireTask,
  newId,
  insertTask,
  type ProjectRow,
} from './store.js';
import { type AdapterChild, runOpencode } from './adapter.js';
import { extractPlanPath, fileDerivation, fileProgress, derivedPercent, reportedProgress, getPromptForTask } from './plan.js';
import { isContextOverflowError, isTransientProviderError, shouldAutoRetryTransientProviderError } from './models.js';
import { pruneHistory } from './retention.js';
import { capOutput } from './bytes.js';
import { createLogger } from './logger.js';
import { emit } from './events.js';
import type { EventLogger } from './task-events.js';
import { createOutputBuffer } from './output-buffer.js';
import { createContextWindowResolver } from './context-window.js';
import { createModelRegistry } from './model-registry.js';
import { createContinuationScheduler, maybeContinue } from './continuation.js';
import { healOnStartup, autoResumeAfterTimeout, shouldReenqueue } from './recovery.js';
import { createScheduler, type QueuedTask, otherQueuedCount, shouldYieldTask } from './scheduler.js';
import { isRemovable, isRetryable, setTaskStatus } from './task-state.js';

const log = createLogger('runner');

/** Mark a run as terminal, writing the common run columns. Callers pass only
 * the columns that differ; omitted columns are left untouched. */
function finalizeRun(db: Database, runId: string, fields: {
  status: string;
  sessionId?: string | null;
  error?: string | null;
  output?: string | null;
  contextTokens?: number | null;
  contextWindow?: number | null;
  endedAt: number;
}): void {
  const sets: string[] = ['status = ?'];
  const params: Array<string | number | null> = [fields.status];
  if (fields.sessionId !== undefined) { sets.push('session_id = ?'); params.push(fields.sessionId); }
  if (fields.error !== undefined) { sets.push('error = ?'); params.push(fields.error); }
  if (fields.output !== undefined) { sets.push('output = ?'); params.push(fields.output); }
  if (fields.contextTokens !== undefined) { sets.push('context_tokens = ?'); params.push(fields.contextTokens); }
  if (fields.contextWindow !== undefined) { sets.push('context_window = ?'); params.push(fields.contextWindow); }
  sets.push('ended_at = ?'); params.push(fields.endedAt);
  params.push(runId);
  db.prepare(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
}

export interface RunnerDependencies {
  db: Database;
  config: FactoryConfig;
  events: EventLogger;
}

export function createRunner(deps: RunnerDependencies) {
  const outputBuffer = createOutputBuffer();
  const contextWindowResolver = createContextWindowResolver({ config: deps.config });
  const modelRegistry = createModelRegistry(deps);
  const continuationScheduler = createContinuationScheduler(deps);
  const events = deps.events;

  function appendOutput(runId: string, text: string): void {
    outputBuffer.append(runId, text, runningRunId, deps.config);
    outputBuffer.scheduleFlush(runId, () => outputBuffer.flush(runId, deps.db, deps.config));
    // Stream output chunks to connected dashboard clients (activates the on('output')
    // listener in backend/main.ts and the msg.type === 'output' handler in state.js).
    emit('output', { runId, text });
  }
  let runningChild: AdapterChild | null = null;
  let runningTaskId: string | null = null;
  let runningRunId: string | null = null;
  let stoppingRunId: string | null = null;
  let shuttingDown = false;
  let wakeWait: (() => void) | null = null;

  const scheduler = createScheduler({
    db: deps.db,
    run: (task) => runTask(task),
    isCurrentTask: (id) => id === runningTaskId,
    isShuttingDown: () => shuttingDown,
    logEvent: (type, fields = {}) => logEvent(type, fields),
    emitSnapshot: () => events.emitSnapshot(),
  });

  function logEvent(type: string, fields: EventFields = {}): void {
    events.record(type, fields);
  }

  async function waitForModel(task: TaskRow): Promise<boolean> {
    const announced = new Set<string>();
    for (;;) {
      if (shuttingDown) return false;
      const row = deps.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id) as
        { status: string } | undefined;
      if (!row || row.status !== 'queued') return false;
      const project = requireProject(deps.db, task.project_id);
      const choice = modelRegistry.nextModel(project.model, new Set());
      if (choice.model) return true;
      const reason = choice.waitingFor
        ? `waiting for model ${choice.waitingFor} (cooling)`
        : 'no model enabled';
      if (!announced.has(reason)) {
        announced.add(reason);
        logEvent('model.wait', {
          projectId: task.project_id,
          taskId: task.id,
          level: 'warn',
          payload: { reason, model: choice.waitingFor, waitMs: choice.waitMs || null, until: choice.until },
        });
      }
      await sleep(Math.min(Math.max(choice.waitMs, 250), 1_000));
    }
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      const done = () => {
        clearTimeout(timer);
        if (wakeWait === done) wakeWait = null;
        resolve();
      };
      timer = setTimeout(done, ms);
      wakeWait = done;
    });
  }

  async function prepareNextTask(): Promise<void> {
    if (shuttingDown) return;
    const nextTask = deps.db.prepare(`
      SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.status = 'queued'
      ORDER BY t.priority, t.created_at
      LIMIT 1
    `).get() as (TaskRow & { repo_path: string }) | undefined;
    if (!nextTask) return;
    log.info('[pipeline] preparing next task=%s', nextTask.id);
    await waitForModel(nextTask);
    log.info('[pipeline] next task=%s ready', nextTask.id);
  }

  async function runTaskOnce(task: TaskRow & { repo_path: string }, onRunId: (runId: string) => void) {
    log.info('[runTask] starting task=%s project=%s', task.id, task.project_id);
    const fresh = deps.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id) as { status: string } | undefined;
    if (!fresh || fresh.status !== 'queued') {
      log.info('[runTask] skipping task=%s status=%s', task.id, fresh?.status ?? 'missing');
      return;
    }
    const project = requireProject(deps.db, task.project_id);
    if (!(await waitForModel(task))) return;
    const runId = newId();
    onRunId(runId);
    const startedAt = Date.now();
    runningTaskId = task.id;
    runningRunId = runId;
    // Pipeline: prepare next queued task while this one runs
    void prepareNextTask();
    const prompt = await beginRun(task, project, runId, startedAt);
    const { result, usedModel, sessionId, yielded, lastError, attempted } = await runAttempts(task, project, runId, prompt);
    await concludeRun(task, project, runId, startedAt, { result, usedModel, sessionId, yielded, lastError, attempted });
  }

  /** Insert the run row, mark the task running, and emit the start event. */
  async function beginRun(task: TaskRow & { repo_path: string }, project: ProjectRow, runId: string, startedAt: number): Promise<string> {
    deps.db.prepare("INSERT INTO runs (id, task_id, project_id, status, started_at) VALUES (?, ?, ?, 'running', ?)")
      .run(runId, task.id, task.project_id, startedAt);
    setTaskStatus(deps.db, task.id, 'running', { from: 'queued', error: null, updatedAt: startedAt });
    logEvent('run.started', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      payload: { kind: task.kind, plan: task.path, dispatch: task.dispatch, sessionId: project.session_id },
    });
    events.emitSnapshot();
    return task.kind === 'prompt' ? (task.prompt ?? '') : getPromptForTask(task.path);
  }

  /** Run the model-selection + execution loop until the run completes, yields, or is stopped. */
  async function runAttempts(
    task: TaskRow & { repo_path: string },
    project: ProjectRow,
    runId: string,
    prompt: string,
  ): Promise<{ result: Awaited<AdapterChild['promise']> | null; usedModel: string | null; sessionId: string | null; yielded: boolean; lastError: string | null; attempted: string[] }> {
    const attempted = new Set<string>();
    const announcedWaits = new Set<string>();
    let sessionId = project.session_id;
    let usedModel: string | null = null;
    let result: Awaited<AdapterChild['promise']> | null = null;
    let lastError: string | null = null;
    const runStartedAt = Date.now();
    let yielded = false;

    async function checkYield(): Promise<boolean> {
      if (yielded) return false;
      const elapsed = Date.now() - runStartedAt;
      const otherQueued = otherQueuedCount(deps.db, task.id, {
        projectId: task.project_id,
        planPath: task.plan_path,
      });
      if (shouldYieldTask(elapsed, deps.config.maxRunTimeMs, otherQueued)) {
        log.info('[yield] task=%s yielding after %dms, %d other queued', task.id, elapsed, otherQueued);
        appendOutput(runId, `\n[yield] yielding after ${Math.round(elapsed / 1000)}s to allow other tasks to run\n`);
        const target = runningChild;
        target?.kill('SIGTERM');
        setTimeout(() => { target?.kill('SIGKILL'); }, 2_000).unref();
        yielded = true;
        return true;
      }
      return false;
    }

    for (;;) {
      if (await checkYield()) return { result, usedModel, sessionId, yielded: true, lastError, attempted: [...attempted] };
      if (stoppingRunId === runId || shuttingDown) return { result, usedModel, sessionId, yielded: false, lastError, attempted: [...attempted] };
      const freshProject = requireProject(deps.db, task.project_id);
      const choice = modelRegistry.nextModel(freshProject.model, attempted);
      if (!choice.model) {
        if (choice.waitingFor) {
          const reason = `waiting for model ${choice.waitingFor} (cooling)`;
          if (!announcedWaits.has(reason)) {
            announcedWaits.add(reason);
            const seconds = Math.max(1, Math.ceil(choice.waitMs / 1000));
            appendOutput(runId, `\n[models] all enabled models are cooling — waiting ${seconds}s for ${choice.waitingFor}\n`);
            logEvent('model.wait', {
              projectId: task.project_id,
              taskId: task.id,
              runId,
              level: 'warn',
              payload: { model: choice.waitingFor, waitMs: choice.waitMs, until: choice.until },
            });
          }
          await sleep(Math.min(Math.max(choice.waitMs, 250), 1_000));
          continue;
        }
        lastError ??= 'no available model — enable a model in Models';
        return { result, usedModel, sessionId, yielded: false, lastError, attempted: [...attempted] };
      }
      const model = choice.model;
      attempted.add(model);
      usedModel = model;
      deps.db.prepare('UPDATE runs SET model = ? WHERE id = ?').run(model, runId);
      events.emitSnapshot();
      const effectiveSession = task.dispatch !== 'fresh' && sessionId ? sessionId : '(new)';
      appendOutput(runId, `\n[run.started] model=${model} dispatch=${task.dispatch} session=${effectiveSession}\n`);
      const child = runOpencode(deps.config, model, task.repo_path, prompt, sessionId, task.dispatch, {
        onOutput: (text) => appendOutput(runId, text),
        onSpawn: (pid) => {
          deps.db.prepare('UPDATE runs SET pid = ? WHERE id = ?').run(pid, runId);
          events.emitSnapshot();
        },
        onContext: async (tokens) => {
          deps.db.prepare('UPDATE runs SET context_tokens = ? WHERE id = ?').run(tokens, runId);
          const info = await contextWindowResolver.contextWindowFor(model);
          emit('context', { runId, contextTokens: tokens, contextWindow: info.window, source: info.source });
        },
      });
      runningChild = child;
      const yieldPollMs = Math.max(10, Math.min(5_000, Math.floor(deps.config.maxRunTimeMs / 10)));
      const yieldTimer = setInterval(() => { void checkYield(); }, yieldPollMs);
      yieldTimer.unref?.();
      const attempt = await child.promise;
      clearInterval(yieldTimer);
      runningChild = null;
      result = attempt;
      if (stoppingRunId === runId) return { result, usedModel, sessionId, yielded: false, lastError, attempted: [...attempted] };
      if (yielded) return { result, usedModel, sessionId, yielded: true, lastError, attempted: [...attempted] };
      if (!attempt.timedOut && attempt.exitCode === 0) {
        modelRegistry.noteSuccess(model);
        lastError = null;
        return { result, usedModel, sessionId, yielded: false, lastError, attempted: [...attempted] };
      }
      lastError = attempt.error;
      modelRegistry.noteFailure(model);
      if (attempt.sessionId) sessionId = attempt.sessionId;
      events.emitSnapshot();
      const next = modelRegistry.nextModel(freshProject.model, attempted);
      const target = next.model ?? next.waitingFor;
      if (target) {
        logEvent('run.fallback', {
          projectId: task.project_id,
          taskId: task.id,
          runId,
          level: 'warn',
          payload: { from: model, to: target, waiting: !next.model, error: attempt.error, cooldownMs: deps.config.cooldownMs },
        });
      }
    }
  }

  /** Finalize a completed/yielded/stopped run: status, retries, session adoption, continuation. */
  async function concludeRun(
    task: TaskRow & { repo_path: string },
    project: ProjectRow,
    runId: string,
    startedAt: number,
    outcome: { result: Awaited<AdapterChild['promise']> | null; usedModel: string | null; sessionId: string | null; yielded: boolean; lastError: string | null; attempted: string[] },
  ): Promise<void> {
    const { result, usedModel, sessionId, yielded, lastError, attempted } = outcome;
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
      outputBuffer.flush(runId, deps.db, deps.config);
      const contextTokens = result?.contextTokens ?? null;
      const contextWindow = contextInfo?.window ?? null;
      finalizeRun(deps.db, runId, {
        status: failed ? 'failed' : 'done',
        sessionId: result?.sessionId ?? sessionId,
        error,
        contextTokens,
        contextWindow,
        endedAt,
      });
      const timeoutFailures = (deps.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE task_id = ? AND error LIKE 'timeout after %'")
        .get(task.id) as { n: number }).n;
      const timeoutRetry = failed && autoResumeAfterTimeout(result, task, timeoutFailures);
      // Transient provider failures (e.g. NVIDIA "Function '<id>': Not found
      // for account") must not strand a plan loop: requeue the same task
      // (same dispatch) up to 2 auto-retries instead of failing it terminally.
      let providerRetry = false;
      if (failed && !overflowRetry && !timeoutRetry) {
        const rows = deps.db.prepare("SELECT error FROM runs WHERE task_id = ? AND status = 'failed'")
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
      const taskUpdated = { changes: setTaskStatus(deps.db, task.id, taskStatus, { from: 'running', error, dispatch: taskDispatch, updatedAt: endedAt }) };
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
      // Only adopt a session from a successful run. Adopting a failed fresh
      // attempt's brand-new session would discard the lane's last good
      // session (the organ TODO2 iteration-8 failure did exactly this).
      if (!failed && result?.sessionId && result.sessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
      }
      if (providerRetry && taskUpdated.changes > 0) {
        // The failure was transient/provider-side, not model capacity:
        // don't make the auto-retry wait out the full cooldown.
        for (const attemptedModel of attempted) modelRegistry.noteSuccess(attemptedModel);
      }
      if ((overflowRetry || timeoutRetry || providerRetry) && taskUpdated.changes > 0) {
        continuationScheduler.scheduleRetry(task.id, task.repo_path);
      }
      if (!failed && result && deps.config.autoContinue) {
        const continuation = await maybeContinue(
          deps,
          task,
          task.repo_path,
          runId,
          result,
          usedModel ?? deps.config.model,
          outputBuffer.get,
          contextWindowResolver.contextWindowFor,
          logEvent,
        );
        if (continuation) {
          continuationScheduler.scheduleContinuation(task, continuation);
        }
      }
    } else if (yielded) {
      // Task yielded - re-queue with continue dispatch.
      // Adopt the session so the continuation picks up where we yielded.
      appendOutput(runId, '\n[run.yielded] will resume later\n');
      outputBuffer.flush(runId, deps.db, deps.config);
      const contextTokens = result?.contextTokens ?? null;
      const contextInfo = usedModel ? await contextWindowResolver.contextWindowFor(usedModel) : null;
      const contextWindow = contextInfo?.window ?? null;
      const yieldedSessionId = result?.sessionId ?? sessionId;
      finalizeRun(deps.db, runId, {
        status: 'yielded',
        sessionId: yieldedSessionId,
        error: null,
        contextTokens,
        contextWindow,
        endedAt,
      });
      if (yieldedSessionId && yieldedSessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(yieldedSessionId, project.id);
      }
      setTaskStatus(deps.db, task.id, 'queued', { from: 'running', error: null, dispatch: 'continue', updatedAt: endedAt });
      logEvent('run.yielded', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        payload: { elapsedMs: endedAt - startedAt, resumed: true, maxRunTimeMs: deps.config.maxRunTimeMs },
      });
      enqueue({ ...task, status: 'queued', dispatch: 'continue' } as TaskRow & { repo_path: string });
      events.emitSnapshot();
    } else if (result?.sessionId) {
      deps.db.prepare('UPDATE runs SET session_id = ? WHERE id = ?').run(result.sessionId, runId);
      if (result.sessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
      }
    }
  }

  async function runTask(task: TaskRow & { repo_path: string }) {
    let activeRunId: string | null = null;
    try {
      await runTaskOnce(task, (runId) => { activeRunId = runId; });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.error('[runTask] task=%s failed before completion: %s', task.id, message);
      const endedAt = Date.now();
      const runRow = activeRunId
        ? { id: activeRunId }
        : deps.db.prepare("SELECT id FROM runs WHERE task_id = ? AND status = 'running' ORDER BY started_at DESC LIMIT 1")
          .get(task.id) as { id: string } | undefined;
      if (runRow) {
        appendOutput(runRow.id, `\n[run.failed] ${message}\n`);
        outputBuffer.flush(runRow.id, deps.db, deps.config);
        finalizeRun(deps.db, runRow.id, {
          status: 'failed',
          error: message,
          output: capOutput(outputBuffer.get(runRow.id), deps.config.maxOutput),
          endedAt,
        });
      }
      if (deps.db.prepare('SELECT id FROM tasks WHERE id = ?').get(task.id)) {
        setTaskStatus(deps.db, task.id, 'failed', { force: true, error: message, updatedAt: endedAt });
      }
      events.emitSnapshot();
    } finally {
      runningChild = null;
      runningTaskId = null;
      runningRunId = null;
      stoppingRunId = null;
      if (activeRunId) {
        outputBuffer.remove(activeRunId);
      }
      events.emitSnapshot();
    }
  }

  function enqueue(task: QueuedTask): void {
    scheduler.enqueue(task);
  }

  function refreshQueue(): void {
    scheduler.refresh();
  }

  continuationScheduler.setEnqueue(enqueue);

  function runRetention(now = Date.now()): { runsDeleted: number; eventsDeleted: number; kept: number } {
    const result = pruneHistory(
      deps.db,
      { runRetentionDays: deps.config.runRetentionDays },
      now,
    );
    logEvent('system.retention', { payload: result });
    return result;
  }

  async function shutdown(): Promise<void> {
    shuttingDown = true;
    wakeWait?.();
    for (const timer of (continuationScheduler as any).continuationTimers ?? []) clearTimeout(timer);
    continuationScheduler.clear();
    scheduler.stopPending();
    if (runningRunId) stoppingRunId = runningRunId;
    if (runningChild) {
      log.info('[shutdown] killing pid=%d', runningChild.pid);
      runningChild.kill('SIGTERM');
      await runningChild.promise;
    }
    await scheduler.onIdle();
  }

  async function stopActive(): Promise<boolean> {
    if (!runningTaskId || !runningRunId) return false;
    const runId = runningRunId;
    const taskId = runningTaskId;
    const row = deps.db.prepare('SELECT project_id, started_at, model, context_tokens FROM runs WHERE id = ?').get(runId) as unknown as
      { project_id: string; started_at: number; model: string | null; context_tokens: number | null } | undefined;
    const task = deps.db.prepare('SELECT dispatch FROM tasks WHERE id = ?').get(taskId) as { dispatch: string } | undefined;
    const isFresh = task?.dispatch === 'fresh';
    const project = row ? requireProject(deps.db, row.project_id) : null;
    stoppingRunId = runId;
    runningChild?.kill('SIGTERM');
    wakeWait?.();
    const endedAt = Date.now();
    const durationMs = endedAt - (row?.started_at ?? endedAt);
    const contextTokens = row?.context_tokens ?? null;
    // Capture output BEFORE awaiting the promise (runTask's finally block clears the buffer after the promise resolves)
    const stoppedOutput = outputBuffer.get(runId) + '\n[run.stopped]\n';
    const contextWindow = row?.model ? (await contextWindowResolver.contextWindowFor(row.model)).window : null;
    // For user-stopped runs: adopt session only if dispatch=continue (not fresh).
    // A fresh stop's session has no useful history; keep the prior project session.
    const runResult = await runningChild?.promise.catch(() => null);
    const stoppedSessionId = runResult?.sessionId ?? null;
    finalizeRun(deps.db, runId, {
      status: 'stopped',
      sessionId: stoppedSessionId,
      output: stoppedOutput,
      contextTokens,
      contextWindow,
      endedAt,
    });
    if (!isFresh && project && stoppedSessionId && stoppedSessionId !== project.session_id) {
      deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(stoppedSessionId, project.id);
    }
    setTaskStatus(deps.db, taskId, 'stopped', { from: 'running', updatedAt: endedAt });
    logEvent('run.stopped', { projectId: row?.project_id ?? null, taskId, runId, payload: { durationMs, isFresh, sessionAdopted: !isFresh && !!stoppedSessionId } });
    events.emitSnapshot();
    return true;
  }

  async function stopActiveForProject(projectId: string): Promise<boolean> {
    if (!runningTaskId || !runningRunId) return false;
    const row = deps.db.prepare('SELECT project_id FROM runs WHERE id = ?').get(runningRunId) as
      { project_id: string } | undefined;
    if (!row || row.project_id !== projectId) return false;
    const child = runningChild;
    const stopped = await stopActive();
    if (stopped && child) await child.promise.catch(() => {});
    return stopped;
  }

  async function stopTask(taskId?: string): Promise<boolean> {
    if (!taskId || taskId === runningTaskId) return stopActive();
    const task = deps.db.prepare("SELECT * FROM tasks WHERE id = ? AND status = 'queued'").get(taskId) as TaskRow | undefined;
    if (!task) return false;
    setTaskStatus(deps.db, task.id, 'stopped', { from: 'queued' });
    logEvent('task.stopped', {
      projectId: task.project_id,
      taskId: task.id,
      payload: { kind: task.kind, path: task.path, prompt: task.prompt },
    });
    events.emitSnapshot();
    return true;
  }

  function pauseQueue(): boolean {
    return scheduler.pause();
  }

  function resumeQueue(): boolean {
    return scheduler.resume();
  }

  function queueState(): { paused: boolean; queued: number; waiting: number } {
    return scheduler.state();
  }

  function cancelQueued(projectId?: string): string[] {
    return scheduler.cancelQueued(projectId);
  }

  function getOutput(runId: string): string {
    return outputBuffer.get(runId);
  }

  function addTask(projectId: string, fields: {
    kind: 'plan' | 'prompt';
    path?: string | null;
    prompt?: string | null;
    planPath?: string | null;
    dispatch: 'continue' | 'fresh' | 'fork';
  }): TaskRow {
    requireProject(deps.db, projectId);
    const id = newId();
    const now = Date.now();
    const prompt = fields.prompt ?? null;
    const planPath = fields.planPath ?? (fields.kind === 'plan' ? fields.path ?? null : extractPlanPath(prompt));
    insertTask(deps.db, {
      id,
      project_id: projectId,
      kind: fields.kind,
      path: fields.path ?? null,
      prompt,
      dispatch: fields.dispatch,
      plan_path: planPath,
      source_prompt: fields.kind === 'prompt' ? prompt : null,
      iteration: 1,
      created_at: now,
      updated_at: now,
    });
    deps.events.record('task.queued', {
      projectId,
      taskId: id,
      payload: { kind: fields.kind, path: fields.path ?? null, prompt, planPath, dispatch: fields.dispatch },
    });
    deps.events.emitSnapshot();
    return requireTask(deps.db, id);
  }

  function retryTask(taskId: string): boolean {
    const task = requireTask(deps.db, taskId);
    if (!isRetryable(task.status)) throw new Error('only a failed or stopped task can be retried');
    setTaskStatus(deps.db, task.id, 'queued', { from: ['failed', 'stopped'], error: null });
    deps.events.record('task.retried', { projectId: task.project_id, taskId: task.id });
    deps.events.emitSnapshot();
    return true;
  }

  function setDispatch(taskId: string, dispatch: 'continue' | 'fresh' | 'fork'): void {
    const task = requireTask(deps.db, taskId);
    if (task.dispatch !== dispatch) {
      deps.events.record('task.dispatch', {
        projectId: task.project_id,
        taskId: task.id,
        payload: { from: task.dispatch, to: dispatch },
      });
    }
    deps.db.prepare('UPDATE tasks SET dispatch = ?, updated_at = ? WHERE id = ?')
      .run(dispatch, Date.now(), task.id);
    deps.events.emitSnapshot();
  }

  function removeTask(taskId: string): boolean {
    const task = requireTask(deps.db, taskId);
    if (!isRemovable(task.status)) throw new Error('cannot remove a running task');
    deps.db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
    deps.events.record('task.removed', {
      projectId: task.project_id,
      taskId: task.id,
      payload: { kind: task.kind, path: task.path, prompt: task.prompt },
    });
    deps.events.emitSnapshot();
    return true;
  }

  function getPromptPreview(taskId: string): string {
    const task = requireTask(deps.db, taskId);
    if (task.kind === 'prompt') return task.prompt ?? '';
    return getPromptForTask(task.path);
  }

  function listRunsForTask(taskId: string): RunRow[] {
    return deps.db.prepare(`SELECT id, task_id, project_id, status, session_id, pid, error, model,
        context_tokens, context_window, started_at, ended_at
      FROM runs WHERE task_id = ? ORDER BY started_at DESC LIMIT ?`)
      .all(taskId, deps.config.runListLimit) as unknown as RunRow[];
  }

  function getRunOutput(db: Database, runId: string, maxOutput: number): string {
    const row = db.prepare('SELECT output FROM runs WHERE id = ?').get(runId) as { output?: string } | undefined;
    return capOutput(row?.output ?? '', maxOutput);
  }

  function getRunWithOutput(runId: string): RunRow & { output: string } | null {
    const run = deps.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as unknown as RunRow | undefined;
    if (!run) return null;
    return { ...run, output: getRunOutput(deps.db, runId, deps.config.maxOutput) };
  }

  return {
    enqueue,
    refreshQueue,
    addTask,
    retryTask,
    setDispatch,
    removeTask,
    getPromptPreview,
    listRunsForTask,
    getRunWithOutput,
    healOnStartup: () => healOnStartup(deps, enqueue),
    runRetention,
    shutdown,
    stopActive,
    stopActiveForProject,
    stopTask,
    pauseQueue,
    resumeQueue,
    queueState,
    cancelQueued,
    getOutput,
  };
}

export { autoResumeAfterTimeout, shouldReenqueue };
