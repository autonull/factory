import { desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { db } from '../db/client';
import * as t from '../db/schema';
import { eventLog } from '../events/log';
import { executions } from '../executions/service';
import { kick } from '../runtime';
import { systemState } from './state';

export function buildSnapshot() {
  const projects = db.select().from(t.projects).all();
  const tasks = db.select().from(t.tasks).all();
  const executionsRows = db.select().from(t.executions)
    .orderBy(desc(t.executions.startedAt))
    .limit(100)
    .all();
  const active = db.select().from(t.executions)
    .where(sql`${t.executions.status} in ('starting','running')`)
    .all();
  const mergedExecutions = [...active, ...executionsRows]
    .filter((execution, index, list) => list.findIndex((item) => item.id === execution.id) === index);

  const tasksByProject: Record<string, typeof tasks> = {};
  for (const task of tasks) {
    (tasksByProject[task.projectId] ??= []).push(task);
  }

  const verificationRows = db.select().from(t.verificationRuns)
    .orderBy(desc(t.verificationRuns.startedAt))
    .all();
  const latestVerificationByProject: Record<string, (typeof verificationRows)[number]> = {};
  for (const run of verificationRows) {
    latestVerificationByProject[run.projectId] ??= run;
  }

  return {
    seq: eventLog.maxSeq(),
    system: systemState.snapshot(),
    projects,
    tasksByProject,
    executions: mergedExecutions,
    latestVerificationByProject,
    models: db.select().from(t.models).all(),
    providers: db.select().from(t.providers).all(),
    interventions: db.select().from(t.interventions).where(eq(t.interventions.status, 'open')).all(),
  };
}

export const systemRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/v1/health', async () => ({ ok: true, seq: eventLog.maxSeq() }));

  fastify.get('/api/v1/snapshot', async () => buildSnapshot());

  fastify.get('/api/v1/system', async () => ({
    ...systemState.snapshot(),
    seq: eventLog.maxSeq(),
    activeExecutions: db.select({ id: t.executions.id }).from(t.executions)
      .where(sql`${t.executions.status} in ('starting','running')`)
      .all().length,
  }));

  fastify.post('/api/v1/system/pause', async () => {
    systemState.pause();
    return systemState.snapshot();
  });

  fastify.post('/api/v1/system/resume', async () => {
    systemState.resume();
    kick();
    return systemState.snapshot();
  });

  fastify.post('/api/v1/system/stop-executions', async () => {
    const active = db.select({ id: t.executions.id }).from(t.executions)
      .where(sql`${t.executions.status} in ('starting','running')`)
      .all();
    for (const execution of active) await executions.stop(execution.id, 'system stop');
    executions.stopAll('system stop');
    return { stopped: active.length };
  });
};
