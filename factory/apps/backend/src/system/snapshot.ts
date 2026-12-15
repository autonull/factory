import { and, desc, eq, inArray, max, notInArray } from 'drizzle-orm';
import { ACTIVE_EXEC_STATUSES, TERMINAL_TURN_STATUSES } from '@factory/shared';
import type { Snapshot } from '@factory/shared';
import { env } from '../config';
import { db } from '../db/client';
import * as t from '../db/schema';
import { eventLog } from '../events/log';
import { preflightSnapshot } from './preflight';
import { systemState } from './state';

const TERMINAL_TASKS_PER_PROJECT = 50;

export function buildSnapshot() {
  const projects = db.select().from(t.projects).all();

  // Snapshot cost must stay bounded as history grows: all live tasks plus a
  // capped tail of terminal tasks per project (the lane shows recent history).
  const tasks = db.select().from(t.turns)
    .where(notInArray(t.turns.status, TERMINAL_TURN_STATUSES))
    .all();
  for (const project of projects) {
    tasks.push(...db.select().from(t.turns)
      .where(and(eq(t.turns.projectId, project.id),
        inArray(t.turns.status, TERMINAL_TURN_STATUSES)))
      .orderBy(desc(t.turns.updatedAt))
      .limit(TERMINAL_TASKS_PER_PROJECT)
      .all());
  }
  const turnsByProject: Record<string, typeof tasks> = {};
  for (const task of tasks) {
    (turnsByProject[task.projectId] ??= []).push(task);
  }

  const executions = db.select().from(t.executions)
    .orderBy(desc(t.executions.startedAt))
    .limit(100)
    .all();
  const active = db.select().from(t.executions)
    .where(inArray(t.executions.status, ACTIVE_EXEC_STATUSES))
    .all();
  const mergedExecutions = [...active, ...executions]
    .filter((execution, index, list) => list.findIndex((item) => item.id === execution.id) === index);

  // Latest verification run per project only (SQL-side, not all runs).
  const latestVerificationByProject: Snapshot['latestVerificationByProject'] = {};
  const latestStarts = db.select({
    projectId: t.verificationRuns.projectId,
    latest: max(t.verificationRuns.startedAt),
  }).from(t.verificationRuns)
    .groupBy(t.verificationRuns.projectId)
    .all();
  for (const row of latestStarts) {
    if (!row.latest) continue;
    const run = db.select().from(t.verificationRuns)
      .where(and(
        eq(t.verificationRuns.projectId, row.projectId),
        eq(t.verificationRuns.startedAt, row.latest),
      ))
      .orderBy(desc(t.verificationRuns.startedAt))
      .get();
    if (run) latestVerificationByProject[row.projectId] = run;
  }

  const preflight = preflightSnapshot();
  return {
    seq: eventLog.maxSeq(),
    system: {
      ...systemState.snapshot(),
      allowModelChangeInSession: env.FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION,
      preflight: preflight
        ? {
            ok: preflight.ok,
            at: preflight.at,
            failed: preflight.checks.filter((check) => check.critical && !check.ok)
              .map((check) => check.name),
          }
        : null,
    },
    projects,
    turnsByProject,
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
