import type { Database } from 'better-sqlite3';
import { basename } from 'node:path';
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
  listModels,
  getModelByIdentifier,
  setModelCooldown,
  clearModelCooldown,
} from './store.js';
import { type AdapterChild, runOpencode } from './adapter.js';
import {
  extractPlanPath, fileDerivation, fileProgress, derivedPercent, reportedProgress, PROGRESS_REPORT_RULE,
} from './plan.js';
import { isContextOverflowError, resolveContextWindow, type ContextWindowSource } from './models.js';
import { buildContinuePrompt, summarizeDirty } from './prompt.js';
import { pruneHistory } from './retention.js';
import { capOutput } from './bytes.js';
import {
  killProcessGroupByPid, pidAlive, processGroupAlive, processLooksLikeAgent,
} from './process.js';
import { branchOf, statusPorcelain } from './git.js';
import { createLogger } from './logger.js';
import { emit } from './events.js';

const log = createLogger('runner');

export interface RunnerDependencies {
  db: Database;
  config: FactoryConfig;
}

export function autoResumeAfterTimeout(
  result: { timedOut: boolean } | null | undefined,
  task: Pick<TaskRow, 'kind' | 'dispatch'>,
  timeoutFailures: number,
): boolean {
  return Boolean(result?.timedOut)
    && task.kind === 'plan'
    && task.dispatch !== 'fresh'
    && timeoutFailures <= 1;
}

function emitEvent(db: Database, config: FactoryConfig, type: string, fields: EventFields = {}): void {
  const entry = recordEvent(db, type, fields, config.eventRetention);
  emit('event', entry);
}

export type RecoveryOutcome = 'dead' | 'killed' | 'not-agent' | 'survived' | 'no-pid';

/** Re-enqueue the interrupted task only when no old agent can still be working. */
export function shouldReenqueue(outcome: RecoveryOutcome): boolean {
  return outcome !== 'not-agent' && outcome !== 'survived';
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
  const outputStats = new Map<string, { messages: number; bytes: number }>();
  const activeTaskIds = new Set<string>();
  const pendingEnqueues = new Map<string, TaskRow & { repo_path: string }>();
  const outputFlushTimers = new Map<string, NodeJS.Timeout>();
  const OUTPUT_FLUSH_MS = 1_000;
  const queue = new PQueue({ concurrency: 1, autoStart: true });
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
  const legacyCooldowns = new Map<string, number>();
  type WindowSource = ContextWindowSource | 'fallback';
  interface WindowInfo { window: number; source: WindowSource }
  const contextWindows = new Map<string, WindowInfo | null>();
  const warnedFallback = new Set<string>();
  const continuationTimers = new Set<ReturnType<typeof setTimeout>>();

  async function contextWindowFor(model: string): Promise<WindowInfo> {
    if (contextWindows.has(model)) {
      return contextWindows.get(model) ?? { window: deps.config.contextWindowTokens, source: 'fallback' };
    }
    const resolved = await resolveContextWindow(deps.config, model);
    if (resolved.window && resolved.source) {
      const info: WindowInfo = { window: resolved.window, source: resolved.source };
      contextWindows.set(model, info);
      return info;
    }
    if (!warnedFallback.has(model)) {
      warnedFallback.add(model);
      log.warn('[context] lookup failed for %s; using fallback %d', model, deps.config.contextWindowTokens);
    }
    contextWindows.set(model, null);
    return { window: deps.config.contextWindowTokens, source: 'fallback' };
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
      contextWindowSource: WindowSource;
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
        contextWindowSource: fields.contextWindowSource,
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

  function scheduleRetry(taskId: string, repoPath: string): void {
    const timer = setTimeout(() => {
      continuationTimers.delete(timer);
      try {
        const row = requireTask(deps.db, taskId);
        const repo = requireProject(deps.db, row.project_id).repo_path;
        enqueue({ ...row, repo_path: repo || repoPath });
      } catch (error) {
        log.warn('[retry] dropping requeued task=%s: %s', taskId, error instanceof Error ? error.message : String(error));
      }
    }, deps.config.continueGapMs);
    timer.unref?.();
    continuationTimers.add(timer);
  }

  function cooldownUntil(identifier: string): number {
    const model = getModelByIdentifier(deps.db, identifier);
    return model ? model.cooldown_until ?? 0 : legacyCooldowns.get(identifier) ?? 0;
  }

  function noteFailure(identifier: string): number {
    const until = Date.now() + deps.config.cooldownMs;
    if (!setModelCooldown(deps.db, identifier, until)) legacyCooldowns.set(identifier, until);
    return until;
  }

  function noteSuccess(identifier: string) {
    if (!clearModelCooldown(deps.db, identifier)) legacyCooldowns.delete(identifier);
  }

  function modelCandidates(projectModel: string | null): string[] {
    let queue = listModels(deps.db);
    if (queue.length === 0) {
      queue = [deps.config.model, ...deps.config.fallbackModels]
        .filter((identifier): identifier is string => Boolean(identifier))
        .map((identifier, index) => ({
          id: `env-${index}`,
          identifier,
          enabled: true,
          priority: index,
          cooldown_until: null,
          created_at: 0,
        }));
    }
    const byName = new Map(queue.map((model) => [model.identifier, model]));
    const enabled = queue
      .filter((model) => model.enabled)
      .toSorted((left, right) => left.priority - right.priority || left.created_at - right.created_at)
      .map((model) => model.identifier);
    const candidates: string[] = [];
    const add = (identifier: string | null) => {
      if (!identifier) return;
      const row = byName.get(identifier);
      if (row && !row.enabled) return;
      if (!candidates.includes(identifier)) candidates.push(identifier);
    };
    add(projectModel);
    for (const identifier of enabled) add(identifier);
    return candidates;
  }

  interface ModelChoice {
    model: string | null;
    waitingFor: string | null;
    waitMs: number;
    until: number | null;
  }

  function nextModel(projectModel: string | null, exclude: Set<string>): ModelChoice {
    const now = Date.now();
    const candidates = modelCandidates(projectModel).filter((model) => !exclude.has(model));
    if (candidates.length === 0) return { model: null, waitingFor: null, waitMs: 0, until: null };
    const ready = candidates.find((model) => cooldownUntil(model) <= now);
    if (ready) return { model: ready, waitingFor: null, waitMs: 0, until: null };
    let waitingFor = candidates[0]!;
    let until = cooldownUntil(waitingFor);
    for (const model of candidates) {
      const end = cooldownUntil(model);
      if (end < until) { waitingFor = model; until = end; }
    }
    return { model: null, waitingFor, waitMs: Math.max(1, until - now), until };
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

  async function waitForModel(task: TaskRow): Promise<boolean> {
    const announced = new Set<string>();
    for (;;) {
      if (shuttingDown) return false;
      const row = deps.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id) as
        { status: string } | undefined;
      if (!row || row.status !== 'pending') return false;
      const project = requireProject(deps.db, task.project_id);
      const choice = nextModel(project.model, new Set());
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
          payload: {
            reason,
            model: choice.waitingFor,
            waitMs: choice.waitMs || null,
            until: choice.until,
          },
        });
      }
      await sleep(Math.min(Math.max(choice.waitMs, 250), 1_000));
    }
  }

  function getOutput(runId: string): string {
    if (outputs.has(runId)) return outputs.get(runId)!;
    const row = deps.db.prepare('SELECT output FROM runs WHERE id = ?').get(runId) as { output?: string } | undefined;
    return row?.output ?? '';
  }

  function appendOutput(runId: string, text: string) {
    if (runId !== runningRunId) return;
    const next = getOutput(runId) + text;
    outputs.set(runId, capOutput(next, deps.config.maxOutput));
    scheduleOutputFlush(runId);
    const stats = outputStats.get(runId) ?? { messages: 0, bytes: 0 };
    stats.messages += 1;
    stats.bytes += Buffer.byteLength(text, 'utf8');
    outputStats.set(runId, stats);
    emit('output', { runId, text });
  }

  function cancelOutputFlush(runId: string) {
    const timer = outputFlushTimers.get(runId);
    if (timer) clearTimeout(timer);
    outputFlushTimers.delete(runId);
  }

  function flushOutput(runId: string) {
    cancelOutputFlush(runId);
    const text = outputs.get(runId);
    if (text === undefined) return;
    try {
      deps.db.prepare("UPDATE runs SET output = ? WHERE id = ? AND status = 'running'")
        .run(capOutput(text, deps.config.maxOutput), runId);
    } catch (error) {
      log.warn('[output] flush failed run=%s: %s', runId, error instanceof Error ? error.message : String(error));
    }
  }

  function scheduleOutputFlush(runId: string) {
    if (outputFlushTimers.has(runId)) return;
    const timer = setTimeout(() => {
      outputFlushTimers.delete(runId);
      flushOutput(runId);
    }, OUTPUT_FLUSH_MS);
    timer.unref();
    outputFlushTimers.set(runId, timer);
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
        cancelOutputFlush(runRow.id);
        deps.db.prepare("UPDATE runs SET status = 'failed', error = ?, output = ?, ended_at = ? WHERE id = ?")
          .run(message, capOutput(getOutput(runRow.id), deps.config.maxOutput), endedAt, runRow.id);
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
        outputs.delete(activeRunId);
        outputStats.delete(activeRunId);
      }
      emit('snapshot', snapshot(deps.db, deps.config.model));
    }
  }

  async function runTaskOnce(task: TaskRow & { repo_path: string }, onRunId: (runId: string) => void) {
    log.info('[runTask] starting task=%s project=%s', task.id, task.project_id);
    const project = requireProject(deps.db, task.project_id);
    if (!(await waitForModel(task))) return;
    const runId = newId();
    onRunId(runId);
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
    const attempted = new Set<string>();
    const announcedWaits = new Set<string>();
    let sessionId = project.session_id;
    let usedModel: string | null = null;
    let result: Awaited<AdapterChild['promise']> | null = null;
    let lastError: string | null = null;

    // Await each child so the queue (concurrency 1) serializes tasks.
    for (;;) {
      if (stoppingRunId === runId || shuttingDown) break;
        const fresh = requireProject(deps.db, task.project_id);
        const choice = nextModel(fresh.model, attempted);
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
          onContext: (tokens) => {
            deps.db.prepare('UPDATE runs SET context_tokens = ? WHERE id = ?').run(tokens, runId);
            const info = contextWindows.get(model)
              ?? { window: deps.config.contextWindowTokens, source: 'fallback' as WindowSource };
            emit('context', { runId, contextTokens: tokens, contextWindow: info.window, source: info.source });
          },
        });
        runningChild = child;
        const attempt = await child.promise;
        runningChild = null;
        result = attempt;
        if (stoppingRunId === runId) break;
        if (!attempt.timedOut && attempt.exitCode === 0) {
          noteSuccess(model);
          lastError = null;
          break;
        }
        lastError = attempt.error;
        noteFailure(model);
        if (attempt.sessionId) sessionId = attempt.sessionId;
        emit('snapshot', snapshot(deps.db, deps.config.model));
        const next = nextModel(fresh.model, attempted);
        const target = next.model ?? next.waitingFor;
        if (target) {
          logEvent('run.fallback', {
            projectId: task.project_id,
            taskId: task.id,
            runId,
            level: 'warn',
            payload: {
              from: model,
              to: target,
              waiting: !next.model,
              error: attempt.error,
              cooldownMs: deps.config.cooldownMs,
            },
          });
        }
      }
      const stopped = stoppingRunId === runId;
      const endedAt = Date.now();
      if (!stopped) {
        const failed = !result || result.timedOut || result.exitCode !== 0;
        const error = failed ? lastError ?? result?.error ?? 'run failed' : null;
        const overflowRetry = failed && error !== null && isContextOverflowError(error)
          && task.dispatch !== 'fresh';
        const contextTokens = result?.contextTokens ?? null;
        const contextInfo = usedModel ? await contextWindowFor(usedModel) : null;
        const contextWindow = contextInfo?.window ?? null;
        const planPath = task.plan_path ?? (task.kind === 'plan' ? task.path : extractPlanPath(task.prompt));
        const planProgress = planPath
          ? reportedProgress(getOutput(runId))
            ?? fileProgress(task.repo_path, planPath)
            ?? derivedPercent(fileDerivation(task.repo_path, planPath))
          : null;
        appendOutput(runId, failed ? `\n[run.failed] ${error ?? 'run failed'}\n` : '\n[run.done]\n');
        cancelOutputFlush(runId);
        deps.db.prepare(`UPDATE runs SET status = ?, session_id = ?, error = ?, output = ?, context_tokens = ?, context_window = ?, ended_at = ? WHERE id = ?`)
          .run(failed ? 'failed' : 'done', result?.sessionId ?? sessionId, error,
            capOutput(getOutput(runId), deps.config.maxOutput), contextTokens, contextWindow, endedAt, runId);
        const timeoutFailures = (deps.db.prepare("SELECT COUNT(*) AS n FROM runs WHERE task_id = ? AND error LIKE 'timeout after %'")
          .get(task.id) as { n: number }).n;
        const timeoutRetry = failed && autoResumeAfterTimeout(result, task, timeoutFailures);
        const taskUpdated = overflowRetry
          ? deps.db.prepare("UPDATE tasks SET status = 'pending', error = NULL, dispatch = 'fresh', updated_at = ? WHERE id = ?")
            .run(endedAt, task.id)
          : timeoutRetry
            ? deps.db.prepare("UPDATE tasks SET status = 'pending', error = NULL, dispatch = 'continue', updated_at = ? WHERE id = ?")
              .run(endedAt, task.id)
            : deps.db.prepare('UPDATE tasks SET status = ?, error = ?, updated_at = ? WHERE id = ?')
              .run(failed ? 'failed' : 'done', error, endedAt, task.id);
        const outputCount = outputStats.get(runId) ?? { messages: 0, bytes: 0 };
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
          scheduleRetry(task.id, task.repo_path);
        }
        if (!failed && result && deps.config.autoContinue) {
          await maybeContinue(task, task.repo_path, runId, result, usedModel ?? deps.config.model);
        }
      } else if (result?.sessionId) {
        deps.db.prepare('UPDATE runs SET session_id = ? WHERE id = ?').run(result.sessionId, runId);
        if (result.sessionId !== project.session_id) {
          deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
        }
      }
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
    cancelOutputFlush(runId);
    const finalOutput = capOutput(getOutput(runId), deps.config.maxOutput);
    const contextWindow = row?.model ? (await contextWindowFor(row.model)).window : null;
    deps.db.prepare("UPDATE runs SET status = 'stopped', output = ?, context_tokens = ?, context_window = ?, ended_at = ? WHERE id = ?")
      .run(finalOutput, contextTokens, contextWindow, endedAt, runId);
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

  async function stopTask(taskId?: string): Promise<boolean> {
    if (!taskId || taskId === runningTaskId) return stopActive();
    const task = deps.db.prepare("SELECT * FROM tasks WHERE id = ? AND status = 'pending'").get(taskId) as TaskRow | undefined;
    if (!task) return false;
    const now = Date.now();
    deps.db.prepare("UPDATE tasks SET status = 'stopped', updated_at = ? WHERE id = ? AND status = 'pending'").run(now, task.id);
    logEvent('task.stopped', {
      projectId: task.project_id,
      taskId: task.id,
      payload: { kind: task.kind, path: task.path, prompt: task.prompt },
    });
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
    const reported = reportedProgress(output);
    const marker = reported === null ? fileProgress(repoPath, planPath) : null;
    const derivation = fileDerivation(repoPath, planPath);
    const progress = reported ?? marker ?? derivedPercent(derivation);
    if (progress === null) {
      const payload: Record<string, unknown> = {
        planPath,
        iteration,
        note: 'no Plan progress report or progress marker; assuming complete',
      };
      if (derivation) {
        payload.checked = derivation.done;
        payload.total = derivation.total;
        if (derivation.next) payload.nextItem = derivation.next.text;
      }
      logEvent('plan.progressMissing', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        level: 'warn',
        payload,
      });
      return;
    }
    if (progress >= 100) {
      logEvent('plan.complete', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        payload: { planPath, iteration, progress, planProgress: progress },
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
    const windowInfo = await contextWindowFor(usedModel);
    const windowTokens = windowInfo.window;
    const contextTokens = result.contextTokens;
    const contextPercent = contextTokens && windowTokens
      ? Math.round((contextTokens / windowTokens) * 1000) / 10
      : null;
    const fresh = contextPercent !== null && contextPercent > deps.config.contextThresholdPercent;
    const sourcePrompt = task.source_prompt ?? getPromptForTask(task);
    const continuedPrompt = deps.config.continueMode === 'delta'
      ? buildContinuePrompt({
        planPath,
        nextItem: derivation?.next?.text ?? null,
        remaining: derivation?.remaining ?? null,
        branch: branchOf(repoPath),
        dirty: summarizeDirty(statusPorcelain(repoPath)),
      })
      : deps.config.continuePrompt;
    scheduleContinuation(task, {
      planPath,
      prompt: fresh ? sourcePrompt : continuedPrompt,
      dispatch: fresh ? 'fresh' : 'continue',
      sourcePrompt,
      iteration: nextIteration,
      progress,
      fresh,
      contextTokens,
      contextPercent,
      windowTokens,
      contextWindowSource: windowInfo.source,
    });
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

  function runRetention(now = Date.now()): { runsDeleted: number; eventsDeleted: number; kept: number } {
    const result = pruneHistory(
      deps.db,
      { runRetentionDays: deps.config.runRetentionDays },
      now,
    );
    logEvent('system.retention', { payload: result });
    return result;
  }

  function healOnStartup() {
    const markers = new Set(['opencode', basename(deps.config.opencodeBin)]);
    const alive = (pid: number) => pidAlive(pid) || processGroupAlive(pid);
    const sleepSync = (ms: number) => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    };
    const killOrphan = (pid: number): RecoveryOutcome => {
      if (!alive(pid)) return 'dead';
      if (!processLooksLikeAgent(pid, markers)) return 'not-agent';
      killProcessGroupByPid(pid, 'SIGTERM');
      const deadline = Date.now() + 5_000;
      while (alive(pid) && Date.now() < deadline) sleepSync(100);
      if (alive(pid)) {
        killProcessGroupByPid(pid, 'SIGKILL');
        const killDeadline = Date.now() + 3_000;
        while (alive(pid) && Date.now() < killDeadline) sleepSync(100);
      }
      return alive(pid) ? 'survived' : 'killed';
    };
    const heldTasks = new Map<string, string>();
    const stale = deps.db.prepare("SELECT id, pid, project_id, task_id FROM runs WHERE status = 'running'").all() as unknown as
      Array<{ id: string; pid: number | null; project_id: string; task_id: string }>;
    for (const run of stale) {
      const outcome = run.pid ? killOrphan(run.pid) : 'no-pid';
      if (!shouldReenqueue(outcome)) {
        heldTasks.set(
          run.task_id,
          outcome === 'not-agent'
            ? 'recovered after restart: recorded pid is not the agent'
            : 'recovered after restart: previous agent still running',
        );
      }
      if (outcome !== 'killed') {
        logEvent('run.recoverySkipped', {
          projectId: run.project_id,
          taskId: run.task_id,
          runId: run.id,
          level: 'warn',
          payload: {
            pid: run.pid,
            reason: outcome === 'not-agent'
              ? 'recorded pid does not look like the agent; left alone'
              : outcome === 'survived'
                ? 'recorded agent survived the kill; left alone'
                : outcome === 'dead'
                  ? 'recorded pid is already gone'
                  : 'no pid recorded',
          },
        });
      }
      deps.db.prepare("UPDATE runs SET status = 'failed', error = 'interrupted by restart', output = COALESCE(output, '') || ?, ended_at = ? WHERE id = ?")
        .run('\n[run.failed] interrupted by restart\n', Date.now(), run.id);
    }
    deps.db.prepare("UPDATE tasks SET status = 'pending', updated_at = ? WHERE status = 'running'").run(Date.now());
    for (const [taskId, error] of heldTasks) {
      deps.db.prepare("UPDATE tasks SET status = 'failed', error = ?, updated_at = ? WHERE id = ?")
        .run(error, Date.now(), taskId);
    }
    // Re-enqueue pending tasks
    const pending = deps.db.prepare(`
      SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.status = 'pending' ORDER BY t.created_at
    `).all() as unknown as (TaskRow & { repo_path: string })[];
    for (const task of pending) enqueue(task);
  }

  async function shutdown(): Promise<void> {
    shuttingDown = true;
    wakeWait?.();
    for (const timer of continuationTimers) clearTimeout(timer);
    continuationTimers.clear();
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

  return {
    enqueue,
    healOnStartup,
    runRetention,
    shutdown,
    stopActive,
    stopActiveForProject,
    stopTask,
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
  if (task.dispatch !== dispatch) {
    emitEvent(deps.db, deps.config, 'task.dispatch', {
      projectId: task.project_id,
      taskId: task.id,
      payload: { from: task.dispatch, to: dispatch },
    });
  }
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