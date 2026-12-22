import type { FactoryConfig } from './config.js';
import type { Database } from 'better-sqlite3';
import type { EventFields, TaskRow } from './store.js';
import { newId, insertTask } from './store.js';
import { buildContinuePrompt, summarizeDirty } from './prompt.js';
import { extractPlanPath, fileDerivation, fileProgress, derivedPercent, reportedProgress, getPromptForTask } from './plan.js';
import { branchOf, statusPorcelain } from './git.js';
import { createEventLogger } from './task-events.js';
import type { WindowInfo, WindowSource } from './context-window.js';

export interface ContinuationDeps {
  db: Database;
  config: FactoryConfig;
}

export interface ContinuationScheduler {
  scheduleContinuation(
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
  ): void;
  scheduleRetry(taskId: string, repoPath: string): void;
  clear(): void;
  setEnqueue(fn: (task: TaskRow & { repo_path: string }) => void): void;
}

export function createContinuationScheduler(deps: ContinuationDeps): ContinuationScheduler {
  const continuationTimers = new Set<ReturnType<typeof setTimeout>>();
  let enqueueContinuation: (task: TaskRow & { repo_path: string }) => void = () => {};
  const events = createEventLogger(deps);
  const logEvent = events.record;

  function scheduleTimer(work: () => void): void {
    const timer = setTimeout(() => {
      continuationTimers.delete(timer);
      work();
    }, deps.config.continueGapMs);
    timer.unref?.();
    continuationTimers.add(timer);
  }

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
    insertTask(deps.db, {
      id,
      project_id: task.project_id,
      kind: 'prompt',
      path: null,
      prompt: fields.prompt,
      dispatch: fields.dispatch,
      plan_path: fields.planPath,
      source_prompt: fields.sourcePrompt,
      iteration: fields.iteration,
      created_at: now,
      updated_at: now,
    });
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
    events.emitSnapshot();
    const next = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow;
    scheduleTimer(() => {
      enqueueContinuation({ ...next, repo_path: task.repo_path });
    });
  }

  function setEnqueue(fn: (task: TaskRow & { repo_path: string }) => void): void {
    enqueueContinuation = fn;
  }

  function scheduleRetry(taskId: string, repoPath: string): void {
    scheduleTimer(() => {
      try {
        const row = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as TaskRow | undefined;
        if (!row) return;
        const project = deps.db.prepare('SELECT repo_path FROM projects WHERE id = ?').get(row.project_id) as { repo_path: string } | undefined;
        const repo = project?.repo_path ?? repoPath;
        enqueueContinuation({ ...row, repo_path: repo });
      } catch {
        // Optional: log warning
      }
    });
  }

  function clear(): void {
    for (const timer of continuationTimers) clearTimeout(timer);
    continuationTimers.clear();
  }

  return { scheduleContinuation, scheduleRetry, clear, setEnqueue };
}

export async function maybeContinue(
  deps: ContinuationDeps,
  task: TaskRow & { repo_path: string },
  repoPath: string,
  runId: string,
  result: { contextTokens: number | null },
  usedModel: string,
  getOutput: (runId: string) => string,
  contextWindowFor: (model: string) => Promise<WindowInfo>,
  logEvent: (type: string, fields: EventFields) => void,
): Promise<{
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
} | null> {
  if (!deps.config.autoContinue) return null;
  const planPath = task.plan_path ?? (task.kind === 'plan' ? task.path : extractPlanPath(task.prompt));
  if (!planPath) return null;
  const iteration = task.iteration ?? 1;
  const output = getOutput(runId);
  const reported = reportedProgress(output);
  const marker = reported === null ? fileProgress(repoPath, planPath) : null;
  const derivation = fileDerivation(repoPath, planPath);
  const progress = reported ?? marker ?? derivedPercent(derivation);
  const hasRemainingWork = derivation && derivation.total > 0 && derivation.done < derivation.total;
  if (progress === null) {
    const assumingComplete = !hasRemainingWork;
    const note = assumingComplete
      ? 'no Plan progress report or progress marker; assuming complete'
      : 'no Plan progress report or progress marker; file derives remaining work — continuing';
    const payload: Record<string, unknown> = {
      planPath,
      iteration,
      note,
      assumingComplete,
    };
    if (derivation) {
      payload.checked = derivation.done;
      payload.total = derivation.total;
      payload.remaining = derivation.remaining;
      if (derivation.next) payload.nextItem = derivation.next.text;
    }
    logEvent('plan.progressMissing', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      level: 'warn',
      payload,
    });
    if (assumingComplete) return null;
    // progress is null but file derives remaining work → continue with progress=0
    // (will be overridden by next iteration's progress detection)
  }
  const effectiveProgress = progress ?? (hasRemainingWork ? 0 : 100);
  if (effectiveProgress >= 100) {
    logEvent('plan.complete', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      payload: { planPath, iteration, progress: effectiveProgress, planProgress: effectiveProgress },
    });
    return null;
  }
  const nextIteration = iteration + 1;
  if (deps.config.maxIterations > 0 && nextIteration > deps.config.maxIterations) {
    logEvent('plan.capReached', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      level: 'warn',
      payload: { planPath, iteration, progress: effectiveProgress, maxIterations: deps.config.maxIterations },
    });
    return null;
  }
  const windowInfo = await contextWindowFor(usedModel);
  const windowTokens = windowInfo.window;
  const contextTokens = result.contextTokens;
  const contextPercent = contextTokens && windowTokens
    ? Math.round((contextTokens / windowTokens) * 1000) / 10
    : null;
  const fresh = contextPercent !== null && contextPercent > deps.config.contextThresholdPercent;
  const sourcePrompt = task.source_prompt ?? getPromptForTask(task.path);
  const continuedPrompt = deps.config.continueMode === 'delta'
    ? buildContinuePrompt({
      planPath,
      nextItem: derivation?.next?.text ?? null,
      remaining: derivation?.remaining ?? null,
      branch: branchOf(repoPath),
      dirty: summarizeDirty(statusPorcelain(repoPath)),
    })
    : deps.config.continuePrompt;
  return {
    planPath,
    prompt: fresh ? sourcePrompt : continuedPrompt,
    dispatch: fresh ? 'fresh' : 'continue',
    sourcePrompt,
    iteration: nextIteration,
    progress: effectiveProgress,
    fresh,
    contextTokens,
    contextPercent,
    windowTokens,
    contextWindowSource: windowInfo.source,
  };
}