import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { MODEL } from './config.js';
import {
  DISPATCHES, db, recordEvent, listEvents, newId, snapshot,
  type Dispatch, type EventLevel, type ProjectRow, type RunRow, type TaskRow,
} from './db.js';
import { emit } from './bus.js';
import { promptFor, enqueue, getRunWithOutput, listRunsForTask, runOutput } from './runner.js';
import { PROMPT_PRESETS } from './presets.js';
import { todoFilesOf, branchOf, validateRepoPath } from '../../../packages/core/src/git.js';
import { addTask as coreAddTask, retryTask as coreRetryTask, setDispatch as coreSetDispatch, removeTask as coreRemoveTask, getPromptPreview as coreGetPromptPreview, getPromptForTask } from '../../../packages/core/src/runner.js';

function record(type: string, fields: {
  projectId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  level?: EventLevel;
  payload?: unknown;
}) {
  const entry = recordEvent(type, fields);
  emit({ type: 'event', event: entry });
  return entry;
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

const runnerDeps = {
  db,
  config: { eventRetention: 2000 },
  presets: [],
  emit: () => {},
  getPromptForTask,
};

export function handle(method: string, params: Record<string, unknown>): unknown {
  switch (method) {
    case 'snapshot.get':
      return snapshot(MODEL);

    case 'prompt.presets':
      return PROMPT_PRESETS;

    case 'project.add': {
      const repoPath = validateRepoPath(String(params.repoPath ?? ''));
      const taken = db.prepare('SELECT id FROM projects WHERE repo_path = ?').get(repoPath);
      if (taken) throw new Error(`already registered: ${repoPath}`);
      const id = newId();
      const createdAt = Date.now();
      const name = optString(params.name) ?? repoPath.split('/').filter(Boolean).pop() ?? repoPath;
      db.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)')
        .run(id, name, repoPath, createdAt);
      record('project.added', { projectId: id, payload: { name, repoPath } });
      return loadProject(id);
    }

    case 'project.remove': {
      const project = loadProject(String(params.id ?? ''));
      db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
      record('project.removed', { projectId: project.id, payload: { name: project.name } });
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
      const projectId = String(params.projectId ?? '');
      const task = coreAddTask(runnerDeps, projectId, {
        kind: 'plan',
        path,
        dispatch: dispatchParam(params.dispatch),
      });
      const project = loadProject(projectId);
      enqueue({ ...task, repo_path: project.repo_path });
      return task;
    }

    case 'task.addPrompt': {
      const prompt = String(params.prompt ?? '').trim();
      if (!prompt) throw new Error('prompt required');
      const projectId = String(params.projectId ?? '');
      const task = coreAddTask(runnerDeps, projectId, {
        kind: 'prompt',
        prompt,
        dispatch: dispatchParam(params.dispatch),
      });
      const project = loadProject(projectId);
      enqueue({ ...task, repo_path: project.repo_path });
      return task;
    }

    case 'task.retry': {
      const taskId = String(params.id ?? '');
      coreRetryTask(runnerDeps, taskId);
      const task = loadTask(taskId);
      const project = loadProject(task.project_id);
      enqueue({ ...task, repo_path: project.repo_path });
      return true;
    }

    case 'task.setDispatch': {
      setDispatch(String(params.id ?? ''), dispatchParam(params.dispatch));
      return true;
    }

    case 'task.remove': {
      return coreRemoveTask(runnerDeps, String(params.id ?? ''));
    }

    case 'task.prompt': {
      return coreGetPromptPreview(runnerDeps, String(params.id ?? ''));
    }

    case 'run.get': {
      const id = String(params.id ?? '');
      const run = getRunWithOutput(id);
      if (!run) throw new Error('run not found');
      return run;
    }

    case 'run.list': {
      const taskId = String(params.taskId ?? '');
      return listRunsForTask(taskId);
    }

    case 'event.list': {
      return listEvents({
        projectId: optString(params.projectId),
        level: optString(params.level),
        limit: typeof params.limit === 'number' ? params.limit : undefined,
      });
    }

    default:
      throw new Error(`unknown method: ${method}`);
  }
}