import { type TaskRow, type ProjectRow, requireProject, newId } from './store.js';
import { getPromptForTask } from './plan.js';
import { capOutput } from './bytes.js';
import { createLogger } from './logger.js';
import type { RunnerContext } from './runner-types.js';
import { setTaskStatus } from './task-state.js';
import { runAttempts } from './run-attempts.js';
import { concludeRun } from './conclude-run.js';
import { finalizeRun } from './finalize-run.js';

const log = createLogger('runner');

export function sleep(ctx: RunnerContext, ms: number): Promise<void> {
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

export async function waitForModel(ctx: RunnerContext, task: TaskRow): Promise<boolean> {
  const announced = new Set<string>();
  for (;;) {
    if (ctx.shuttingDown) return false;
    const row = ctx.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id) as
      { status: string } | undefined;
    if (!row || row.status !== 'queued') return false;
    const project = requireProject(ctx.db, task.project_id);
    const choice = ctx.modelRegistry.nextModel(project.model, new Set());
    if (choice.model) return true;
    const reason = choice.waitingFor
      ? `waiting for model ${choice.waitingFor} (cooling)`
      : 'no model enabled';
    if (!announced.has(reason)) {
      announced.add(reason);
      ctx.logEvent('model.wait', {
        projectId: task.project_id,
        taskId: task.id,
        level: 'warn',
        payload: { reason, model: choice.waitingFor, waitMs: choice.waitMs || null, until: choice.until },
      });
    }
    await sleep(ctx, Math.min(Math.max(choice.waitMs, 250), 1_000));
  }
}

export async function prepareNextTask(ctx: RunnerContext): Promise<void> {
  if (ctx.shuttingDown) return;
  const nextTask = ctx.db.prepare(`
    SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE t.status = 'queued'
    ORDER BY t.priority, t.created_at
    LIMIT 1
  `).get() as (TaskRow & { repo_path: string }) | undefined;
  if (!nextTask) return;
  log.info('[pipeline] preparing next task=%s', nextTask.id);
  await waitForModel(ctx, nextTask);
  log.info('[pipeline] next task=%s ready', nextTask.id);
}

export async function beginRun(
  ctx: RunnerContext,
  task: TaskRow & { repo_path: string },
  project: ProjectRow,
  runId: string,
  startedAt: number,
): Promise<string> {
  ctx.db.prepare("INSERT INTO runs (id, task_id, project_id, status, started_at) VALUES (?, ?, ?, 'running', ?)")
    .run(runId, task.id, task.project_id, startedAt);
  setTaskStatus(ctx.db, task.id, 'running', { from: 'queued', error: null, updatedAt: startedAt });
  ctx.logEvent('run.started', {
    projectId: task.project_id,
    taskId: task.id,
    runId,
    payload: { kind: task.kind, plan: task.path, dispatch: task.dispatch, sessionId: project.session_id },
  });
  ctx.events.emitSnapshot();
  return task.kind === 'prompt' ? (task.prompt ?? '') : getPromptForTask(task.path);
}

export async function runTaskOnce(
  ctx: RunnerContext,
  task: TaskRow & { repo_path: string },
  onRunId: (runId: string) => void,
): Promise<void> {
  log.info('[runTask] starting task=%s project=%s', task.id, task.project_id);
  const fresh = ctx.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id) as { status: string } | undefined;
  if (!fresh || fresh.status !== 'queued') {
    log.info('[runTask] skipping task=%s status=%s', task.id, fresh?.status ?? 'missing');
    return;
  }
  const project = requireProject(ctx.db, task.project_id);
  if (!(await waitForModel(ctx, task))) return;
  const runId = newId();
  onRunId(runId);
  const startedAt = Date.now();
  ctx.runningTaskId = task.id;
  ctx.runningRunId = runId;
  void prepareNextTask(ctx);
  const prompt = await beginRun(ctx, task, project, runId, startedAt);
  const { result, usedModel, sessionId, yielded, lastError, attempted } = await runAttempts(ctx, task, project, runId, prompt);
  await concludeRun(ctx, task, project, runId, startedAt, { result, usedModel, sessionId, yielded, lastError, attempted });
}

export async function runTask(ctx: RunnerContext, task: TaskRow & { repo_path: string }): Promise<void> {
  let activeRunId: string | null = null;
  try {
    await runTaskOnce(ctx, task, (runId) => { activeRunId = runId; });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('[runTask] task=%s failed before completion: %s', task.id, message);
    const endedAt = Date.now();
    const runRow = activeRunId
      ? { id: activeRunId }
      : ctx.db.prepare("SELECT id FROM runs WHERE task_id = ? AND status = 'running' ORDER BY started_at DESC LIMIT 1")
        .get(task.id) as { id: string } | undefined;
    if (runRow) {
      ctx.appendOutput(runRow.id, `\n[run.failed] ${message}\n`);
      ctx.outputBuffer.flush(runRow.id, ctx.db, ctx.config);
      finalizeRun(ctx.db, runRow.id, {
        status: 'failed',
        error: message,
        output: capOutput(ctx.outputBuffer.get(runRow.id), ctx.config.maxOutput),
        endedAt,
      });
    }
    if (ctx.db.prepare('SELECT id FROM tasks WHERE id = ?').get(task.id)) {
      setTaskStatus(ctx.db, task.id, 'failed', { force: true, error: message, updatedAt: endedAt });
    }
    ctx.events.emitSnapshot();
  } finally {
    ctx.runningChild = null;
    ctx.runningTaskId = null;
    ctx.runningRunId = null;
    ctx.stoppingRunId = null;
    if (activeRunId) {
      ctx.outputBuffer.remove(activeRunId);
    }
    ctx.events.emitSnapshot();
  }
}
