import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { executions } from '../executions/service';
import { resolveIntervention } from '../interventions/service';
import {
  pauseProject, resumeProject, startProject, stopExecution, stopProjectExecution,
} from '../projects/control';
import { kick } from '../runtime';
import { systemState } from '../system/state';
import { reorderTasks, retryTask, skipTask } from '../tasks/service';
import { parse } from '../validation';

const schemas = {
  'project.start': z.object({ projectId: z.string() }),
  'project.pause': z.object({ projectId: z.string(), reason: z.string().optional() }),
  'project.resume': z.object({ projectId: z.string() }),
  'project.stopExecution': z.object({ projectId: z.string(), reason: z.string().optional() }),
  'execution.stop': z.object({ executionId: z.string(), reason: z.string().optional() }),
  'task.retry': z.object({ taskId: z.string() }),
  'task.skip': z.object({ taskId: z.string() }),
  'task.reorder': z.object({
    projectId: z.string(), taskId: z.string(), position: z.number().int().nonnegative(),
  }),
  'intervention.resolve': z.object({
    interventionId: z.string(),
    status: z.enum(['resolved', 'dismissed']).default('resolved'),
    resolution: z.string().optional(),
  }),
  'system.pause': z.object({}),
  'system.resume': z.object({}),
  'system.stopExecutions': z.object({}),
} as const;

export async function executeCommand(command: string, payload: unknown): Promise<unknown> {
  switch (command) {
    case 'project.start':
      return startProject(parse(schemas['project.start'], payload).projectId);
    case 'project.pause': {
      const input = parse(schemas['project.pause'], payload);
      return pauseProject(input.projectId, input.reason ?? 'human pause');
    }
    case 'project.resume':
      return resumeProject(parse(schemas['project.resume'], payload).projectId);
    case 'project.stopExecution': {
      const input = parse(schemas['project.stopExecution'], payload);
      return stopProjectExecution(input.projectId, input.reason ?? 'human stop');
    }
    case 'execution.stop': {
      const input = parse(schemas['execution.stop'], payload);
      return stopExecution(input.executionId, input.reason ?? 'human stop');
    }
    case 'task.retry':
      return retryTask(parse(schemas['task.retry'], payload).taskId);
    case 'task.skip':
      return skipTask(parse(schemas['task.skip'], payload).taskId);
    case 'task.reorder':
      return reorderTasks(parse(schemas['task.reorder'], payload));
    case 'intervention.resolve': {
      const input = parse(schemas['intervention.resolve'], payload);
      return resolveIntervention(input.interventionId, input.status ?? 'resolved', input.resolution);
    }
    case 'system.pause':
      systemState.pause();
      return systemState.snapshot();
    case 'system.resume':
      systemState.resume();
      kick();
      return systemState.snapshot();
    case 'system.stopExecutions': {
      const active = db.select({ id: t.executions.id }).from(t.executions)
        .where(sql`${t.executions.status} in ('starting','running')`)
        .all();
      for (const execution of active) await executions.stop(execution.id, 'system stop');
      executions.stopAll('system stop');
      return { stopped: active.length };
    }
    default:
      throw new AppError(400, `unknown command: ${command}`, 'unknown_command');
  }
}
