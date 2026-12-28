import type { Database } from 'better-sqlite3';
import type { FactoryConfig } from './config.js';
import {
  type EventFields,
  type TaskRow,
  type RunRow,
  requireProject,
  requireTask,
  newId,
  insertTask,
  type ProjectRow,
} from './store.js';
import { type AdapterChild, runOpencode } from './adapter.js';
import { extractPlanPath, getPromptForTask } from './plan.js';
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
import { runAttempts } from './run-attempts.js';
import { concludeRun } from './conclude-run.js';
import { finalizeRun } from './finalize-run.js';

const log = createLogger('runner');

export interface RunnerDependencies {
  db: Database;
  config: FactoryConfig;
  events: EventLogger;
}
export interface RunnerContext {
  db: Database;
  config: FactoryConfig;
  events: EventLogger;
  log: ReturnType<typeof createLogger>;
  outputBuffer: ReturnType<typeof createOutputBuffer>;
  modelRegistry: ReturnType<typeof createModelRegistry>;
  contextWindowResolver: ReturnType<typeof createContextWindowResolver>;
  continuationScheduler: ReturnType<typeof createContinuationScheduler>;
  logEvent: (type: string, fields?: EventFields) => void;
  enqueue: (task: QueuedTask) => void;
  runningChild: AdapterChild | null;
  runningTaskId: string | null;
  runningRunId: string | null;
  stoppingRunId: string | null;
  shuttingDown: boolean;
  wakeWait: (() => void) | null;
  requireProject: (db: Database, id: string) => import('./store.js').ProjectRow;
  runOpencode: typeof import('./adapter.js').runOpencode;
  emit: typeof import('./events.js').emit;
  otherQueuedCount: typeof import('./scheduler.js').otherQueuedCount;
  shouldYieldTask: typeof import('./scheduler.js').shouldYieldTask;
  appendOutput: (runId: string, text: string) => void;
  sleep: (ms: number) => Promise<void>;
  autoResumeAfterTimeout: typeof import('./recovery.js').autoResumeAfterTimeout;
  maybeContinue: typeof import('./continuation.js').maybeContinue;
}

export function createRunner(deps: RunnerDependencies) {
  const outputBuffer = createOutputBuffer();
  const contextWindowResolver = createContextWindowResolver({ config: deps.config });
  const modelRegistry = createModelRegistry(deps);
  const continuationScheduler = createContinuationScheduler(deps);
  const events = deps.events;
  function logEvent(type: string, fields: EventFields = {}): void {
    events.record(type, fields);
  }
  function appendOutput(runId: string, text: string): void {
    outputBuffer.append(runId, text, ctx.runningRunId, deps.config);
    outputBuffer.scheduleFlush(runId, () => outputBuffer.flush(runId, deps.db, deps.config));
    // Stream output chunks to connected dashboard clients (activates the on('output')
    // listener in backend/main.ts and the msg.type === 'output' handler in state.js).
    emit('output', { runId, text });
  }
  const ctx: RunnerContext = {
    db: deps.db,
    config: deps.config,
    events,
    log,
    outputBuffer,
    modelRegistry,
    contextWindowResolver,
    continuationScheduler,
    logEvent,
    enqueue: (task) => scheduler.enqueue(task),
    runningChild: null,
    runningTaskId: null,
    runningRunId: null,
    stoppingRunId: null,
    shuttingDown: false,
    wakeWait: null,
    requireProject,
    runOpencode,
    emit,
    otherQueuedCount,
    shouldYieldTask,
    appendOutput,
    sleep,
    autoResumeAfterTimeout,
    maybeContinue,
  };
  const scheduler = createScheduler({
    db: deps.db,
    run: (task) => runTask(task),
    isCurrentTask: (id) => id === ctx.runningTaskId,
    isShuttingDown: () => ctx.shuttingDown,
    logEvent: (type, fields = {}) => logEvent(type, fields),
    emitSnapshot: () => events.emitSnapshot(),
  });


  async function waitForModel(task: TaskRow): Promise<boolean> {
    const announced = new Set<string>();
    for (;;) {
      if (ctx.shuttingDown) return false;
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
        if (ctx.wakeWait === done) ctx.wakeWait = null;
        resolve();
      };
      timer = setTimeout(done, ms);
      ctx.wakeWait = done;
    });
  }

  async function prepareNextTask(): Promise<void> {
    if (ctx.shuttingDown) return;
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
    ctx.runningTaskId = task.id;
    ctx.runningRunId = runId;
    // Pipeline: prepare next queued task while this one runs
    void prepareNextTask();
    const prompt = await beginRun(task, project, runId, startedAt);
    const { result, usedModel, sessionId, yielded, lastError, attempted } = await runAttempts(ctx, task, project, runId, prompt);
    await concludeRun(ctx, task, project, runId, startedAt, { result, usedModel, sessionId, yielded, lastError, attempted });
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
      ctx.runningChild = null;
      ctx.runningTaskId = null;
      ctx.runningRunId = null;
      ctx.stoppingRunId = null;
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
    ctx.shuttingDown = true;
    ctx.wakeWait?.();
    for (const timer of (continuationScheduler as any).continuationTimers ?? []) clearTimeout(timer);
    continuationScheduler.clear();
    scheduler.stopPending();
    if (ctx.runningRunId) ctx.stoppingRunId = ctx.runningRunId;
    if (ctx.runningChild) {
      log.info('[shutdown] killing pid=%d', ctx.runningChild.pid);
      ctx.runningChild.kill('SIGTERM');
      await ctx.runningChild.promise;
    }
    await scheduler.onIdle();
  }

  async function stopActive(): Promise<boolean> {
    if (!ctx.runningTaskId || !ctx.runningRunId) return false;
    const runId = ctx.runningRunId;
    const taskId = ctx.runningTaskId;
    const row = deps.db.prepare('SELECT project_id, started_at, model, context_tokens FROM runs WHERE id = ?').get(runId) as unknown as
      { project_id: string; started_at: number; model: string | null; context_tokens: number | null } | undefined;
    const task = deps.db.prepare('SELECT dispatch FROM tasks WHERE id = ?').get(taskId) as { dispatch: string } | undefined;
    const isFresh = task?.dispatch === 'fresh';
    const project = row ? requireProject(deps.db, row.project_id) : null;
    ctx.stoppingRunId = runId;
    ctx.runningChild?.kill('SIGTERM');
    ctx.wakeWait?.();
    const endedAt = Date.now();
    const durationMs = endedAt - (row?.started_at ?? endedAt);
    const contextTokens = row?.context_tokens ?? null;
    // Capture output BEFORE awaiting the promise (runTask's finally block clears the buffer after the promise resolves)
    const stoppedOutput = outputBuffer.get(runId) + '\n[run.stopped]\n';
    const contextWindow = row?.model ? (await contextWindowResolver.contextWindowFor(row.model)).window : null;
    // For user-stopped runs: adopt session only if dispatch=continue (not fresh).
    // A fresh stop's session has no useful history; keep the prior project session.
    const runResult = await ctx.runningChild?.promise.catch(() => null);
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
    if (!ctx.runningTaskId || !ctx.runningRunId) return false;
    const row = deps.db.prepare('SELECT project_id FROM runs WHERE id = ?').get(ctx.runningRunId) as
      { project_id: string } | undefined;
    if (!row || row.project_id !== projectId) return false;
    const child = ctx.runningChild;
    const stopped = await stopActive();
    if (stopped && child) await child.promise.catch(() => {});
    return stopped;
  }

  async function stopTask(taskId?: string): Promise<boolean> {
    if (!taskId || taskId === ctx.runningTaskId) return stopActive();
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
