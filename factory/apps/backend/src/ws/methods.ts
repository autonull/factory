import { z } from 'zod';
import { AppError } from '../errors';
import { eventLog } from '../events/log';
import { queryEvents } from '../events/query';
import { executions } from '../executions/service';
import {
  activeExecutions, executionEvents, executionOutput, getExecution, listExecutions,
} from '../executions/repository';
import {
  listInterventions, listProjectInterventions, resolveIntervention,
} from '../interventions/service';
import {
  createMaintenance, deleteMaintenance, listMaintenance, runMaintenance,
  seedPromptJobs, updateMaintenance,
} from '../maintenance/service';
import {
  addModel, addProvider, deleteModel, deleteProvider, discoverModels, listCatalog,
  listProviders, probeProviders, reorderModels, setModelsEnabled, updateModel, updateProvider,
} from '../models/service';
import { defaultPrompts, previewPrompt } from '../prompts/build';
import { BUILT_IN_PROMPT_JOBS, QUICK_PROMPTS } from '../prompts/seeds';
import {
  pauseProject, resumeProject, setProjectEnabled, startProject, stopExecution, stopProjectExecution,
} from '../projects/control';
import {
  deleteProject, getProject, inspectProjectById, listProjectTasks, listProjects,
  projectCommits, projectGitStatus, projectVerification, registerProject, runProjectVerification,
  updateProject,
} from '../projects/service';
import { kick } from '../runtime';
import { buildSnapshot } from '../system/snapshot';
import { createBackup, listBackups } from '../system/backup';
import { preflightSnapshot, runPreflight } from '../system/preflight';
import { systemState } from '../system/state';
import {
  createPromptTask, createTask, createTasks, deleteTask, reorderTasks, retryTask, skipTask, updateTask,
} from '../tasks/service';
import { parse } from '../validation';
import { getVerification, listVerification, runVerification } from '../verification/service';

type Handler = (params: unknown) => unknown | Promise<unknown>;

function record(params: unknown): Record<string, unknown> {
  return params && typeof params === 'object' ? params as Record<string, unknown> : {};
}

function id(params: unknown): string {
  const value = record(params).id;
  if (typeof value !== 'string' || !value) {
    throw new AppError(400, 'id is required', 'validation_error');
  }
  return value;
}

const reorderSchema = z.object({
  projectId: z.string().min(1),
  taskId: z.string().min(1),
  position: z.number().int().nonnegative(),
});

const resolveSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['resolved', 'dismissed']).default('resolved'),
  resolution: z.string().optional(),
});

const methods: Record<string, Handler> = {
  'system.health': () => ({
    ok: true,
    seq: eventLog.maxSeq(),
    ...systemState.snapshot(),
  }),
  'system.state': () => systemState.snapshot(),
  'system.preflight': (params) => (
    record(params).run === true ? runPreflight() : preflightSnapshot()
  ),
  'system.pause': () => {
    systemState.pause();
    // Append an event so other connected dashboards refresh: the realtime
    // client refetches its snapshot on events, and pause otherwise emits
    // nothing (verified live in the B4 browser check — banner needed a reload).
    eventLog.append({ type: 'system.paused', payload: { paused: true } });
    return systemState.snapshot();
  },
  'system.resume': () => {
    systemState.resume();
    eventLog.append({ type: 'system.resumed', payload: { paused: false } });
    kick();
    return systemState.snapshot();
  },
  'system.stopExecutions': async () => {
    const active = activeExecutions();
    for (const execution of active) await executions.stop(execution.id, 'system stop');
    await executions.stopAll('system stop');
    return { stopped: active.length };
  },
  'system.backup': () => createBackup(),
  'system.backups': () => listBackups(),
  'snapshot.get': () => buildSnapshot(),
  'event.list': (params) => queryEvents(params),

  'project.list': () => listProjects(),
  'project.get': (params) => getProject(id(params)),
  'project.register': (params) => registerProject(params),
  'project.update': (params) => updateProject(id(params), params),
  'project.delete': (params) => {
    deleteProject(id(params));
    return true;
  },
  'project.inspect': (params) => inspectProjectById(id(params)),
  'project.tasks': (params) => listProjectTasks(id(params)),
  'project.commits': (params) => projectCommits(id(params)),
  'project.git': (params) => projectGitStatus(id(params)),
  'project.verification': (params) => projectVerification(id(params)),
  'project.verification.run': (params) => runProjectVerification(
    id(params),
    record(params).force === true,
  ),
  'project.start': (params) => startProject(id(params)),
  'project.pause': (params) => pauseProject(
    id(params),
    String(record(params).reason ?? 'human pause'),
  ),
  'project.resume': (params) => resumeProject(id(params)),
  'project.stopExecution': (params) => stopProjectExecution(
    id(params),
    String(record(params).reason ?? 'human stop'),
  ),
  'project.setEnabled': (params) => {
    const enabled = record(params).enabled;
    if (typeof enabled !== 'boolean') {
      throw new AppError(400, 'enabled (boolean) is required', 'validation_error');
    }
    return setProjectEnabled(id(params), enabled);
  },

  'task.create': (params) => {
    const projectId = record(params).projectId;
    if (typeof projectId !== 'string' || !projectId) {
      throw new AppError(400, 'projectId is required', 'validation_error');
    }
    return createTask(projectId, params);
  },
  'task.createPrompt': (params) => {
    const projectId = record(params).projectId;
    if (typeof projectId !== 'string' || !projectId) {
      throw new AppError(400, 'projectId is required', 'validation_error');
    }
    return createPromptTask(projectId, params);
  },
  'task.createMany': (params) => {
    const projectId = record(params).projectId;
    if (typeof projectId !== 'string' || !projectId) {
      throw new AppError(400, 'projectId is required', 'validation_error');
    }
    return createTasks(projectId, params);
  },
  'task.update': (params) => updateTask(id(params), params),
  'task.retry': (params) => retryTask(id(params)),
  'task.skip': (params) => skipTask(id(params)),
  'task.delete': (params) => deleteTask(id(params)),
  'task.reorder': (params) => reorderTasks(parse(reorderSchema, params)),

  'execution.list': (params) => {
    const limit = Number(record(params).limit ?? 100);
    const projectId = record(params).projectId;
    return listExecutions(
      Number.isFinite(limit) ? limit : 100,
      typeof projectId === 'string' && projectId ? projectId : undefined,
    );
  },
  'execution.get': (params) => getExecution(id(params)),
  'execution.active': () => activeExecutions(),
  'execution.events': (params) => {
    const after = Number(record(params).after ?? 0);
    return executionEvents(id(params), Number.isFinite(after) ? after : 0);
  },
  'execution.output': (params) => executionOutput(id(params)),
  'execution.stop': (params) => stopExecution(
    id(params),
    String(record(params).reason ?? 'human stop'),
  ),

  'model.list': () => listCatalog(),
  'model.add': (params) => addModel(params),
  'model.update': (params) => updateModel(id(params), params),
  'model.setEnabled': (params) => setModelsEnabled(params),
  'model.delete': (params) => {
    deleteModel(id(params));
    return true;
  },
  'model.reorder': (params) => reorderModels(
    Array.isArray(record(params).ids) ? record(params).ids as string[] : [],
  ),
  'model.discover': () => discoverModels(),
  'prompt.defaults': () => defaultPrompts(),
  'provider.probe': () => probeProviders(),
  'provider.list': () => listProviders(),
  'provider.add': (params) => addProvider(params),
  'provider.update': (params) => updateProvider(id(params), params),
  'provider.delete': (params) => deleteProvider(id(params)),

  'intervention.list': (params) => {
    const status = record(params).status;
    return listInterventions(
      status === 'open' || status === 'resolved' || status === 'dismissed'
        ? status
        : undefined,
    );
  },
  'intervention.project': (params) => listProjectInterventions(
    String(record(params).projectId ?? ''),
  ),
  'intervention.resolve': (params) => {
    const input = parse(resolveSchema, params);
    return resolveIntervention(input.id, input.status ?? 'resolved', input.resolution);
  },

  'maintenance.list': (params) => {
    const projectId = record(params).projectId;
    return listMaintenance(typeof projectId === 'string' ? projectId : undefined);
  },
  'maintenance.create': (params) => createMaintenance(params),
  'maintenance.update': (params) => updateMaintenance(id(params), params),
  'maintenance.delete': (params) => deleteMaintenance(id(params)),
  'maintenance.run': (params) => runMaintenance(id(params), params),

  // Operator-friendly aliases: prompt jobs are maintenance jobs.
  'promptJob.list': (params) => {
    const projectId = record(params).projectId;
    return listMaintenance(typeof projectId === 'string' ? projectId : undefined);
  },
  'promptJob.create': (params) => createMaintenance(params),
  'promptJob.update': (params) => updateMaintenance(id(params), params),
  'promptJob.delete': (params) => deleteMaintenance(id(params)),
  'promptJob.run': (params) => runMaintenance(id(params), params),
  'promptJob.seed': (params) => seedPromptJobs(
    String(record(params).projectId ?? id(params)),
  ),
  'promptJob.builtins': () => BUILT_IN_PROMPT_JOBS,
  'promptJobs.builtins': () => BUILT_IN_PROMPT_JOBS,
  'prompt.preview': (params) => previewPrompt(params),
  'prompt.quickList': () => QUICK_PROMPTS,
  'quickPrompt.list': () => QUICK_PROMPTS,

  'verification.list': (params) => {
    const projectId = record(params).projectId;
    return listVerification(typeof projectId === 'string' ? projectId : undefined);
  },
  'verification.get': (params) => getVerification(id(params)),
  'verification.run': (params) => runVerification(
    String(record(params).projectId ?? id(params)),
    record(params).force === true,
  ),
};

export function hasMethod(method: string) {
  return method in methods;
}

// Read-only methods never append a snapshot.changed event (below). A
// method missing from this list defaults to mutating — the failure mode
// is one harmless extra refetch, not a silently stale dashboard.
const READ_ONLY_METHODS = new Set([
  'system.health', 'system.state', 'system.preflight', 'system.backups',
  'snapshot.get', 'event.list',
  'project.list', 'project.get', 'project.inspect', 'project.tasks',
  'project.commits', 'project.git', 'project.verification',
  'execution.list', 'execution.get', 'execution.active', 'execution.events',
  'execution.output',
  'model.list', 'provider.list',
  'intervention.list', 'intervention.project',
  'maintenance.list',
  'promptJob.list', 'promptJob.builtins', 'promptJobs.builtins',
  'prompt.defaults', 'prompt.preview', 'prompt.quickList', 'quickPrompt.list',
  'verification.list', 'verification.get',
]);

export function callMethod(method: string, params: unknown): unknown | Promise<unknown> {
  const handler = methods[method];
  if (!handler) throw new AppError(404, `unknown method: ${method}`, 'unknown_method');
  const before = READ_ONLY_METHODS.has(method) ? -1 : eventLog.maxSeq();
  // A mutation that appended no event leaves other dashboards stale until
  // some unrelated event arrives (the B4 system.pause bug, generalized:
  // project/model/task edits on a paused lane emit nothing downstream).
  // Append one generic event so every client refetches its snapshot;
  // handlers that already appended (system.paused, transitions, ...) are
  // untouched. Sync handlers stay sync: only promise results defer this.
  const finish = (result: unknown) => {
    if (before >= 0 && eventLog.maxSeq() === before) {
      eventLog.append({ type: 'snapshot.changed', payload: { method } });
    }
    return result;
  };
  const result = handler(params);
  return result instanceof Promise ? result.then(finish) : finish(result);
}
