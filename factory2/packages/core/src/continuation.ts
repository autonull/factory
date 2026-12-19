import type { FactoryConfig } from './config.js';
import type { Database } from 'better-sqlite3';
import type { TaskRow } from './store.js';
import { newId } from './store.js';
import { type ContextWindowSource } from './models.js';
import { buildContinuePrompt, summarizeDirty } from './prompt.js';
import { extractPlanPath, fileDerivation, fileProgress, derivedPercent, reportedProgress } from './plan.js';
import { branchOf, statusPorcelain } from './git.js';
import { recordEvent, type EventFields } from './store.js';
import { emit } from './events.js';

const PROGRESS_REPORT_RULE = 'End your reply with one line: `Plan progress: <N>%` (estimated percentage of the plan completed so far).';

export interface ContinuationDeps {
  db: Database;
  config: FactoryConfig;
}

type WindowSource = ContextWindowSource | 'fallback';
interface WindowInfo { window: number; source: WindowSource }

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

function makeLogEvent(deps: ContinuationDeps) {
  return function logEvent(type: string, fields: EventFields = {}): void {
    const entry = recordEvent(deps.db, type, fields, deps.config.eventRetention);
    emit('event', entry);
  };
}

export function createContinuationScheduler(deps: ContinuationDeps): ContinuationScheduler {
  const continuationTimers = new Set<ReturnType<typeof setTimeout>>();
  let enqueueContinuation: (task: TaskRow & { repo_path: string }) => void = () => {};
  const logEvent = makeLogEvent(deps);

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
    emit('snapshot', { projects: [], tasks: [], runs: [], model: '', models: [] });
    const next = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow;
    const timer = setTimeout(() => {
      continuationTimers.delete(timer);
      enqueueContinuation({ ...next, repo_path: task.repo_path });
    }, deps.config.continueGapMs);
    timer.unref?.();
    continuationTimers.add(timer);
  }

  function setEnqueue(fn: (task: TaskRow & { repo_path: string }) => void): void {
    enqueueContinuation = fn;
  }

  function scheduleRetry(taskId: string, repoPath: string): void {
    const timer = setTimeout(() => {
      continuationTimers.delete(timer);
      try {
        const row = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as TaskRow | undefined;
        if (!row) return;
        const project = deps.db.prepare('SELECT repo_path FROM projects WHERE id = ?').get(row.project_id) as { repo_path: string } | undefined;
        const repo = project?.repo_path ?? repoPath;
        enqueueContinuation({ ...row, repo_path: repo });
      } catch {
        // Optional: log warning
      }
    }, deps.config.continueGapMs);
    timer.unref?.();
    continuationTimers.add(timer);
  }

  function clear(): void {
    for (const timer of continuationTimers) clearTimeout(timer);
    continuationTimers.clear();
  }

  return { scheduleContinuation, scheduleRetry, clear, setEnqueue };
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
    return null;
  }
  if (progress >= 100) {
    logEvent('plan.complete', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      payload: { planPath, iteration, progress, planProgress: progress },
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
      payload: { planPath, iteration, progress, maxIterations: deps.config.maxIterations },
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
  return {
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
  };
}