import { createHash } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { ExecTemplate, Execution } from '@factory/shared';
import { env, paths } from '../config';
import { db } from '../db/client';
import * as t from '../db/schema';
import { loadExecution, loadModel, loadProject, loadTask } from '../db/queries';
import { queueOutput, flushOutput } from '../events/coalesce';
import { eventLog } from '../events/log';
import { headSha } from '../git/ops';
import { selector } from '../models/selector';
import { buildPrompt } from '../prompts/build';
import { kick } from '../runtime';
import { createCliAdapter } from './adapter';
import { writeLogChunk, type LogWriter } from './log';

const active = new Map<string, AbortController>();
const pending = new Map<string, Promise<void>>();
let adapter = createCliAdapter();

export function setAdapter(next: typeof adapter) {
  adapter = next;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

interface LogFile {
  path: string;
  stream: WriteStream;
}

function openLogFile(executionId: string): LogFile {
  const path = join(paths.logs, `${executionId}.log`);
  const stream = createWriteStream(path, { flags: 'a' });
  // A full disk must not take the factory down with an unhandled stream
  // 'error' event mid-run: losing the tail of one log beats losing the
  // process (and every other lane's in-flight state).
  stream.on('error', (error) => {
    console.error({ err: error, executionId }, 'execution log stream error — output continues to dashboard only');
  });
  return { path, stream };
}

function endLog(stream: WriteStream): Promise<void> {
  return new Promise((resolve) => {
    if (stream.closed) resolve();
    else stream.end(resolve);
  });
}

export interface CreateExecutionInput {
  projectId: string;
  taskId: string;
  modelId: string;
  providerId: string;
  template: ExecTemplate;
  baseSha?: string | null;
  reviewOfExecutionId?: string | null;
  streamingEnabled?: boolean;
}

export const executions = {
  async create(input: CreateExecutionInput) {
    return db.transaction((tx) => {
      const id = ulid();
      const row = tx.insert(t.executions).values({
        id,
        projectId: input.projectId,
        taskId: input.taskId,
        modelId: input.modelId,
        providerId: input.providerId,
        template: input.template,
        baseSha: input.baseSha ?? null,
        reviewOfExecutionId: input.reviewOfExecutionId ?? null,
        streamingEnabled: input.streamingEnabled ?? true,
        status: 'starting',
      }).returning().all()[0];
      if (!row) throw new Error('execution insert returned no row');
      tx.update(t.projects)
        .set({ currentExecutionId: id, updatedAt: new Date() })
        .where(eq(t.projects.id, input.projectId))
        .run();
      tx.update(t.tasks)
        .set({ currentExecutionId: id, status: 'active', updatedAt: new Date() })
        .where(eq(t.tasks.id, input.taskId))
        .run();
      return row as Execution;
    });
  },

  async start(executionId: string) {
    const execution = loadExecution(executionId);
    if (!execution) return;
    const project = loadProject(execution.projectId);
    const task = loadTask(execution.taskId);
    const model = loadModel(execution.modelId);
    if (!project || !model) {
      await executions.fail(executionId, 'missing project or model');
      return;
    }

    let prompt: string;
    try {
      prompt = buildPrompt({ project, task: task ?? null, execution });
    } catch (error) {
      await executions.fail(executionId, `prompt: ${(error as Error).message}`);
      return;
    }

    const controller = new AbortController();
    active.set(executionId, controller);

    db.update(t.executions)
      .set({ status: 'running', promptDigest: sha256(prompt), startedAt: new Date() })
      .where(eq(t.executions.id, executionId))
      .run();
    eventLog.append({
      projectId: execution.projectId,
      executionId,
      type: 'execution.started',
      payload: { template: execution.template, model: model.identifier },
    });

    const log = openLogFile(executionId);
    const logLimit = env.MAX_LOG_MB_PER_EXECUTION * 1024 * 1024;
    let logState: LogWriter = { bytes: 0, truncated: false };

    const completion = adapter.run({
      prompt,
      model: model.identifier,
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
        logState = writeLogChunk(log.stream, chunk, logState, logLimit);
        if (execution.streamingEnabled && project.config.streamingEnabled) {
          queueOutput(execution.projectId, executionId, chunk);
        }
      },
    }).then(async (result) => {
      flushOutput(executionId);
      const status = result.status === 'completed' ? 'completed'
        : result.status === 'stopped' ? 'stopped'
        : result.status === 'timeout' ? 'crashed' : 'failed';
      await endLog(log.stream);
      db.update(t.executions).set({
        status,
        exitCode: result.exitCode,
        error: result.error ?? null,
        headSha: headSha(project.repoPath),
        endedAt: new Date(),
        durationMs: result.durationMs,
        outputRef: log.path,
      }).where(eq(t.executions.id, executionId)).run();
      active.delete(executionId);
      selector.releaseForExecution(executionId);
      if (status === 'failed' || status === 'crashed') {
        selector.reportFailure(execution.modelId, result.error ?? 'execution failed');
      } else if (status === 'completed') {
        selector.reportSuccess(execution.modelId);
      }
      eventLog.append({
        projectId: execution.projectId,
        executionId,
        type: 'execution.finished',
        payload: { status, exitCode: result.exitCode },
      });
      kick();
    }).catch(async (error: Error) => {
      await endLog(log.stream);
      await executions.fail(executionId, error.message);
    }).finally(() => {
      pending.delete(executionId);
    });
    pending.set(executionId, completion);
    await completion;
  },

  async fail(executionId: string, message: string) {
    const execution = loadExecution(executionId);
    try {
      db.update(t.executions).set({
        status: 'failed',
        error: message,
        endedAt: new Date(),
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
    if (execution) {
      eventLog.append({
        projectId: execution.projectId,
        executionId,
        type: 'execution.finished',
        payload: { status: 'failed', error: message },
      });
    }
    kick();
  },

  async stop(executionId: string, reason: string) {
    active.get(executionId)?.abort(reason);
    // Wait for the adapter promise (bounded): the abort escalates to SIGKILL
    // after a grace period, and returning early would let a new execution
    // start in the same worktree while the old agent is still alive.
    const running = pending.get(executionId);
    if (running) {
      let settled = false;
      void running.catch(() => undefined).then(() => { settled = true; });
      await Promise.race([
        running.catch(() => undefined),
        new Promise<void>((resolve) => {
          setTimeout(resolve, 7_000).unref();
        }),
      ]);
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
          if (execution.taskId) {
            db.update(t.tasks).set({ status: 'blocked', updatedAt: new Date() })
              .where(eq(t.tasks.id, execution.taskId)).run();
          }
          db.update(t.projects).set({
            state: 'blocked',
            lastError: 'previous execution did not stop within the grace period',
            updatedAt: new Date(),
          }).where(eq(t.projects.id, execution.projectId)).run();
          const interventionId = ulid();
          db.insert(t.interventions).values({
            id: interventionId,
            projectId: execution.projectId,
            taskId: execution.taskId,
            executionId,
            reason: 'execution_stop_timeout',
            details: { message: reason },
          }).run();
          eventLog.append({
            projectId: execution.projectId,
            type: 'intervention.created',
            payload: { interventionId, reason: 'execution_stop_timeout' },
          });
        }
        return;
      }
    }
    db.update(t.executions).set({
      status: 'stopped',
      error: reason,
      endedAt: new Date(),
    }).where(eq(t.executions.id, executionId)).run();
    active.delete(executionId);
    selector.releaseForExecution(executionId);
    kick();
  },

  async stopAll(reason: string) {
    const running = [...pending.values()];
    for (const controller of active.values()) controller.abort(reason);
    if (running.length === 0) return;
    await Promise.race([
      Promise.allSettled(running),
      new Promise<void>((resolve) => {
        setTimeout(resolve, 10_000).unref();
      }),
    ]);
  },

  hasActive(): boolean {
    return active.size > 0;
  },
};
