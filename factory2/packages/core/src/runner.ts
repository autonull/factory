import type { Database } from 'better-sqlite3';
import PQueue from 'p-queue';
import type { FactoryConfig } from './config.js';
import {
  type ProjectRow,
  type TaskRow,
  type RunRow,
  recordEvent,
  listEvents,
  snapshot,
  newId,
} from './store.js';
import { runOpencode } from './adapter.js';
import type { PromptPreset } from './presets.js';
import { createLogger } from './logger.js';
import { emit } from './events.js';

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
  let stoppingRunId: string | null = null;
  const cooldown = new Map<string, number>();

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
    const models = [...new Set([project.model, deps.config.model, ...deps.config.fallbackModels]
      .filter((m): m is string => Boolean(m)))];
    const candidates = models.filter((m) => (cooldown.get(m) ?? 0) <= Date.now());
    if (candidates.length === 0) candidates.push(...models);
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
          onActivity: () => {},
          onSessionId: () => {},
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
          const entry = recordEvent(deps.db, 'run.fallback', {
            projectId: task.project_id,
            taskId: task.id,
            runId,
            level: 'warn',
            payload: { from: model, to: next, error: attempt.error },
          }, deps.config.eventRetention);
          emit('event', entry);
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
        recordEvent(deps.db, failed ? 'run.failed' : 'run.done', {
          projectId: task.project_id,
          taskId: task.id,
          runId,
          level: failed ? 'error' : 'info',
          payload: { error: result.error, sessionId: result.sessionId, model: usedModel, durationMs: endedAt - startedAt },
        }, deps.config.eventRetention);
        emit(failed ? 'run:failed' : 'run:done', { runId, taskId: task.id, sessionId: result.sessionId, error: result.error, durationMs: endedAt - startedAt });
      }
      if (result.sessionId && result.sessionId !== project.session_id) {
        deps.db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(result.sessionId, project.id);
      }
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
    recordEvent(deps.db, 'run.stopped', {
      projectId: row?.project_id ?? null,
      taskId,
      runId,
      payload: { durationMs },
    }, deps.config.eventRetention);
    emit('run:stopped', { runId, taskId, durationMs });
    emit('snapshot', snapshot(deps.db, deps.config.model));
    return true;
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
  if (!task || (task.status !== 'failed' && task.status !== 'stopped')) throw new Error('only a failed or stopped task can be retried');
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