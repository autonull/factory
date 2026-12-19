// @ts-nocheck
import type { Database } from 'better-sqlite3';
import PQueue from 'p-queue';
import type { FactoryConfig } from './config.js';
import {
  type EventFields,
  type TaskRow,
  type RunRow,
  recordEvent,
  requireProject,
  requireTask,
  snapshot,
  newId,
} from './store.js';
import { type AdapterChild, runOpencode } from './adapter.js';
import { extractPlanPath, fileDerivation, fileProgress, derivedPercent, reportedProgress, PROGRESS_REPORT_RULE } from './plan.js';
import { isContextOverflowError } from './models.js';
import { buildContinuePrompt, summarizeDirty } from './prompt.js';
// @ts-nocheck
import { pruneHistory } from './retention.js';
import { capOutput } from './bytes.js';
import { branchOf, statusPorcelain } from './git.js';
import { createLogger } from './logger.js';
import { emit } from './events.js';
import { createOutputBuffer } from './output-buffer.js';
import { createContextWindowResolver } from './context-window.js';
import { createModelSelector } from './model-selector.js';
import { createContinuationScheduler, maybeContinue } from './continuation.js';
import { healOnStartup, autoResumeAfterTimeout, shouldReenqueue } from './recovery.js';

const log = createLogger('runner');

export interface RunnerDependencies {
  db: Database;
  config: FactoryConfig;
}

export function createRunner(deps: RunnerDependencies) {
  const outputBuffer = createOutputBuffer();
  const contextWindowResolver = createContextWindowResolver({ config: deps.config });
  const modelSelector = createModelSelector(deps);
  const continuationScheduler = createContinuationScheduler(deps);
  const legacyCooldowns = new Map<string, number>();
  const activeTaskIds = new Set<string>();
  const pendingEnqueues = new Map<string, TaskRow & { repo_path: string }>();
  const queue = new PQueue({ concurrency: 1, autoStart: true });

  function appendOutput(runId: string, text: string): void {
    outputBuffer.append(runId, text, runningRunId, deps.config);
    outputBuffer.scheduleFlush(runId, () => outputBuffer.flush(runId, deps.db, deps.config));
  }
  queue.addEventListener('error', (event) => {
    const detail = (event as { detail?: unknown }).detail;
    log.error('[queue] task error: %s', detail instanceof Error ? detail.message : String(detail));
  });
  let runningChild: AdapterChild | null = null;
  let runningTaskId: string | null = null;
  let runningRunId: string | null = null;
  let stoppingRunId: string | null = null;
  let shuttingDown = false;
  let wakeWait: (() => void) | null = null;
  let nextTaskPreparation: Promise<void> | null = null;

  function logEvent(type: string, fields: EventFields = {}): void {
    const entry = recordEvent(deps.db, type, fields, deps.config.eventRetention);
    emit('event', entry);
  }

  async function waitForModel(task: TaskRow): Promise<boolean> {
    const announced = new Set<string>();
    for (;;) {
      if (shuttingDown) return false;
      const row = deps.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id) as
        { status: string } | undefined;
      if (!row || row.status !== 'queued') return false;
      const project = requireProject(deps.db, task.project_id);
      const choice = modelSelector.nextModel(project.model, new Set(), legacyCooldowns);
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

  function getPromptForTask(task: TaskRow): string {
    if (task.kind === 'prompt') return task.prompt ?? '';
    return [
      `Complete the plan file ${task.path} in this repository.`,
      'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
      "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
      'Update the plan file as you go; mark it complete when nothing remains.',
      PROGRESS_REPORT_RULE,
    ].join(' ');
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
    nextTaskPreparation = prepareNextTask();
    deps.db.prepare("INSERT INTO runs (id, task_id, project_id, status, started_at) VALUES (?, ?, ?, 'running', ?)")
      .run(runId, task.id, task.project_id, startedAt);
    deps.db.prepare("UPDATE tasks SET status = 'running', error = NULL, updated_at = ? WHERE id = ?").run(startedAt, task.id);
    logEvent('run.started', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      payload: { kind: task.kind, plan: task.path, dispatch: task.dispatch, sessionId: project.session_id },
    });
    emit('snapshot', snapshot(deps.db, deps.config.model));

    const prompt = getPromptForTask(task);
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
      if (elapsed >= deps.config.maxRunTimeMs) {
        // Check if there are other queued tasks
        const otherQueued = deps.db.prepare(`
          SELECT COUNT(*) AS n FROM tasks WHERE status = 'queued' AND id != ?
        `).get(task.id) as { n: number };
        if (otherQueued.n > 0) {
          log.info('[yield] task=%s yielding after %dms, %d other queued', task.id, elapsed, otherQueued.n);
          appendOutput(runId, `\n[yield] yielding after ${Math.round(elapsed / 1000)}s to allow other tasks to run\n`);
          // Stop the current run
          const target = runningChild;
          target?.kill('SIGTERM');
          setTimeout(() => { target?.kill('SIGKILL'); }, 2_000).unref();
          yielded = true;
          return true;
        }
      }
      return false;
    }

    for (;;) {
      if (await checkYield()) break;
      if (stoppingRunId === runId || shuttingDown) break;
      const freshProject = requireProject(deps.db, task.project_id);
      const choice = modelSelector.nextModel(freshProject.model, attempted, legacyCooldowns);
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
        break;
      }
      const model = choice.model;
      attempted.add(model);
      usedModel = model;
      deps.db.prepare('UPDATE runs SET model = ? WHERE id = ?').run(model, runId);
      emit('snapshot', snapshot(deps.db, deps.config.model));
      const effectiveSession = task.dispatch !== 'fresh' && sessionId ? sessionId : '(new)';
      appendOutput(runId, `\n[run.started] model=${model} dispatch=${task.dispatch} session=${effectiveSession}\n`);
      const child = runOpencode(deps.config, model, task.repo_path, prompt, sessionId, task.dispatch, {
        onOutput: (text) => appendOutput(runId, text),
        onSpawn: (pid) => {
          deps.db.prepare('UPDATE runs SET pid = ? WHERE id = ?').run(pid, runId);
          emit('snapshot', snapshot(deps.db, deps.config.model));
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
      if (stoppingRunId === runId) break;
      if (yielded) break;
      if (!attempt.timedOut && attempt.exitCode === 0) {
        modelSelector.noteSuccess(model, legacyCooldowns);
        lastError = null;
        break;
      }
      lastError = attempt.error;
      modelSelector.noteFailure(model, legacyCooldowns);
      if (attempt.sessionId) sessionId = attempt.sessionId;
      emit('snapshot', snapshot(deps.db, deps.config.model));
      const next = modelSelector.nextModel(freshProject.model, attempted, legacyCooldowns);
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
      deps.db.prepare(`UPDATE runs SET status = ?, session_id = ?, error = ?, context_tokens = ?, context_window = ?, ended_at = ? WHERE id = ?`)
        .run(failed ? 'failed' : 'done', result?.sessionId ?? sessionId, error, contextTokens, contextWindow, endedAt, runId);
      const timeoutFailures = (deps.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE task_id = ? AND error LIKE 'timeout after %'")
        .get(task.id) as { n: number }).n;
      const timeoutRetry = failed && autoResumeAfterTimeout(result, task, timeoutFailures);
      const taskUpdated = overflowRetry
        ? deps.db.prepare("UPDATE tasks SET status = 'queued', error = NULL, dispatch = 'fresh', updated_at = ? WHERE id = ?")
          .run(endedAt, task.id)
        : timeoutRetry
          ? deps.db.prepare("UPDATE tasks SET status = 'queued', error = NULL, dispatch = 'continue', updated_at = ? WHERE id = ?")
            .run(endedAt, task.id)
          : deps.db.prepare('UPDATE tasks SET status = ?, error = ?, updated_at = ? WHERE id = ?')
            .run(failed ? 'failed' : 'done', error, endedAt, task.id);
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
        },
      });
      if (result?.sessionId && result.sessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
      }
      if ((overflowRetry || timeoutRetry) && taskUpdated.changes > 0) {
        continuationScheduler.scheduleRetry(task.id, task.repo_path);
      }
      if (!failed && result && deps.config.autoContinue) {
        const logEventForContinuation = logEvent;
        const continuation = await maybeContinue(
          deps,
          task,
          task.repo_path,
          runId,
          result,
          usedModel ?? deps.config.model,
          outputBuffer.get,
          contextWindowResolver.contextWindowFor,
          logEventForContinuation,
        );
        if (continuation) {
          continuationScheduler.scheduleContinuation(task, continuation);
        }
      }
    } else if (yielded) {
      // Task yielded - re-queue with continue dispatch
      appendOutput(runId, '\n[run.yielded] will resume later\n');
      outputBuffer.flush(runId, deps.db, deps.config);
      const contextTokens = result?.contextTokens ?? null;
      const contextInfo = usedModel ? await contextWindowResolver.contextWindowFor(usedModel) : null;
      const contextWindow = contextInfo?.window ?? null;
      deps.db.prepare(`UPDATE runs SET status = 'yielded', session_id = ?, error = NULL, context_tokens = ?, context_window = ?, ended_at = ? WHERE id = ?`)
        .run(result?.sessionId ?? sessionId, contextTokens, contextWindow, endedAt, runId);
      deps.db.prepare("UPDATE tasks SET status = 'queued', error = NULL, dispatch = 'continue', updated_at = ? WHERE id = ?")
        .run(endedAt, task.id);
      logEvent('run.yielded', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        payload: { elapsedMs: endedAt - runStartedAt, resumed: true },
      });
      enqueue({ ...task, status: 'queued', dispatch: 'continue' } as TaskRow & { repo_path: string });
      emit('snapshot', snapshot(deps.db, deps.config.model));
    } else if (result?.sessionId) {
      deps.db.prepare('UPDATE runs SET session_id = ? WHERE id = ?').run(result.sessionId, runId);
      if (result.sessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
      }
    }
    // Pipeline: clear preparation reference
    nextTaskPreparation = null;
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
        outputBuffer.cancelFlush(runRow.id);
        outputBuffer.flush(runRow.id, deps.db, deps.config);
        deps.db.prepare("UPDATE runs SET status = 'failed', error = ?, output = ?, ended_at = ? WHERE id = ?")
          .run(message, capOutput(outputBuffer.get(runRow.id), deps.config.maxOutput), endedAt, runRow.id);
      }
      if (deps.db.prepare('SELECT id FROM tasks WHERE id = ?').get(task.id)) {
        deps.db.prepare("UPDATE tasks SET status = 'failed', error = ?, updated_at = ? WHERE id = ?")
          .run(message, endedAt, task.id);
      }
      emit('snapshot', snapshot(deps.db, deps.config.model));
    } finally {
      runningChild = null;
      runningTaskId = null;
      runningRunId = null;
      stoppingRunId = null;
      if (activeRunId) {
        outputBuffer.remove(activeRunId);
      }
      emit('snapshot', snapshot(deps.db, deps.config.model));
    }
  }

  function enqueue(task: TaskRow & { repo_path: string }) {
    if (shuttingDown) return;
    if (activeTaskIds.has(task.id)) {
      pendingEnqueues.set(task.id, task);
      return;
    }
    activeTaskIds.add(task.id);
    queue.add(() => runTask(task))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        log.error('[queue] task=%s failed: %s', task.id, message);
      })
      .finally(() => {
        activeTaskIds.delete(task.id);
        if (!pendingEnqueues.delete(task.id) || shuttingDown) return;
        const row = deps.db.prepare(`
          SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
          WHERE t.id = ?
        `).get(task.id) as (TaskRow & { repo_path: string }) | undefined;
        if (row) enqueue(row);
      });
  }

  function refreshQueue(): void {
    for (const id of [...activeTaskIds]) {
      if (id !== runningTaskId) activeTaskIds.delete(id);
    }
    pendingEnqueues.clear();
    queue.clear();
    const rows = deps.db.prepare(`
      SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.status = 'queued' ORDER BY t.priority, t.created_at
    `).all() as Array<TaskRow & { repo_path: string }>;
    for (const row of rows) enqueue(row);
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
    pendingEnqueues.clear();
    queue.pause();
    queue.clear();
    if (runningRunId) stoppingRunId = runningRunId;
    if (runningChild) {
      log.info('[shutdown] killing pid=%d', runningChild.pid);
      runningChild.kill('SIGTERM');
      await runningChild.promise;
    }
    await queue.onIdle();
  }

  async function stopActive(): Promise<boolean> {
    if (!runningTaskId || !runningRunId) return false;
    const runId = runningRunId;
    const taskId = runningTaskId;
    const row = deps.db.prepare('SELECT project_id, started_at, model, context_tokens FROM runs WHERE id = ?').get(runId) as unknown as
      { project_id: string; started_at: number; model: string | null; context_tokens: number | null } | undefined;
    stoppingRunId = runId;
    runningChild?.kill('SIGTERM');
    wakeWait?.();
    const endedAt = Date.now();
    const durationMs = endedAt - (row?.started_at ?? endedAt);
    const contextTokens = row?.context_tokens ?? null;
    appendOutput(runId, '\n[run.stopped]\n');
    outputBuffer.cancelFlush(runId);
    outputBuffer.flush(runId, deps.db, deps.config);
    const contextWindow = row?.model ? (await contextWindowResolver.contextWindowFor(row.model)).window : null;
    deps.db.prepare("UPDATE runs SET status = 'stopped', output = ?, context_tokens = ?, context_window = ?, ended_at = ? WHERE id = ?")
      .run(outputBuffer.get(runId), contextTokens, contextWindow, endedAt, runId);
    deps.db.prepare("UPDATE tasks SET status = 'stopped', updated_at = ? WHERE id = ?").run(endedAt, taskId);
    logEvent('run.stopped', { projectId: row?.project_id ?? null, taskId, runId, payload: { durationMs } });
    emit('snapshot', snapshot(deps.db, deps.config.model));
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
    const now = Date.now();
    deps.db.prepare("UPDATE tasks SET status = 'stopped', updated_at = ? WHERE id = ? AND status = 'queued'").run(now, task.id);
    logEvent('task.stopped', {
      projectId: task.project_id,
      taskId: task.id,
      payload: { kind: task.kind, path: task.path, prompt: task.prompt },
    });
    emit('snapshot', snapshot(deps.db, deps.config.model));
    return true;
  }

  function pauseQueue(): boolean {
    if (queue.isPaused) return false;
    queue.pause();
    logEvent('queue.paused', { payload: { queued: queue.size } });
    emit('snapshot', snapshot(deps.db, deps.config.model));
    return true;
  }

  function resumeQueue(): boolean {
    if (!queue.isPaused) return false;
    queue.start();
    logEvent('queue.resumed', { payload: { queued: queue.size } });
    emit('snapshot', snapshot(deps.db, deps.config.model));
    return true;
  }

  function queueState(): { paused: boolean; queued: number; waiting: number } {
    return { paused: queue.isPaused, queued: queue.size, waiting: queue.pending };
  }

  function cancelQueued(projectId?: string): string[] {
    const rows = (projectId
      ? deps.db.prepare("SELECT id FROM tasks WHERE status = 'queued' AND project_id = ?").all(projectId)
      : deps.db.prepare("SELECT id FROM tasks WHERE status = 'queued'").all()) as { id: string }[];
    if (rows.length === 0) return [];
    const now = Date.now();
    const ids = rows.map((row) => row.id);
    const update = deps.db.prepare("UPDATE tasks SET status = 'stopped', updated_at = ? WHERE id = ? AND status = 'queued'");
    deps.db.transaction(() => {
      for (const id of ids) {
        update.run(now, id);
        pendingEnqueues.delete(id);
      }
    })();
    logEvent('queue.cancelled', { projectId: projectId ?? null, payload: { count: ids.length, ids } });
    refreshQueue();
    emit('snapshot', snapshot(deps.db, deps.config.model));
    return ids;
  }

  function getOutput(runId: string): string {
    return outputBuffer.get(runId);
  }

  return {
    enqueue,
    refreshQueue,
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

export function addTask(
  deps: RunnerDependencies,
  projectId: string,
  fields: {
    kind: 'plan' | 'prompt';
    path?: string | null;
    prompt?: string | null;
    planPath?: string | null;
    dispatch: 'continue' | 'fresh' | 'fork';
  },
): TaskRow {
  requireProject(deps.db, projectId);
  const id = newId();
  const now = Date.now();
  const prompt = fields.prompt ?? null;
  const planPath = fields.planPath ?? (fields.kind === 'plan' ? fields.path ?? null : extractPlanPath(prompt));
  deps.db.prepare(`INSERT INTO tasks (id, project_id, kind, path, prompt, dispatch, status, plan_path, source_prompt, iteration, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, 1, ?, ?)`).run(
    id, projectId, fields.kind, fields.path ?? null, prompt, fields.dispatch,
    planPath, fields.kind === 'prompt' ? prompt : null, now, now,
  );
  emit('event', recordEvent(deps.db, 'task.queued', {
    projectId,
    taskId: id,
    payload: { kind: fields.kind, path: fields.path ?? null, prompt, planPath, dispatch: fields.dispatch },
  }, deps.config.eventRetention));
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return requireTask(deps.db, id);
}

export function retryTask(deps: RunnerDependencies, taskId: string): boolean {
  const task = requireTask(deps.db, taskId);
  if (task.status !== 'failed' && task.status !== 'stopped') throw new Error('only a failed or stopped task can be retried');
  deps.db.prepare("UPDATE tasks SET status = 'queued', error = NULL, updated_at = ? WHERE id = ?")
    .run(Date.now(), task.id);
  emit('event', recordEvent(deps.db, 'task.retried', { projectId: task.project_id, taskId: task.id }, deps.config.eventRetention));
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return true;
}

export function setDispatch(deps: RunnerDependencies, taskId: string, dispatch: 'continue' | 'fresh' | 'fork'): void {
  const task = requireTask(deps.db, taskId);
  if (task.dispatch !== dispatch) {
    emit('event', recordEvent(deps.db, 'task.dispatch', {
      projectId: task.project_id,
      taskId: task.id,
      payload: { from: task.dispatch, to: dispatch },
    }, deps.config.eventRetention));
  }
  deps.db.prepare('UPDATE tasks SET dispatch = ?, updated_at = ? WHERE id = ?')
    .run(dispatch, Date.now(), task.id);
  emit('snapshot', snapshot(deps.db, deps.config.model));
}

export function removeTask(deps: RunnerDependencies, taskId: string): boolean {
  const task = requireTask(deps.db, taskId);
  if (task.status === 'running') throw new Error('cannot remove a running task');
  deps.db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
  emit('event', recordEvent(deps.db, 'task.removed', {
    projectId: task.project_id,
    taskId: task.id,
    payload: { kind: task.kind, path: task.path, prompt: task.prompt },
  }, deps.config.eventRetention));
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return true;
}

export function getPromptPreview(deps: RunnerDependencies, taskId: string): string {
  const task = requireTask(deps.db, taskId);
  if (task.kind === 'prompt') return task.prompt ?? '';
  return [
    `Complete the plan file ${task.path} in this repository.`,
    'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
    "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
    'Update the plan file as you go; mark it complete when nothing remains.',
    PROGRESS_REPORT_RULE,
  ].join(' ');
}

export function listRunsForTask(deps: RunnerDependencies, taskId: string): RunRow[] {
  return deps.db.prepare(`SELECT id, task_id, project_id, status, session_id, pid, error, model,
      context_tokens, context_window, started_at, ended_at
    FROM runs WHERE task_id = ? ORDER BY started_at DESC LIMIT ?`)
    .all(taskId, deps.config.runListLimit) as unknown as RunRow[];
}

function getRunOutput(db: Database, runId: string, maxOutput: number): string {
  const row = db.prepare('SELECT output FROM runs WHERE id = ?').get(runId) as { output?: string } | undefined;
  return capOutput(row?.output ?? '', maxOutput);
}

export function getRunWithOutput(deps: RunnerDependencies, runId: string): RunRow & { output: string } | null {
  const run = deps.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as unknown as RunRow | undefined;
  if (!run) return null;
  return { ...run, output: getRunOutput(deps.db, runId, deps.config.maxOutput) };
}

export { autoResumeAfterTimeout, shouldReenqueue };