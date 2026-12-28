import { config } from './config.js';
import {
  DISPATCHES, db, listEvents, newId, snapshot, requireProject, requireTask,
  addModelRow, addModels, clearAllModels, removeModelRow, setModelEnabled, reorderModels, reorderTasks, requireModel, clearModelCooldown, health,
  type Dispatch, type EventFields, type TaskRow,
} from './db.js';
import { createEventLogger } from '../../../packages/core/src/task-events.js';
import { createRunner } from '../../../packages/core/src/runner.js';
import { PROMPT_PRESETS } from '../../../packages/core/src/presets.js';
import { fetchOpencodeModels, mapModelIds } from '../../../packages/core/src/models.js';
import {
  todoFilesOf, branchOf, headSha, statusPorcelain, validateRepoPath,
} from '../../../packages/core/src/git.js';
import { readFile, writeFile } from '../../../packages/core/src/bytes.js';
import { fileDerivation } from '../../../packages/core/src/plan.js';
import { resolve } from 'node:path';

const events = createEventLogger({
  db,
  config,
  snapshot: () => snapshot(config.model),
});

const broadcast = () => events.emitSnapshot();

const runner = createRunner({ db, config, events });

const {
  enqueue, refreshQueue, addTask, retryTask, setDispatch, removeTask, getPromptPreview,
  listRunsForTask, getRunWithOutput, stopActiveForProject, stopTask, pauseQueue, resumeQueue,
  queueState, cancelQueued,
} = runner;
export const { healOnStartup, runRetention, shutdown } = runner;

/** Persist an event, broadcast the snapshot, and return the result. */
const reply = (type: string, fields: EventFields = {}, result: unknown): unknown => {
  events.record(type, fields);
  broadcast();
  return result;
};

const text = (value: unknown) => String(value ?? '');

function optString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

const enqueueTask = (task: TaskRow) =>
  enqueue({ ...task, repo_path: requireProject(db, task.project_id).repo_path });

function dispatchParam(value: unknown): Dispatch {
  if (value === undefined || value === null || value === '') return 'continue';
  if (typeof value === 'string' && (DISPATCHES as readonly string[]).includes(value)) {
    return value as Dispatch;
  }
  throw new Error(`dispatch must be one of: ${DISPATCHES.join(', ')}`);
}

export async function handle(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case 'snapshot.get':
      return snapshot(config.model);

    case 'prompt.presets':
      return PROMPT_PRESETS;

    case 'model.add': {
      const model = addModelRow(db, text(params.identifier));
      return reply('model.added', { payload: { identifier: model.identifier } }, model);
    }

    case 'model.addMany': {
      const identifiers = Array.isArray(params.identifiers) ? params.identifiers.map(text) : [];
      if (!identifiers.length) throw new Error('identifiers required');
      if (identifiers.length > 1000) throw new Error('identifiers exceeds 1000 limit');
      const result = addModels(db, identifiers);
      return reply('models.added', { payload: { added: result.added.length, skipped: result.skipped.length } }, result);
    }

    case 'model.clearAll': {
      const count = clearAllModels(db);
      return reply('models.cleared', { payload: { count } }, { count });
    }

    case 'model.remove': {
      const model = removeModelRow(db, text(params.id));
      return reply('model.removed', { payload: { identifier: model.identifier } }, true);
    }

    case 'model.setEnabled': {
      if (typeof params.enabled !== 'boolean') throw new Error('enabled must be true or false');
      const model = setModelEnabled(db, text(params.id), params.enabled);
      return reply(model.enabled ? 'model.enabled' : 'model.disabled', {
        payload: { identifier: model.identifier },
      }, model);
    }

    case 'model.reorder': {
      const ids = Array.isArray(params.ids) ? params.ids.map(text) : [];
      if (!ids.length) throw new Error('ids required');
      reorderModels(db, ids);
      return reply('model.reordered', { payload: { ids } }, true);
    }

    case 'model.retry': {
      const model = requireModel(db, text(params.id));
      if (clearModelCooldown(db, model.identifier)) {
        return reply('model.ready', { payload: { identifier: model.identifier } }, true);
      }
      return true;
    }

    case 'model.fetch': {
      const provider = text(params.provider) ?? '';
      if (!provider) throw new Error('provider required');
      const fetched = await fetchOpencodeModels(config, provider);
      if (fetched === null) throw new Error('failed to fetch models: opencode API unavailable');
      const models = mapModelIds(fetched, provider);
      return { provider, models };
    }

    case 'model.health': {
      return health();
    }

    case 'project.add': {
      const repoPath = validateRepoPath(text(params.repoPath));
      if (db.prepare('SELECT id FROM projects WHERE repo_path = ?').get(repoPath)) {
        throw new Error(`already registered: ${repoPath}`);
      }
      const id = newId();
      const name = optString(params.name) ?? repoPath.split('/').filter(Boolean).pop() ?? repoPath;
      db.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)')
        .run(id, name, repoPath, Date.now());
      return reply('project.added', { projectId: id, payload: { name, repoPath } }, requireProject(db, id));
    }

    case 'project.remove': {
      const project = requireProject(db, text(params.id));
      await stopActiveForProject(project.id);
      db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
      return reply('project.removed', { projectId: project.id, payload: { name: project.name } }, true);
    }

    case 'project.setModel': {
      const project = requireProject(db, text(params.id));
      const model = optString(params.model) ?? null;
      db.prepare('UPDATE projects SET model = ? WHERE id = ?').run(model, project.id);
      return reply('project.model', { projectId: project.id, payload: { model } }, requireProject(db, project.id));
    }

    case 'project.clearSession': {
      const project = requireProject(db, text(params.id));
      db.prepare('UPDATE projects SET session_id = NULL WHERE id = ?').run(project.id);
      return reply('project.sessionCleared', { projectId: project.id }, requireProject(db, project.id));
    }

    case 'project.info': {
      const project = requireProject(db, text(params.id));
      const status = statusPorcelain(project.repo_path);
      const todoFiles = todoFilesOf(project.repo_path);
      const derivation = todoFiles[0] ? fileDerivation(project.repo_path, todoFiles[0]) : null;
      return {
        todoFiles,
        branch: branchOf(project.repo_path),
        dirty: status === null ? true : status !== '',
        head: headSha(project.repo_path),
        // First TODO's derived progress; the dashboard renders it in the
        // lane header / overview card (planContextNode shape).
        plan: derivation ? {
          percent: derivation.percent,
          checked: derivation.done,
          total: derivation.total,
          next: derivation.next,
        } : null,
      };
    }

    case 'task.add': {
      const path = text(params.path).trim();
      if (!path) throw new Error('path required');
      const projectId = text(params.projectId);
      const task = addTask(projectId, { kind: 'plan', path, dispatch: dispatchParam(params.dispatch) });
      enqueueTask(task);
      return task;
    }

    case 'task.addPrompt': {
      const prompt = text(params.prompt).trim();
      if (!prompt) throw new Error('prompt required');
      const projectId = text(params.projectId);
      const task = addTask(projectId, {
        kind: 'prompt',
        prompt,
        planPath: optString(params.planPath) ?? null,
        dispatch: dispatchParam(params.dispatch),
      });
      enqueueTask(task);
      return task;
    }

    case 'task.retry': {
      const taskId = text(params.id);
      retryTask(taskId);
      enqueueTask(requireTask(db, taskId));
      return true;
    }

    case 'task.setDispatch':
      setDispatch(text(params.id), dispatchParam(params.dispatch));
      return true;

    case 'task.reorder': {
      const projectId = text(params.projectId);
      const ids = Array.isArray(params.ids) ? params.ids.map((v: unknown) => String(v ?? '')) : [];
      if (!ids.length) throw new Error('ids required');
      reorderTasks(db, projectId, ids);
      refreshQueue();
      return reply('task.reordered', { projectId, payload: { ids } }, true);
    }

    case 'task.remove':
      return removeTask(text(params.id));

    case 'task.stop':
      return await stopTask(optString(params.id));

    case 'queue.pause':
      pauseQueue();
      broadcast();
      return queueState();

    case 'queue.resume':
      resumeQueue();
      broadcast();
      return queueState();

    case 'queue.state':
      return queueState();

    case 'task.cancelAll': {
      const projectId = optString(params.projectId);
      const ids = cancelQueued(projectId);
      return ids.length;
    }

    case 'task.prompt':
      return getPromptPreview(text(params.id));

    case 'run.get': {
      const run = getRunWithOutput(text(params.id));
      if (!run) throw new Error('run not found');
      return run;
    }

    case 'run.list':
      return listRunsForTask(text(params.taskId));

    case 'event.list':
      return listEvents({
        projectId: optString(params.projectId),
        level: optString(params.level),
        limit: typeof params.limit === 'number' ? params.limit : undefined,
      });

    case 'project.readFile': {
      const projectId = text(params.id);
      const relPath = text(params.path);
      const project = requireProject(db, projectId);
      const fullPath = resolve(project.repo_path, relPath);
      // Security: ensure path is within repo
      if (!fullPath.startsWith(project.repo_path)) throw new Error('path escapes repo');
      const content = readFile(fullPath, 500_000);
      if (content === null) throw new Error('file not found or too large');
      return { content };
    }

    case 'project.writeFile': {
      const projectId = text(params.id);
      const relPath = text(params.path);
      const content = String(params.content ?? '');
      const project = requireProject(db, projectId);
      const fullPath = resolve(project.repo_path, relPath);
      if (!fullPath.startsWith(project.repo_path)) throw new Error('path escapes repo');
      writeFile(fullPath, content);
      return { ok: true };
    }

    default:
      throw new Error(`unknown method: ${method}`);
  }
}