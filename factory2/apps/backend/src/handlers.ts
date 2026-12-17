import { config } from './config.js';
import {
  DISPATCHES, db, recordEvent, listEvents, newId, snapshot,
  type Dispatch, type EventLevel, type ProjectRow, type TaskRow,
} from './db.js';
import { emit } from '../../../packages/core/src/events.js';
import { enqueue, getRunWithOutput, listRunsForTask, runnerDeps, stopActive } from './runner.js';
import { PROMPT_PRESETS } from '../../../packages/core/src/presets.js';
import { todoFilesOf, branchOf, validateRepoPath } from '../../../packages/core/src/git.js';
import { addTask, retryTask, setDispatch, removeTask, getPromptPreview } from '../../../packages/core/src/runner.js';

const broadcast = () => emit('snapshot', snapshot(config.model));

function record(type: string, fields: {
  projectId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  level?: EventLevel;
  payload?: unknown;
}) {
  const entry = recordEvent(type, fields);
  emit('event', entry);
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

export function handle(method: string, params: Record<string, unknown>): unknown {
  switch (method) {
    case 'snapshot.get':
      return snapshot(config.model);

    case 'prompt.presets':
      return PROMPT_PRESETS;

    case 'project.add': {
      const repoPath = validateRepoPath(String(params.repoPath ?? ''));
      if (db.prepare('SELECT id FROM projects WHERE repo_path = ?').get(repoPath)) {
        throw new Error(`already registered: ${repoPath}`);
      }
      const id = newId();
      const name = optString(params.name) ?? repoPath.split('/').filter(Boolean).pop() ?? repoPath;
      db.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)')
        .run(id, name, repoPath, Date.now());
      record('project.added', { projectId: id, payload: { name, repoPath } });
      broadcast();
      return loadProject(id);
    }

    case 'project.remove': {
      const project = loadProject(String(params.id ?? ''));
      db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
      record('project.removed', { projectId: project.id, payload: { name: project.name } });
      broadcast();
      return true;
    }

    case 'project.setModel': {
      const project = loadProject(String(params.id ?? ''));
      const model = optString(params.model) ?? null;
      db.prepare('UPDATE projects SET model = ? WHERE id = ?').run(model, project.id);
      record('project.model', { projectId: project.id, payload: { model } });
      broadcast();
      return loadProject(project.id);
    }

    case 'project.clearSession': {
      const project = loadProject(String(params.id ?? ''));
      db.prepare('UPDATE projects SET session_id = NULL WHERE id = ?').run(project.id);
      record('project.sessionCleared', { projectId: project.id });
      broadcast();
      return loadProject(project.id);
    }

    case 'project.info': {
      const project = loadProject(String(params.id ?? ''));
      return { todoFiles: todoFilesOf(project.repo_path), branch: branchOf(project.repo_path) };
    }

    case 'task.add': {
      const path = String(params.path ?? '').trim();
      if (!path) throw new Error('path required');
      const projectId = String(params.projectId ?? '');
      const task = addTask(runnerDeps, projectId, { kind: 'plan', path, dispatch: dispatchParam(params.dispatch) });
      enqueue({ ...task, repo_path: loadProject(projectId).repo_path });
      return task;
    }

    case 'task.addPrompt': {
      const prompt = String(params.prompt ?? '').trim();
      if (!prompt) throw new Error('prompt required');
      const projectId = String(params.projectId ?? '');
      const task = addTask(runnerDeps, projectId, {
        kind: 'prompt',
        prompt,
        planPath: optString(params.planPath) ?? null,
        dispatch: dispatchParam(params.dispatch),
      });
      enqueue({ ...task, repo_path: loadProject(projectId).repo_path });
      return task;
    }

    case 'task.retry': {
      const taskId = String(params.id ?? '');
      retryTask(runnerDeps, taskId);
      const task = loadTask(taskId);
      enqueue({ ...task, repo_path: loadProject(task.project_id).repo_path });
      return true;
    }

    case 'task.setDispatch':
      setDispatch(runnerDeps, String(params.id ?? ''), dispatchParam(params.dispatch));
      return true;

    case 'task.remove':
      return removeTask(runnerDeps, String(params.id ?? ''));

    case 'task.stop':
      return stopActive();

    case 'task.prompt':
      return getPromptPreview(runnerDeps, String(params.id ?? ''));

    case 'run.get': {
      const run = getRunWithOutput(String(params.id ?? ''));
      if (!run) throw new Error('run not found');
      return run;
    }

    case 'run.list':
      return listRunsForTask(String(params.taskId ?? ''));

    case 'event.list':
      return listEvents({
        projectId: optString(params.projectId),
        level: optString(params.level),
        limit: typeof params.limit === 'number' ? params.limit : undefined,
      });

    default:
      throw new Error(`unknown method: ${method}`);
  }
}