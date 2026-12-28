import type { TaskRow } from './store.js';
import type { ProjectRow } from './store.js';
import type { AdapterChild } from './adapter.js';
import type { RunnerContext } from './runner-types.js';
import { createLogger } from './logger.js';

const log = createLogger('run-attempts');

/** Run the model-selection + execution loop until the run completes, yields, or is stopped. */
export async function runAttempts(
  ctx: RunnerContext,
  task: TaskRow & { repo_path: string },
  project: ProjectRow,
  runId: string,
  prompt: string,
): Promise<{
  result: Awaited<AdapterChild['promise']> | null;
  usedModel: string | null;
  sessionId: string | null;
  yielded: boolean;
  lastError: string | null;
  attempted: string[];
}> {
  const {
    db, config, events, logEvent, modelRegistry, contextWindowResolver, requireProject: reqProject,
    runOpencode, emit, otherQueuedCount, shouldYieldTask, appendOutput, sleep,
  } = ctx;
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
    const otherQueued = otherQueuedCount(db, task.id, {
      projectId: task.project_id,
      planPath: task.plan_path,
    });
    if (shouldYieldTask(elapsed, config.maxRunTimeMs, otherQueued)) {
      log.info('[yield] task=%s yielding after %dms, %d other queued', task.id, elapsed, otherQueued);
      appendOutput(runId, `\n[yield] yielding after ${Math.round(elapsed / 1000)}s to allow other tasks to run\n`);
      const target = ctx.runningChild;
      target?.kill('SIGTERM');
      setTimeout(() => { target?.kill('SIGKILL'); }, 2_000).unref();
      yielded = true;
      return true;
    }
    return false;
  }
  for (;;) {
    if (await checkYield()) return { result, usedModel, sessionId, yielded: true, lastError, attempted: [...attempted] };
    if (ctx.stoppingRunId === runId || ctx.shuttingDown) return { result, usedModel, sessionId, yielded: false, lastError, attempted: [...attempted] };
    const freshProject = reqProject(db, task.project_id);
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
    db.prepare('UPDATE runs SET model = ? WHERE id = ?').run(model, runId);
    events.emitSnapshot();
    const effectiveSession = task.dispatch !== 'fresh' && sessionId ? sessionId : '(new)';
    appendOutput(runId, `\n[run.started] model=${model} dispatch=${task.dispatch} session=${effectiveSession}\n`);
    const child = runOpencode(config, model, task.repo_path, prompt, sessionId, task.dispatch, {
      onOutput: (text) => appendOutput(runId, text),
      onSpawn: (pid) => {
        db.prepare('UPDATE runs SET pid = ? WHERE id = ?').run(pid, runId);
        events.emitSnapshot();
      },
      onContext: async (tokens) => {
        db.prepare('UPDATE runs SET context_tokens = ? WHERE id = ?').run(tokens, runId);
        const info = await contextWindowResolver.contextWindowFor(model);
        emit('context', { runId, contextTokens: tokens, contextWindow: info.window, source: info.source });
      },
    });
    ctx.runningChild = child;
    const yieldPollMs = Math.max(10, Math.min(5_000, Math.floor(config.maxRunTimeMs / 10)));
    const yieldTimer = setInterval(() => { void checkYield(); }, yieldPollMs);
    yieldTimer.unref?.();
    const attempt = await child.promise;
    clearInterval(yieldTimer);
    ctx.runningChild = null;
    result = attempt;
    if (ctx.stoppingRunId === runId) return { result, usedModel, sessionId, yielded: false, lastError, attempted: [...attempted] };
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
        payload: { from: model, to: target, waiting: !next.model, error: attempt.error, cooldownMs: config.cooldownMs },
      });
    }
  }
}
