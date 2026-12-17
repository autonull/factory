import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { MODEL } from './config';
import {
  DISPATCHES, db, event as makeEvent, events, newId, snapshot,
  type Dispatch, type EventLevel, type ProjectRow, type RunRow, type TaskRow,
} from './db';
import { emit } from './bus';
import { promptFor, runOutput, tick } from './runner';
import { PROMPT_PRESETS } from './presets';

function record(type: string, fields: {
  projectId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  level?: EventLevel;
  payload?: unknown;
}) {
  const entry = makeEvent(type, fields);
  emit({ type: 'event', event: entry });
  return entry;
}

function broadcastSnapshot() {
  emit({ type: 'snapshot', snapshot: snapshot(MODEL) });
}

function optString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function dispatchParam(value: unknown): Dispatch {
  if (value === undefined || value === null || value === '') return 'continue';
  if (typeof value === 'string' && (DISPATCHES as readonly string[]).includes(value)) {
    return value as Dispatch;
  }
  throw new Error(`dispatch must be one of: ${DISPATCHES.join(', ')}`);
}

function sequenceNumberOf(name: string): number | null {
  const match = /^TODO(\d*)\.md$/i.exec(name);
  if (!match) return null;
  return match[1] ? Number(match[1]) : 1;
}

function todoFilesOf(repoPath: string): string[] {
  try {
    return readdirSync(repoPath)
      .map((name) => ({ name, seq: sequenceNumberOf(name) }))
      .filter((item): item is { name: string; seq: number } => item.seq !== null)
      .sort((a, b) => a.seq - b.seq)
      .map((item) => item.name);
  } catch {
    return [];
  }
}

function branchOf(repoPath: string): string | null {
  try {
    const branch = execFileSync('git', ['-C', repoPath, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return branch || null;
  } catch {
    return null;
  }
}

function loadProject(id: string): ProjectRow {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as unknown as ProjectRow | undefined;
  if (!project) throw new Error('project not found');
  return project;
}

function loadTask(id: string): TaskRow {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as unknown as TaskRow | undefined;
  if (!task) throw new Error('task not found');
  return task;
}

function addTask(projectId: string, fields: {
  kind: 'plan' | 'prompt';
  path?: string | null;
  prompt?: string | null;
  dispatch: Dispatch;
}): TaskRow {
  loadProject(projectId);
  const id = newId();
  const now = Date.now();
  db.prepare(`INSERT INTO tasks (id, project_id, kind, path, prompt, dispatch, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`).run(
    id, projectId, fields.kind, fields.path ?? null, fields.prompt ?? null, fields.dispatch, now, now,
  );
  record('task.queued', {
    projectId,
    taskId: id,
    payload: {
      kind: fields.kind,
      path: fields.path ?? null,
      prompt: fields.prompt ?? null,
      dispatch: fields.dispatch,
    },
  });
  broadcastSnapshot();
  setImmediate(tick);
  return loadTask(id);
}

export function handle(method: string, params: Record<string, unknown>): unknown {
  switch (method) {
    case 'snapshot.get':
      return snapshot(MODEL);

    case 'prompt.presets':
      return PROMPT_PRESETS;

    case 'project.add': {
      const raw = String(params.repoPath ?? '').trim();
      if (!raw || !isAbsolute(raw)) throw new Error('repoPath must be absolute');
      const repoPath = resolve(raw);
      if (!existsSync(repoPath) || !statSync(repoPath).isDirectory()) {
        throw new Error(`not a directory: ${repoPath}`);
      }
      const taken = db.prepare('SELECT id FROM projects WHERE repo_path = ?').get(repoPath);
      if (taken) throw new Error(`already registered: ${repoPath}`);
      const id = newId();
      const createdAt = Date.now();
      const name = optString(params.name) ?? repoPath.split('/').filter(Boolean).pop() ?? repoPath;
      db.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)')
        .run(id, name, repoPath, createdAt);
      record('project.added', { projectId: id, payload: { name, repoPath } });
      broadcastSnapshot();
      return loadProject(id);
    }

    case 'project.remove': {
      const project = loadProject(String(params.id ?? ''));
      db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
      record('project.removed', { projectId: project.id, payload: { name: project.name } });
      broadcastSnapshot();
      return true;
    }

    case 'project.info': {
      const project = loadProject(String(params.id ?? ''));
      return {
        todoFiles: todoFilesOf(project.repo_path),
        branch: branchOf(project.repo_path),
      };
    }

    case 'task.add': {
      const path = String(params.path ?? '').trim();
      if (!path) throw new Error('path required');
      return addTask(String(params.projectId ?? ''), {
        kind: 'plan',
        path,
        dispatch: dispatchParam(params.dispatch),
      });
    }

    case 'task.addPrompt': {
      const prompt = String(params.prompt ?? '').trim();
      if (!prompt) throw new Error('prompt required');
      return addTask(String(params.projectId ?? ''), {
        kind: 'prompt',
        prompt,
        dispatch: dispatchParam(params.dispatch),
      });
    }

    case 'task.retry': {
      const task = loadTask(String(params.id ?? ''));
      if (task.status !== 'failed') throw new Error('only a failed task can be retried');
      db.prepare("UPDATE tasks SET status = 'pending', error = NULL, updated_at = ? WHERE id = ?")
        .run(Date.now(), task.id);
      record('task.retried', { projectId: task.project_id, taskId: task.id });
      broadcastSnapshot();
      setImmediate(tick);
      return true;
    }

    case 'task.setDispatch': {
      const task = loadTask(String(params.id ?? ''));
      db.prepare('UPDATE tasks SET dispatch = ?, updated_at = ? WHERE id = ?')
        .run(dispatchParam(params.dispatch), Date.now(), task.id);
      broadcastSnapshot();
      return true;
    }

    case 'task.remove': {
      const task = loadTask(String(params.id ?? ''));
      if (task.status === 'running') throw new Error('cannot remove a running task');
      db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
      record('task.removed', {
        projectId: task.project_id,
        taskId: task.id,
        payload: { kind: task.kind, path: task.path, prompt: task.prompt },
      });
      broadcastSnapshot();
      return true;
    }

    case 'task.prompt': {
      // Preview the exact prompt the runner would send (no side effects).
      return promptFor(loadTask(String(params.id ?? '')));
    }

    case 'run.get': {
      const id = String(params.id ?? '');
      const run = db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as unknown as RunRow | undefined;
      if (!run) throw new Error('run not found');
      return { ...run, output: runOutput(id) };
    }

    case 'run.list': {
      const taskId = String(params.taskId ?? '');
      return db.prepare(`SELECT id, task_id, project_id, status, session_id, pid, error, started_at, ended_at
        FROM runs WHERE task_id = ? ORDER BY started_at DESC`).all(taskId) as unknown as RunRow[];
    }

    case 'event.list': {
      return events({
        projectId: optString(params.projectId),
        level: optString(params.level),
        limit: typeof params.limit === 'number' ? params.limit : undefined,
      });
    }

    default:
      throw new Error(`unknown method: ${method}`);
  }
}
