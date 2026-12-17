import type { Database } from 'better-sqlite3';
import PQueue from 'p-queue';
import type { FactoryConfig } from './config.js';
import {
  type ProjectRow,
  type TaskRow,
  type RunRow,
  type EventRow,
  recordEvent,
  listEvents,
  snapshot,
  newId,
  type TaskStatus,
  type RunStatus,
} from './store.js';
import { runOpencode, type AdapterResult } from './adapter.js';
import { substitutePlan } from './presets.js';
import type { PromptPreset } from './presets.js';
import { createLogger } from './logger.js';
import { emit, on, type FactoryEvents } from './events.js';

const log = createLogger('runner');

export interface RunnerDependencies {
  db: Database;
  config: FactoryConfig;
  presets: PromptPreset[];
  getPromptForTask: (task: TaskRow, project: ProjectRow) => string;
}

export function getPromptForTask(task: TaskRow): string {
  if (task.kind === 'prompt') return task.prompt ?? '';
  return [
    `Complete the plan file ${task.path} in this repository.`,
    'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
    "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
    'Update the plan file as you go; mark it complete when nothing remains.',
  ].join(' ');
}

export function createRunner(deps: RunnerDependencies) {
  const outputs = new Map<string, string>();
  const queue = new PQueue({ concurrency: 1, autoStart: true });
  let runningChild: AdapterChild | null = null;
  let runningTaskId: string | null = null;
  let runningRunId: string | null = null;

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
    const project = deps.db.prepare('SELECT * FROM projects WHERE id = ?').get(task.project_id) as unknown as ProjectRow;
    const runId = newId();
    const startedAt = Date.now();
    runningTaskId = task.id;
    runningRunId = runId;
    deps.db.prepare("INSERT INTO runs (id, task_id, project_id, status, started_at) VALUES (?, ?, ?, 'running', ?)")
      .run(runId, task.id, task.project_id, startedAt);
    deps.db.prepare("UPDATE tasks SET status = 'running', error = NULL, updated_at = ? WHERE id = ?").run(startedAt, task.id);
    recordEvent(deps.db, 'run.started', {
      projectId: task.project_id,
      taskId: task.id,
      runId,
      payload: {
        kind: task.kind,
        plan: task.path,
        dispatch: task.dispatch,
        sessionId: project.session_id,
      },
    }, deps.config.eventRetention);
    emit('run:started', { runId, taskId: task.id, projectId: task.project_id });
    emit('snapshot', snapshot(deps.db, deps.config.model));

    const prompt = deps.getPromptForTask(task, project);

    const child = runOpencode(deps.config, task.repo_path, prompt, project.session_id, task.dispatch, {
      onOutput: (text) => appendOutput(runId, text),
      onActivity: () => {},
      onSessionId: (id) => {},
      onSpawn: (pid) => {
        deps.db.prepare('UPDATE runs SET pid = ? WHERE id = ?').run(pid, runId);
        emit('snapshot', snapshot(deps.db, deps.config.model));
      },
    });
    runningChild = child;

    // Handle completion in background
    child.promise.then((result) => {
      runningChild = null;
      runningTaskId = null;
      runningRunId = null;
      const failed = result.timedOut || result.exitCode !== 0;
      const endedAt = Date.now();
      deps.db.prepare(`UPDATE runs SET status = ?, session_id = ?, error = ?, output = ?, ended_at = ? WHERE id = ?`)
        .run(failed ? 'failed' : 'done', result.sessionId, result.error, getOutput(runId), endedAt, runId);
      deps.db.prepare('UPDATE tasks SET status = ?, error = ?, updated_at = ? WHERE id = ?')
        .run(failed ? 'failed' : 'done', result.error, endedAt, task.id);
      if (result.sessionId && result.sessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
      }
      recordEvent(deps.db, failed ? 'run.failed' : 'run.done', {
        projectId: task.project_id,
        taskId: task.id,
        runId,
        level: failed ? 'error' : 'info',
        payload: { error: result.error, sessionId: result.sessionId, durationMs: endedAt - startedAt },
      }, deps.config.eventRetention);
      emit(failed ? 'run:failed' : 'run:done', { runId, taskId: task.id, sessionId: result.sessionId, error: result.error, durationMs: endedAt - startedAt });
      outputs.delete(runId);
      emit('snapshot', snapshot(deps.db, deps.config.model));
    }).catch((err) => {
      runningChild = null;
      log.error('[runTask] child promise rejected: %s', err);
      const endedAt = Date.now();
      deps.db.prepare(`UPDATE runs SET status = 'failed', error = ?, output = ?, ended_at = ? WHERE id = ?`)
        .run(err.message, getOutput(runId), endedAt, runId);
      deps.db.prepare("UPDATE tasks SET status = 'failed', error = ?, updated_at = ? WHERE id = ?")
        .run(err.message, endedAt, task.id);
      emit('snapshot', snapshot(deps.db, deps.config.model));
    });

    // Return immediately - the queue will process the next task when this one completes
    // (since concurrency is 1, the queue waits for the promise to settle)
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
    if (runningChild && runningTaskId && runningRunId) {
      log.info('[shutdown] killing running child pid=%d task=%s', runningChild.pid, runningTaskId);
      // Mark task as failed immediately
      const endedAt = Date.now();
      deps.db.prepare("UPDATE runs SET status = 'failed', error = 'killed on shutdown', ended_at = ? WHERE id = ?")
        .run(endedAt, runningRunId);
      deps.db.prepare("UPDATE tasks SET status = 'failed', error = 'killed on shutdown', updated_at = ? WHERE id = ?")
        .run(endedAt, runningTaskId);
      emit('snapshot', snapshot(deps.db, deps.config.model));

      runningChild.kill('SIGTERM');
      setTimeout(() => {
        if (runningChild) runningChild.kill('SIGKILL');
      }, 1_000);
      // Wait for the child to exit (with timeout)
      try {
        await Promise.race([
          runningChild.promise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('shutdown timeout')), 5_000)),
        ]);
      } catch {
        log.warn('[shutdown] child promise did not resolve cleanly');
      }
    }
    await queue.onIdle();
  }

  return {
    enqueue,
    healOnStartup,
    shutdown,
    getOutput,
    queue,
  };
}

export function addTask(
  deps: RunnerDependencies,
  projectId: string,
  fields: {
    kind: 'plan' | 'prompt';
    path?: string | null;
    prompt?: string | null;
    dispatch: 'continue' | 'fresh' | 'fork';
  },
): TaskRow {
  const project = deps.db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as unknown as ProjectRow | undefined;
  if (!project) throw new Error('project not found');
  const id = newId();
  const now = Date.now();
  deps.db.prepare(`INSERT INTO tasks (id, project_id, kind, path, prompt, dispatch, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`).run(
    id, projectId, fields.kind, fields.path ?? null, fields.prompt ?? null, fields.dispatch, now, now,
  );
  recordEvent(deps.db, 'task.queued', {
    projectId,
    taskId: id,
    payload: {
      kind: fields.kind,
      path: fields.path ?? null,
      prompt: fields.prompt ?? null,
      dispatch: fields.dispatch,
    },
  }, deps.config.eventRetention);
  emit('task:queued', { taskId: id, projectId, kind: fields.kind });
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as unknown as TaskRow;
}

export function retryTask(deps: RunnerDependencies, taskId: string): boolean {
  const task = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as unknown as TaskRow | undefined;
  if (!task || task.status !== 'failed') throw new Error('only a failed task can be retried');
  deps.db.prepare("UPDATE tasks SET status = 'pending', error = NULL, updated_at = ? WHERE id = ?")
    .run(Date.now(), task.id);
  recordEvent(deps.db, 'task.retried', { projectId: task.project_id, taskId: task.id }, deps.config.eventRetention);
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return true;
}

export function setDispatch(deps: RunnerDependencies, taskId: string, dispatch: 'continue' | 'fresh' | 'fork'): void {
  const task = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as unknown as TaskRow | undefined;
  if (!task) throw new Error('task not found');
  deps.db.prepare('UPDATE tasks SET dispatch = ?, updated_at = ? WHERE id = ?')
    .run(dispatch, Date.now(), task.id);
  emit('snapshot', snapshot(deps.db, deps.config.model));
}

export function removeTask(deps: RunnerDependencies, taskId: string): boolean {
  const task = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as unknown as TaskRow | undefined;
  if (!task) throw new Error('task not found');
  if (task.status === 'running') throw new Error('cannot remove a running task');
  deps.db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
  recordEvent(deps.db, 'task.removed', {
    projectId: task.project_id,
    taskId: task.id,
    payload: { kind: task.kind, path: task.path, prompt: task.prompt },
  }, deps.config.eventRetention);
  emit('snapshot', snapshot(deps.db, deps.config.model));
  return true;
}

export function getPromptPreview(deps: RunnerDependencies, taskId: string): string {
  const task = deps.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as unknown as TaskRow | undefined;
  if (!task) throw new Error('task not found');
  const project = deps.db.prepare('SELECT * FROM projects WHERE id = ?').get(task.project_id) as unknown as ProjectRow;
  return deps.getPromptForTask(task, project);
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