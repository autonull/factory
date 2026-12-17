import { z } from 'zod';
import { INTERVENTION_DECISIONS, INTERVENTION_STATUS } from '@factory/shared';
import type { InterventionStatus } from '@factory/shared';
import { AppError } from '../errors';
import { eventLog } from '../events/log';
import { queryEvents } from '../events/query';
import { executions } from '../executions/service';
import {
  activeExecutions, executionEvents, executionOutput, listExecutions,
} from '../executions/repository';
import { requireExecution, requireProject, requireVerificationRun } from '../db/queries';
import {
  listInterventions, listProjectInterventions, resolveIntervention,
} from '../interventions/service';
import {
  createMaintenance, deleteMaintenance, listMaintenance, runMaintenance,
  seedPromptJobs, updateMaintenance,
} from '../maintenance/service';
import {
  addModel, addProvider, deleteModel, deleteProvider, discoverModels, listAgents, listCatalog,
  listProviders, probeProviders, reorderModels, setModelsEnabled, updateModel, updateProvider,
} from '../models/service';
import { defaultPrompts, previewPrompt } from '../prompts/build';
import { BUILT_IN_PROMPT_JOBS, QUICK_PROMPTS } from '../prompts/seeds';
import {
  pauseProject, resumeProject, setProjectEnabled, startProject, stopExecution, stopProjectExecution,
} from '../projects/control';
import {
  deleteProject, inspectProjectById, inspectProjectPath, listProjectTasks, listProjects,
  projectCommits, projectGitStatus, registerProject,
  updateProject,
} from '../projects/service';
import { kick } from '../runtime';
import { buildSnapshot } from '../system/snapshot';
import { createBackup, listBackups } from '../system/backup';
import { preflightSnapshot, runPreflight } from '../system/preflight';
import { systemState } from '../system/state';
import {
  createPromptTurn, createTurn, createTurns, createWrapUpTurn, deleteTurn, reorderTurns, retryTurn, skipTurn, updateTurn,
} from '../turns/service';
import { adoptLaneSession } from '../sessions/service';
import { parse } from '../validation';
import { listVerification, runVerification } from '../verification/service';

type Handler = (params: unknown) => unknown | Promise<unknown>;

function record(params: unknown): Record<string, unknown> {
  return params && typeof params === 'object' ? params as Record<string, unknown> : {};
}

function requiredString(params: unknown, field: string): string {
  const value = record(params)[field];
  if (typeof value !== 'string' || !value) {
    throw new AppError(400, `${field} is required`, 'validation_error');
  }
  return value;
}

function id(params: unknown): string {
  return requiredString(params, 'id');
}
/** Optional string field (undefined when absent or not a string). */
function optString(params: unknown, field: string): string | undefined {
  const value = record(params)[field];
  return typeof value === 'string' ? value : undefined;
}
function boolParam(params: unknown, field: string): boolean {
  return record(params)[field] === true;
}
function stringParam(params: unknown, field: string): string {
  return requiredString(params, field);
}
function reasonParam(params: unknown, fallback: string): string {
  return String(record(params).reason ?? fallback);
}
/** projectId field, falling back to the `{id}` compat used by older clients. */
function projectIdParam(params: unknown): string {
  return optString(params, 'projectId') || id(params);
}
const modelReorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(5000),
});
const listMaintenanceHandler = (params: unknown) => listMaintenance(optString(params, 'projectId') || undefined);

const reorderSchema = z.object({
  projectId: z.string().min(1),
  turnId: z.string().min(1),
  position: z.number().int().nonnegative(),
});

const resolveSchema = z.object({
  id: z.string().min(1),
  status: z.enum(INTERVENTION_DECISIONS).default('resolved'),
  resolution: z.string().optional(),
});

const methods: Record<string, Handler> = {
  'system.health': () => ({
    ok: true,
    seq: eventLog.maxSeq(),
    ...systemState.snapshot(),
  }),
  'system.state': () => systemState.snapshot(),
  'system.preflight': async (params) => (
    record(params).run === true ? await runPreflight() : preflightSnapshot()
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
  'project.get': (params) => requireProject(id(params)),
  'project.register': (params) => registerProject(params),
  'project.update': (params) => updateProject(id(params), params),
  'project.delete': (params) => {
    deleteProject(id(params));
    return true;
  },
  'project.inspect': (params) => inspectProjectById(id(params)),
  'project.inspectPath': (params) => inspectProjectPath(stringParam(params, 'repoPath')),
  'project.turns': (params) => listProjectTasks(id(params)),
  'project.commits': (params) => projectCommits(id(params)),
  'project.git': (params) => projectGitStatus(id(params)),
  'project.verification': (params) => listVerification(id(params)),
  'project.verification.run': (params) => runVerification(
    id(params),
    boolParam(params, 'force'),
  ),
  'project.start': (params) => startProject(id(params)),
  'project.pause': (params) => pauseProject(
    id(params),
    reasonParam(params, 'human pause'),
  ),
  'project.resume': (params) => resumeProject(id(params)),
  'project.stopExecution': (params) => stopProjectExecution(
    id(params),
    reasonParam(params, 'human stop'),
  ),
  'project.setEnabled': (params) => {
    const enabled = record(params).enabled;
    if (typeof enabled !== 'boolean') {
      throw new AppError(400, 'enabled (boolean) is required', 'validation_error');
    }
    return setProjectEnabled(id(params), enabled);
  },

  'turn.create': (params) => {
    const projectId = requiredString(params, 'projectId');
    return createTurn(projectId, params);
  },
  'turn.createPrompt': (params) => {
    const projectId = requiredString(params, 'projectId');
    return createPromptTurn(projectId, params);
  },
  'turn.createMany': (params) => {
    const projectId = requiredString(params, 'projectId');
    return createTurns(projectId, params);
  },
  'turn.update': (params) => updateTurn(id(params), params),
  'turn.retry': (params) => retryTurn(id(params)),
  'turn.skip': (params) => skipTurn(id(params)),
  'turn.delete': (params) => deleteTurn(id(params)),
  'turn.reorder': (params) => reorderTurns(parse(reorderSchema, params)),

  // Wrap up & hand off (`.8` §2.8.1/S5): agent-curated Continue turn
  // below the red threshold; factory-synthetic handoff at ≥90%.
  'turn.wrapUp': (params) => createWrapUpTurn(id(params), {
    forceSynthetic: boolParam(params, 'forceSynthetic'),
  }),

  // Session disclosure adopt/switch (`.8` §2.7/§3): re-point the lane
  // thread at an existing session id (a listed branch or an external
  // session — one-writer warning lives in the UI copy).
  'session.adopt': (params) => {
    adoptLaneSession(id(params), requiredString(params, 'sessionId').trim());
    return true;
  },

  'execution.list': (params) => {
    const limit = Number(record(params).limit ?? 100);
    const projectId = optString(params, 'projectId');
    return listExecutions(
      Number.isFinite(limit) ? limit : 100,
      projectId || undefined,
    );
  },
  'execution.get': (params) => requireExecution(id(params)),
  'execution.active': () => activeExecutions(),
  'execution.events': (params) => {
    const after = Number(record(params).after ?? 0);
    return executionEvents(id(params), Number.isFinite(after) ? after : 0);
  },
  'execution.output': (params) => executionOutput(id(params)),
  'execution.stop': (params) => stopExecution(
    id(params),
    reasonParam(params, 'human stop'),
  ),

  'model.list': () => listCatalog(),
  'agent.list': () => listAgents(),
  'model.add': (params) => addModel(params),
  'model.update': (params) => updateModel(id(params), params),
  'model.setEnabled': (params) => setModelsEnabled(params),
  'model.delete': (params) => {
    deleteModel(id(params));
    return true;
  },
  'model.reorder': (params) => reorderModels(parse(modelReorderSchema, params).ids),
  'model.discover': () => discoverModels(),
  'prompt.defaults': () => defaultPrompts(),
  'provider.probe': () => probeProviders(),
  'provider.list': () => listProviders(),
  'provider.add': (params) => addProvider(params),
  'provider.update': (params) => updateProvider(id(params), params),
  'provider.delete': (params) => deleteProvider(id(params)),

  'intervention.list': (params) => {
    const status = optString(params, 'status');
    return listInterventions(
      status && (INTERVENTION_STATUS as readonly string[]).includes(status)
        ? status as InterventionStatus
        : undefined,
    );
  },
  'intervention.project': (params) => listProjectInterventions(
    requiredString(params, 'projectId'),
  ),
  'intervention.resolve': (params) => {
    const input = parse(resolveSchema, params);
    return resolveIntervention(input.id, input.status ?? 'resolved', input.resolution);
  },

  'maintenance.list': listMaintenanceHandler,
  'maintenance.create': (params) => createMaintenance(params),
  'maintenance.update': (params) => updateMaintenance(id(params), params),
  'maintenance.delete': (params) => deleteMaintenance(id(params)),
  'maintenance.run': (params) => runMaintenance(id(params), params),

  // Operator-friendly aliases: prompt jobs are maintenance jobs.
  'promptJob.list': listMaintenanceHandler,
  'promptJob.create': (params) => createMaintenance(params),
  'promptJob.update': (params) => updateMaintenance(id(params), params),
  'promptJob.delete': (params) => deleteMaintenance(id(params)),
  'promptJob.run': (params) => runMaintenance(id(params), params),
  'promptJob.seed': (params) => seedPromptJobs(projectIdParam(params)),
  'promptJob.builtins': () => BUILT_IN_PROMPT_JOBS,
  'promptJobs.builtins': () => BUILT_IN_PROMPT_JOBS,
  'prompt.preview': (params) => previewPrompt(params),
  'prompt.quickList': () => QUICK_PROMPTS,
  'quickPrompt.list': () => QUICK_PROMPTS,

  'verification.list': (params) => listVerification(optString(params, 'projectId') || undefined),
  'verification.get': (params) => requireVerificationRun(id(params)),
  'verification.run': (params) => runVerification(
    projectIdParam(params),
    boolParam(params, 'force'),
  ),
};

// Read-only methods never append a snapshot.changed event (below). A
// method missing from this list defaults to mutating — the failure mode
// is one harmless extra refetch, not a silently stale dashboard.
const READ_ONLY_METHODS = new Set([
  'system.health', 'system.state', 'system.preflight', 'system.backups',
  'snapshot.get', 'event.list',
  'project.list', 'project.get', 'project.turns',
  'project.commits', 'project.git', 'project.verification',
  'execution.list', 'execution.get', 'execution.active', 'execution.events',
  'execution.output',
  'model.list', 'provider.list', 'agent.list',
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
