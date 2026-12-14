import { desc, eq, sql } from 'drizzle-orm';
import type { Snapshot } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { eventLog } from '../events/log';
import { systemState } from './state';

export function buildSnapshot() {
  const projects = db.select().from(t.projects).all();
  const tasks = db.select().from(t.tasks).all();
  const executions = db.select().from(t.executions)
    .orderBy(desc(t.executions.startedAt))
    .limit(100)
    .all();
  const active = db.select().from(t.executions)
    .where(sql`${t.executions.status} in ('starting','running')`)
    .all();
  const mergedExecutions = [...active, ...executions]
    .filter((execution, index, list) => list.findIndex((item) => item.id === execution.id) === index);

  const tasksByProject: Record<string, typeof tasks> = {};
  for (const task of tasks) {
    (tasksByProject[task.projectId] ??= []).push(task);
  }

  const verification = db.select().from(t.verificationRuns)
    .orderBy(desc(t.verificationRuns.startedAt))
    .all();
  const latestVerificationByProject: Record<string, (typeof verification)[number]> = {};
  for (const run of verification) latestVerificationByProject[run.projectId] ??= run;

  return {
    seq: eventLog.maxSeq(),
    system: systemState.snapshot(),
    projects,
    tasksByProject,
    executions: mergedExecutions,
    latestVerificationByProject,
    models: db.select().from(t.models).all(),
    providers: db.select().from(t.providers).all(),
    interventions: db.select().from(t.interventions)
      .where(eq(t.interventions.status, 'open'))
      .all(),
    maintenanceJobs: db.select().from(t.maintenanceJobs).all(),
  } as Snapshot;
}
