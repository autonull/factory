import { createHash } from 'node:crypto';
import { and, desc, eq, ne } from 'drizzle-orm';
import { ulid } from 'ulid';
import { TERMINAL_EXEC_STATUSES } from '@factory/shared';
import type { DispatchKind, ExecTemplate, Execution } from '@factory/shared';
import { env } from '../config';
import { db } from '../db/client';
import * as t from '../db/schema';
import { loadExecution, loadModel, loadProject, loadTurn, patchProject, patchTurn } from '../db/queries';
import { errorMessage } from '../errors';
import { queueOutput, flushOutput } from '../events/coalesce';
import { eventLog } from '../events/log';
import { headSha } from '../git/ops';
import { selector } from '../models/selector';
import { buildPrompt } from '../prompts/build';
import { kick } from '../runtime';
import { blockTask, insertIntervention } from '../orchestration/handlers/shared';
import { clearLaneSession, laneSessionOf, recordExecutionSession, resolveDispatch } from '../sessions/service';
import { raceWithTimeout } from '../system/timer';
import { log } from '../system/logger';
import { createCliAdapter } from './adapter';
import { endLog, openLogFile, writeLogChunk, type LogWriter } from './log';

const active = new Map<string, AbortController>();
const pending = new Map<string, Promise<void>>();
let adapter = createCliAdapter();

export function setAdapter(next: typeof adapter) {
  adapter = next;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
/**
 * Terminal bookkeeping shared by the adapter-completion and fail paths:
 * status row, slot/active cleanup (guaranteed even when the update
 * throws), model health reporting, finished event, kick. Only fields
 * present in `result` are stamped; the event payload mirrors them.
 */
function finishExecution(
  executionId: string,
  result: {
    status: 'completed' | 'failed' | 'stopped' | 'crashed';
    exitCode?: number | null;
    error?: string | null;
    durationMs?: number;
    outputRef?: string | null;
    headSha?: string | null;
    modelId?: string;
    projectId?: string;
    turnId?: string;
    opencodeSessionId?: string;
    usage?: Execution['meta']['usage'];
    contextTokens?: number;
  },
) {
  const row = loadExecution(executionId);
  const projectId = result.projectId ?? row?.projectId;
  const turnId = result.turnId ?? row?.turnId;
  try {
    // Merge usage into existing meta (commits etc. are stamped elsewhere).
    const metaPatch = (result.usage || result.contextTokens !== undefined)
      ? {
        ...(row?.meta ?? {}),
        ...(result.usage ? { usage: result.usage } : {}),
        ...(result.contextTokens !== undefined ? { contextTokens: result.contextTokens } : {}),
      }
      : undefined;
    db.update(t.executions).set({
      status: result.status,
      error: result.error ?? null,
      endedAt: new Date(),
      ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
      ...(result.durationMs !== undefined ? { durationMs: result.durationMs } : {}),
      ...(result.outputRef !== undefined ? { outputRef: result.outputRef } : {}),
      ...(result.headSha !== undefined ? { headSha: result.headSha } : {}),
      ...(result.opencodeSessionId ? { opencodeSessionId: result.opencodeSessionId } : {}),
      ...(metaPatch ? { meta: metaPatch } : {}),
    }).where(eq(t.executions.id, executionId)).run();
  } finally {
    // Slot/active cleanup must happen even if the status update failed
    // (e.g. DB error): a leaked slot stalls the provider queue forever.
    active.delete(executionId);
    try {
      selector.releaseForExecution(executionId);
    } catch {
      // Startup recomputation repairs any drift.
    }
  }
  if (result.modelId) {
    if (result.status === 'failed' || result.status === 'crashed') {
      selector.reportFailure(result.modelId, result.error ?? 'execution failed');
    } else if (result.status === 'completed') {
      selector.reportSuccess(result.modelId);
    }
  }
  if (projectId) {
    eventLog.append({
      projectId,
      executionId,
      type: 'execution.finished',
      payload: {
        status: result.status,
        ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
        ...(result.error ? { error: result.error } : {}),
        ...(result.opencodeSessionId ? { sessionID: result.opencodeSessionId } : {}),
        ...(result.contextTokens !== undefined ? { contextTokens: result.contextTokens } : {}),
      },
    });
  }
  const fields = {
    ...(projectId ? { projectId } : {}),
    ...(turnId ? { turnId } : {}),
    executionId,
    status: result.status,
    ...(result.durationMs !== undefined ? { durationMs: result.durationMs } : {}),
    ...(result.error ? { error: result.error } : {}),
  };
  if (result.status === 'completed' || result.status === 'stopped') log.info('execution finished', fields);
  else log.warn('execution finished', fields);
  kick();
}

interface CreateExecutionInput {
  projectId: string;
  turnId: string;
  modelId: string;
  providerId: string;
  agent?: string | null;
  template: ExecTemplate;
  baseSha?: string | null;
  reviewOfExecutionId?: string | null;
  streamingEnabled?: boolean;
  /** Creator-pinned dispatch (fork-for-review); wins over task dispatch. */
  dispatchOverride?: DispatchKind;
}

export const executions = {
  async create(input: CreateExecutionInput) {
    return db.transaction((tx) => {
      const id = ulid();
      const row = tx.insert(t.executions).values({
        id,
        projectId: input.projectId,
        turnId: input.turnId,
        modelId: input.modelId,
        providerId: input.providerId,
        agent: input.agent ?? null,
        template: input.template,
        baseSha: input.baseSha ?? null,
        reviewOfExecutionId: input.reviewOfExecutionId ?? null,
        streamingEnabled: input.streamingEnabled ?? true,
        ...(input.dispatchOverride ? { meta: { dispatchOverride: input.dispatchOverride } } : {}),
        status: 'starting',
      }).returning().all()[0];
      if (!row) throw new Error('execution insert returned no row');
      tx.update(t.projects)
        .set({ currentExecutionId: id, updatedAt: new Date() })
        .where(eq(t.projects.id, input.projectId))
        .run();
      tx.update(t.turns)
        .set({ currentExecutionId: id, status: 'active', updatedAt: new Date() })
        .where(eq(t.turns.id, input.turnId))
        .run();
      return row as Execution;
    });
  },

  /** create() from a selector reservation: a failed insert gives the
   * reserved provider slot back instead of leaking it. */
  async createReserved(
    selection: { modelId: string; providerId: string },
    input: Omit<CreateExecutionInput, 'modelId' | 'providerId'>,
  ) {
    try {
      return await executions.create({
        ...input, modelId: selection.modelId, providerId: selection.providerId,
      });
    } catch (error) {
      selector.releaseReservation(selection.providerId);
      throw error;
    }
  },

  async start(executionId: string) {
    const execution = loadExecution(executionId);
    if (!execution) return;
    // Re-entry guard: a second start() (e.g. beginReview handing back
    // an already-active review) would re-spawn the agent and orphan
    // the first AbortController, which stop() could no longer reach.
    // Status flips to 'running' and pending is set synchronously
    // below, before the first await, so this check is race-free.
    if (execution.status !== 'starting' || pending.has(executionId)) return;
    const project = loadProject(execution.projectId);
    const task = loadTurn(execution.turnId);
    const model = loadModel(execution.modelId);
    if (!project || !model) {
      await executions.fail(executionId, 'missing project or model');
      return;
    }

    // Resolve the session dispatch at start time (`.8` S2): the
    // lane pointer may have moved since the turn was queued. `-s`
    // silently creates an absent id (S0), so a Continue/Fork against
    // a vanished session is guarded explicitly when the adapter can
    // probe — classified `session_missing`, never a silent Fresh.
    const resolved = resolveDispatch({
      requested: execution.meta.dispatchOverride ?? task?.meta.dispatch,
      session: laneSessionOf(project),
      modelIdentifier: model.identifier,
      allowModelChangeInSession: env.FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION,
    });
    if (resolved.sessionId && adapter.capabilities?.sessionContinue && adapter.sessionExists) {
      const exists = await adapter.sessionExists(project.repoPath, resolved.sessionId)
        .catch(() => true);
      if (!exists) {
        const missingId = resolved.sessionId;
        await executions.fail(
          executionId,
          `session_missing: session ${missingId} no longer exists in the tool store`,
        );
        clearLaneSession(project.id, { orphan: true });
        const fresh = loadProject(project.id) ?? project;
        if (task) {
          await blockTask(fresh, task.id, 'session_missing', {
            sessionId: missingId,
            remedy: 'queue a Fresh turn (seeded from the plan file) after resolving this intervention',
          }, fresh.state);
        }
        return;
      }
    }

    let prompt: string;
    try {
      prompt = buildPrompt({
        project,
        task: task ?? null,
        execution,
        session: { dispatch: resolved.dispatch, sessionId: resolved.sessionId },
      });
    } catch (error) {
      await executions.fail(executionId, `prompt: ${errorMessage(error)}`);
      return;
    }

    const controller = new AbortController();
    active.set(executionId, controller);

    const previous = db.select({ id: t.executions.id }).from(t.executions)
      .where(and(eq(t.executions.projectId, execution.projectId), ne(t.executions.id, executionId)))
      .orderBy(desc(t.executions.startedAt))
      .get();
    db.update(t.executions)
      .set({
        status: 'running',
        promptDigest: sha256(prompt),
        startedAt: new Date(),
        meta: {
          ...execution.meta,
          dispatch: resolved.dispatch,
          ...(resolved.sessionId ? { requestedSessionId: resolved.sessionId } : {}),
          ...(previous ? { continuesExecutionId: previous.id } : {}),
          ...((() => {
            const flavor = execution.template === 'review'
              ? 'review' as const
              : execution.template === 'continue' && task?.meta.review?.outcome === 'changes_requested'
                ? 'feedback' as const
                : task?.meta.flavor;
            return flavor ? { flavor } : {};
          })()),
        },
      })
      .where(eq(t.executions.id, executionId))
      .run();
    eventLog.append({
      projectId: execution.projectId,
      executionId,
      type: 'execution.started',
      payload: { template: execution.template, model: model.identifier, agent: execution.agent },
    });
    log.info('execution started', {
      projectId: execution.projectId,
      ...(execution.turnId ? { turnId: execution.turnId } : {}),
      executionId,
      template: execution.template,
      model: model.identifier,
      ...(execution.agent ? { agent: execution.agent } : {}),
    });

    const outputLog = openLogFile(executionId);
    const logLimit = env.MAX_LOG_MB_PER_EXECUTION * 1024 * 1024;
    let logState: LogWriter = { bytes: 0, truncated: false };

    // A synchronously-throwing adapter must take the same fail path
    // as an async rejection — callers fire-and-forget start(), and an
    // unhandled rejection would terminate the process.
    let runPromise: ReturnType<typeof adapter.run>;
    try {
      runPromise = adapter.run({
        prompt,
        model: model.identifier,
        agent: execution.agent,
        session: resolved.dispatch === 'fresh' || !resolved.sessionId
          ? undefined
          : { id: resolved.sessionId, fork: resolved.dispatch === 'fork' },
        cwd: project.repoPath,
        env: project.config.env,
        timeoutMs: project.config.executionTimeoutMs,
        signal: controller.signal,
        onSpawn: (pid) => {
          db.update(t.executions).set({ pid }).where(eq(t.executions.id, executionId)).run();
        },
        onEvent: (event) => {
          if (event.kind !== 'stdout' && event.kind !== 'stderr') return;
          const chunk = String(event.data);
          logState = writeLogChunk(outputLog.stream, chunk, logState, logLimit);
          if (execution.streamingEnabled && project.config.streamingEnabled) {
            queueOutput(execution.projectId, executionId, chunk);
          }
        },
      });
    } catch (error) {
      runPromise = Promise.reject(error);
    }
    const completion = runPromise.then(async (result) => {
      flushOutput(executionId);
      const status = result.status === 'completed' ? 'completed'
        : result.status === 'stopped' ? 'stopped'
        : result.status === 'timeout' ? 'crashed' : 'failed';
      await endLog(outputLog.stream);
      finishExecution(executionId, {
        status,
        exitCode: result.exitCode,
        error: result.error ?? null,
        headSha: headSha(project.repoPath),
        durationMs: result.durationMs,
        outputRef: outputLog.path,
        modelId: execution.modelId,
        projectId: execution.projectId,
        opencodeSessionId: result.sessionID,
        usage: result.usage,
        contextTokens: result.contextTokens,
      });
      // Stamp the lane thread + gauge (`.8` S2). Best-effort: the
      // execution is already terminal; a failed stamp must not
      // resurrect it — surface as a warn event instead.
      try {
        recordExecutionSession(execution.projectId, {
          dispatch: resolved.dispatch,
          sessionID: result.sessionID,
          requestedSessionId: resolved.sessionId,
          modelIdentifier: model.identifier,
          contextTokens: result.contextTokens,
        });
      } catch (error) {
        eventLog.append({
          projectId: execution.projectId,
          executionId,
          type: 'session.record_failed',
          level: 'warn',
          payload: { error: errorMessage(error) },
        });
      }
    }).catch(async (error) => {
      await endLog(outputLog.stream);
      await executions.fail(executionId, errorMessage(error));
    }).finally(() => {
      pending.delete(executionId);
    });
    pending.set(executionId, completion);
    await completion;
  },

  async fail(executionId: string, message: string) {
    try {
      const execution = loadExecution(executionId);
      const project = execution ? loadProject(execution.projectId) : null;
      finishExecution(executionId, {
        status: 'failed',
        error: message,
        ...(project ? { headSha: headSha(project.repoPath) } : {}),
        projectId: execution?.projectId,
      });
    } catch {
      // finishExecution releases the slot/active entry in its finally
      // even when the status update throws; boot-time recomputation
      // repairs the row. fail() must never reject: start() callers
      // are fire-and-forget, and an unhandled rejection kills the
      // process.
    }
  },

  async stop(executionId: string, reason: string) {
    active.get(executionId)?.abort(reason);
    // Wait for the adapter promise (bounded): the abort escalates to SIGKILL
    // after a grace period, and returning early would let a new execution
    // start in the same worktree while the old agent is still alive.
    const running = pending.get(executionId);
    if (running) {
      const settled = await raceWithTimeout(running, 7_000);
      if (!settled) {
        // Still alive past SIGKILL grace (wedged pipe, D-state): do NOT
        // mark stopped or release the slot — the late completion handler
        // does that when the adapter finally settles. Block the lane so
        // nothing new dispatches into the same worktree meanwhile.
        const execution = loadExecution(executionId);
        eventLog.append({
          projectId: execution?.projectId,
          executionId,
          type: 'execution.stop_timeout',
          level: 'warn',
          payload: { reason },
        });
        if (execution) {
          if (execution.turnId) {
            patchTurn(execution.turnId, { status: 'blocked' });
          }
          patchProject(execution.projectId, {
            state: 'blocked',
            lastError: 'previous execution did not stop within the grace period',
          });
          insertIntervention({
            projectId: execution.projectId,
            turnId: execution.turnId,
            executionId,
            reason: 'execution_stop_timeout',
            details: { message: reason },
          });
        }
        return;
      }
    }
    // The completion handler may already have finished this execution
    // (completed/failed/stopped) while we waited: never overwrite a
    // terminal status. finishExecution owns slot release, event and kick.
    const execution = loadExecution(executionId);
    if (!execution || TERMINAL_EXEC_STATUSES.includes(execution.status)) {
      active.delete(executionId);
      return;
    }
    finishExecution(executionId, {
      status: 'stopped',
      error: reason,
      projectId: execution.projectId,
    });
  },

  async stopAll(reason: string) {
    const running = [...pending.values()];
    for (const controller of active.values()) controller.abort(reason);
    if (running.length === 0) return;
    await raceWithTimeout(Promise.allSettled(running), 10_000);
  },

};
