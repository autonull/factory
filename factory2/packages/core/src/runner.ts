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
import { extractPlanPath, fileProgress, reportedProgress, PROGRESS_REPORT_RULE } from './plan.js';
import { lookupContextWindow } from './models.js';
import { createLogger } from './logger.js';
import { emit } from './events.js';

const log = createLogger('runner');

export interface RunnerDependencies {
  db: Database;
  config: FactoryConfig;
}

function emitEvent(db: Database, config: FactoryConfig, type: string, fields: EventFields = {}): void {
  const entry = recordEvent(db, type, fields, config.eventRetention);
  emit('event', entry);
}

export function getPromptForTask(task: TaskRow): string {
  if (task.kind === 'prompt') return task.prompt ?? '';
  return [
    `Complete the plan file ${task.path} in this repository.`,
    'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
    "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
    'Update the plan file as you go; mark it complete when nothing remains.',
    PROGRESS_REPORT_RULE,
  ].join(' ');
}

export function createRunner(deps: RunnerDependencies) {
  const outputs = new Map<string, string>();
  const queue = new PQueue({ concurrency: 1, autoStart: true });
  let runningChild: AdapterChild | null = null;
  let runningTaskId: string | null = null;
  let runningRunId: string | null = null;
  let stoppingRunId: string | null = null;
  const cooldown = new Map<string, number>();
  const contextWindows = new Map<string, number | null>();
  const continuationTimers = new Set<ReturnType<typeof setTimeout>>();

  async function contextWindowFor(model: string): Promise<number> {
    const cached = contextWindows.get(model);
    if (cached) return cached;
    const window = await lookupContextWindow(deps.config, model);
    if (window) {
      contextWindows.set(model, window);
      return window;
    }
    log.warn('[context] lookup failed for %s; using fallback %d', model, deps.config.contextWindowTokens);
    return deps.config.contextWindowTokens;
  }

  const logEvent = (type: string, fields: EventFields = {}) => emitEvent(deps.db, deps.config, type, fields);

  function scheduleContinuation(
    task: TaskRow & { repo_path: string },
    fields: {
      planPath: string;
      prompt: string;
      dispatch: 'continue' | 'fresh';
      sourcePrompt: string;
      iteration: number;
      progress: number;
      fresh: boolean;
      contextTokens: number | null;
      contextPercent: number | null;
      windowTokens: number;
    },
  ): void {
    const id = newId();
    const now = Date.now();
    deps.db.prepare(`INSERT INTO tasks (id, project_id, kind, path, prompt, dispatch, status, plan_path, source_prompt, iteration, created_at, updated_at)
      VALUES (?, ?, 'prompt', NULL, ?, ?, 'pending', ?, ?, ?, ?, ?)`).run(
      id, task.project_id, fields.prompt, fields.dispatch, fields.planPath, fields.sourcePrompt, fields.iteration, now, now,
    );
    logEvent('plan.continue', {
      projectId: task.project_id,
      taskId: id,
      payload: {
        fromTaskId: task.id,
        planPath: fields.planPath,
        progress: fields.progress,
        iteration: fields.iteration,
        fresh: fields.fresh,
        contextTokens: fields.contextTokens,
        contextPercent: fields.contextPercent,
        windowTokens: fields.windowTokens,
      },
    });
    emit('snapshot', snapshot(deps.db, deps.config.model));
    const next = requireTask(deps.db, id);
    const timer = setTimeout(() => {
      continuationTimers.delete(timer);
      enqueue({ ...next, repo_path: task.repo_path });
    }, deps.config.continueGapMs);
    timer.unref?.();
    continuationTimers.add(timer);
  }

  function modelCandidates(projectModel: string | null): string[] {
    const models = [...new Set([projectModel, deps.config.model, ...deps.config.fallbackModels]
      .filter((model): model is string => Boolean(model)))];
    const ready = models.filter((model) => (cooldown.get(model) ?? 0) <= Date.now());
    return ready.length ? ready : models;
  }

  function getOutput(runId: string): string {
    if (outputs.has(runId)) return outputs.get(runId)!;
    const row = deps.db.prepare('SELECT output FROM runs WHERE id = ?').get(runId) as { output?: string } | undefined;
    return row?.output ?? '';
  }

  function appendOutput(runId: string, text: string) {
    const next = (outputs.get(runId) ?? '') + text;
    outputs.set(runId, next.length > deps.config.maxOutput ? next.slice(-deps.config.maxOutput) : next);
    emit('output', { runId, text });
  }

  async function runTask(task: TaskRow & { repo_path: string }) {
    log.info('[runTask] starting task=%s project=%s', task.id, task.project_id);
    const project = requireProject(deps.db, task.project_id);
    const runId = newId();
    const startedAt = Date.now();
    runningTaskId = task.id;
    runningRunId = runId;
    deps.db.prepare("INSERT INTO runs (id, task_id, project_id, status, started_at) VALUES (?, ?, ?, 'running', ?)")
      .run(runId, task.id, task.project_id, startedAt);
    deps.db.prepare("UPDATE tasks SET status = 'running', error = NULL, updated_at = ? WHERE id = ?").run(startedAt, task.id);
    logEvent('run.started', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      payload: {
        kind: task.kind,
        plan: task.path,
        dispatch: task.dispatch,
        sessionId: project.session_id,
      },
    });
    emit('snapshot', snapshot(deps.db, deps.config.model));

    const prompt = getPromptForTask(task);
    const candidates = modelCandidates(project.model);
    let sessionId = project.session_id;
    let usedModel = candidates[0]!;
    let result: Awaited<AdapterChild['promise']> | null = null;

    // Await each child so the queue (concurrency 1) serializes tasks.
    try {
      for (let i = 0; i < candidates.length; i += 1) {
        const model = candidates[i]!;
        usedModel = model;
        const child = runOpencode(deps.config, model, task.repo_path, prompt, sessionId, task.dispatch, {
          onOutput: (text) => appendOutput(runId, text),
          onSpawn: (pid) => {
            deps.db.prepare('UPDATE runs SET pid = ? WHERE id = ?').run(pid, runId);
            emit('snapshot', snapshot(deps.db, deps.config.model));
          },
        });
        runningChild = child;
        const attempt = await child.promise;
        result = attempt;
        if (stoppingRunId === runId) break;
        if (!attempt.timedOut && attempt.exitCode === 0) break;
        cooldown.set(model, Date.now() + deps.config.cooldownMs);
        if (attempt.sessionId) sessionId = attempt.sessionId;
        const next = candidates[i + 1];
        if (next) {
          logEvent('run.fallback', {
            projectId: task.project_id,
            taskId: task.id,
            runId,
            level: 'warn',
            payload: { from: model, to: next, error: attempt.error },
          });
        }
      }
      if (!result) throw new Error('no model attempted');
      const stopped = stoppingRunId === runId;
      const failed = !stopped && (result.timedOut || result.exitCode !== 0);
      const endedAt = Date.now();
      if (!stopped) {
        deps.db.prepare(`UPDATE runs SET status = ?, session_id = ?, error = ?, output = ?, ended_at = ? WHERE id = ?`)
          .run(failed ? 'failed' : 'done', result.sessionId, result.error, getOutput(runId), endedAt, runId);
        deps.db.prepare('UPDATE tasks SET status = ?, error = ?, updated_at = ? WHERE id = ?')
          .run(failed ? 'failed' : 'done', result.error, endedAt, task.id);
        logEvent(failed ? 'run.failed' : 'run.done', {
          projectId: task.project_id,
          taskId: task.id,
          runId,
          level: failed ? 'error' : 'info',
          payload: {
            error: result.error,
            sessionId: result.sessionId,
            model: usedModel,
            contextTokens: result.contextTokens,
            durationMs: endedAt - startedAt,
          },
        });
      }
      if (stopped && result.sessionId) {
        deps.db.prepare('UPDATE runs SET session_id = ? WHERE id = ?').run(result.sessionId, runId);
      }
      if (result.sessionId && result.sessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
      }
      if (!stopped && !failed && deps.config.autoContinue) await maybeContinue(task, task.repo_path, runId, result, usedModel);
    } finally {
      runningChild = null;
      runningTaskId = null;
      runningRunId = null;
      stoppingRunId = null;
      outputs.delete(runId);
      emit('snapshot', snapshot(deps.db, deps.config.model));
    }
  }

  function stopActive(): boolean {
    if (!runningChild || !runningTaskId || !runningRunId) return false;
    const runId = runningRunId;
    const taskId = runningTaskId;
    const row = deps.db.prepare('SELECT project_id, started_at FROM runs WHERE id = ?').get(runId) as unknown as
      { project_id: string; started_at: number } | undefined;
    stoppingRunId = runId;
    runningChild.kill('SIGTERM');
    const endedAt = Date.now();
    const durationMs = endedAt - (row?.started_at ?? endedAt);
    deps.db.prepare("UPDATE runs SET status = 'stopped', output = ?, ended_at = ? WHERE id = ?")
      .run(getOutput(runId), endedAt, runId);
    deps.db.prepare("UPDATE tasks SET status = 'stopped', updated_at = ? WHERE id = ?").run(endedAt, taskId);
    logEvent('run.stopped', {
      projectId: row?.project_id ?? null,
      taskId,
      runId,
      payload: { durationMs },
    });
    emit('snapshot', snapshot(deps.db, deps.config.model));
    return true;
  }

  async function maybeContinue(
    task: TaskRow & { repo_path: string },
    repoPath: string,
    runId: string,
    result: { contextTokens: number | null },
    usedModel: string,
  ): Promise<void> {
    const planPath = task.plan_path ?? (task.kind === 'plan' ? task.path : extractPlanPath(task.prompt));
    if (!planPath) return;
    const iteration = task.iteration ?? 1;
    const output = getOutput(runId);
    const progress = reportedProgress(output) ?? fileProgress(repoPath, planPath);
    if (progress === null) {
      logEvent('plan.progressMissing', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        level: 'warn',
        payload: { planPath, iteration, note: 'no Plan progress report or progress marker; assuming complete' },
      });
      return;
    }
    if (progress >= 100) {
      logEvent('plan.complete', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        payload: { planPath, iteration, progress },
      });
      return;
    }
    const nextIteration = iteration + 1;
    if (deps.config.maxIterations > 0 && nextIteration > deps.config.maxIterations) {
      logEvent('plan.capReached', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        level: 'warn',
        payload: { planPath, iteration, progress, maxIterations: deps.config.maxIterations },
      });
      return;
    }
    const windowTokens = await contextWindowFor(usedModel);
    const contextTokens = result.contextTokens;
    const contextPercent = contextTokens && windowTokens
      ? Math.round((contextTokens / windowTokens) * 1000) / 10
      : null;
    const fresh = contextPercent !== null && contextPercent > deps.config.contextThresholdPercent;
    const sourcePrompt = task.source_prompt ?? getPromptForTask(task);
    scheduleContinuation(task, {
      planPath,
      prompt: fresh ? sourcePrompt : deps.config.continuePrompt,
      dispatch: fresh ? 'fresh' : 'continue',
      sourcePrompt,
      iteration: nextIteration,
      progress,
      fresh,
      contextTokens,
      contextPercent,
      windowTokens,
    });
  }

  function enqueue(task: TaskRow & { repo_path: string }) {
    queue.add(() => runTask(task));
  }

  function healOnStartup() {
    const stale = deps.db.prepare("SELECT id, pid FROM runs WHERE status = 'running'").all() as unknown as
      Array<{ id: string; pid: number | null }>;
    for (const run of stale) {
      if (run.pid) {
        try { process.kill(-run.pid, 'SIGTERM'); } catch {}
        try { process.kill(run.pid, 'SIGKILL'); } catch {}
      }
      deps.db.prepare("UPDATE runs SET status = 'failed', error = 'interrupted by restart', ended_at = ? WHERE id = ?")
        .run(Date.now(), run.id);
    }
    deps.db.prepare("UPDATE tasks SET status = 'pending', updated_at = ? WHERE status = 'running'").run(Date.now());
    // Re-enqueue pending tasks
    const pending = deps.db.prepare(`
      SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.status = 'pending' ORDER BY t.created_at
    `).all() as unknown as (TaskRow & { repo_path: string })[];
    for (const task of pending) enqueue(task);
  }

  async function shutdown(): Promise<void> {
    for (const timer of continuationTimers) clearTimeout(timer);
    continuationTimers.clear();
    queue.pause();
    queue.clear();
    if (runningChild) {
      log.info('[shutdown] killing pid=%d', runningChild.pid);
      if (runningRunId) stoppingRunId = runningRunId;
      runningChild.kill('SIGTERM');
      await runningChild.promise;
    }
    await queue.onIdle();
  }

  return {
    enqueue,
    healOnStartup,
    shutdown,
    stopActive,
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
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, 1, ?, ?)`).run(
    id, projectId, fields.kind, fields.path ?? null, prompt, fields.dispatch,
    planPath, fields.kind === 'prompt' ? prompt : null, now, now,
  );
  emitEvent(deps.db, deps.config, 'task.queued', {
    projectId,
    taskId: id,
    payload: {
      kind: fields.kind,
      path: fields.path ?? null,
      prompt,
      planPath,
      dispatch: fields.dispatch,
    },
  });
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return requireTask(deps.db, id);
}

export function retryTask(deps: RunnerDependencies, taskId: string): boolean {
  const task = requireTask(deps.db, taskId);
  if (task.status !== 'failed' && task.status !== 'stopped') throw new Error('only a failed or stopped task can be retried');
  deps.db.prepare("UPDATE tasks SET status = 'pending', error = NULL, updated_at = ? WHERE id = ?")
    .run(Date.now(), task.id);
  emitEvent(deps.db, deps.config, 'task.retried', { projectId: task.project_id, taskId: task.id });
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return true;
}

export function setDispatch(deps: RunnerDependencies, taskId: string, dispatch: 'continue' | 'fresh' | 'fork'): void {
  const task = requireTask(deps.db, taskId);
  deps.db.prepare('UPDATE tasks SET dispatch = ?, updated_at = ? WHERE id = ?')
    .run(dispatch, Date.now(), task.id);
  emit('snapshot', snapshot(deps.db, deps.config.model));
}

export function removeTask(deps: RunnerDependencies, taskId: string): boolean {
  const task = requireTask(deps.db, taskId);
  if (task.status === 'running') throw new Error('cannot remove a running task');
  deps.db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
  emitEvent(deps.db, deps.config, 'task.removed', {
    projectId: task.project_id,
    taskId: task.id,
    payload: { kind: task.kind, path: task.path, prompt: task.prompt },
  });
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return true;
}

export function getPromptPreview(deps: RunnerDependencies, taskId: string): string {
  return getPromptForTask(requireTask(deps.db, taskId));
}

export function listRunsForTask(deps: RunnerDependencies, taskId: string): RunRow[] {
  return deps.db.prepare(`SELECT id, task_id, project_id, status, session_id, pid, error, started_at, ended_at
    FROM runs WHERE task_id = ? ORDER BY started_at DESC`).all(taskId) as unknown as RunRow[];
}

function getRunOutput(db: Database, runId: string, maxOutput: number): string {
  const row = db.prepare('SELECT output FROM runs WHERE id = ?').get(runId) as { output?: string } | undefined;
  const output = row?.output ?? '';
  return output.length > maxOutput ? output.slice(-maxOutput) : output;
}

export function getRunWithOutput(deps: RunnerDependencies, runId: string): RunRow & { output: string } | null {
  const run = deps.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as unknown as RunRow | undefined;
  if (!run) return null;
  return { ...run, output: getRunOutput(deps.db, runId, deps.config.maxOutput) };
}