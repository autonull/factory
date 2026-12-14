import { eq, sql } from 'drizzle-orm';
import { db, sqlite } from '../db/client';
import * as t from '../db/schema';
import { flushAllOutput } from '../events/coalesce';
import { executions } from '../executions/service';
import { selector } from '../models/selector';
import { seedModels } from '../models/seed';
import { reconciler } from '../orchestration/reconciler';
import { systemState } from './state';
import { stopBackups } from './backup';

function killOrphan(pid: number | null) {
  if (!pid) return;
  const signal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig);
    } catch {
      try {
        process.kill(pid, sig);
      } catch {
        // Process already gone.
      }
    }
  };
  signal('SIGTERM');
  setTimeout(() => signal('SIGKILL'), 5_000).unref();
}

export function recover() {
  const running = db.select().from(t.executions)
    .where(sql`${t.executions.status} in ('starting','running')`)
    .all();
  for (const execution of running) {
    killOrphan(execution.pid);
    db.update(t.executions).set({
      status: 'crashed',
      error: 'recovered after restart',
      endedAt: new Date(),
    }).where(eq(t.executions.id, execution.id)).run();
    selector.releaseForExecution(execution.id);
  }

  db.update(t.projects).set({
    state: 'idle',
    currentTaskId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
    updatedAt: new Date(),
  }).where(sql`${t.projects.state} in (
    'selecting','preparing','executing','checking','reviewing','verifying','committing','advancing'
  )`).run();

  db.update(t.tasks).set({
    status: 'pending',
    currentExecutionId: null,
    updatedAt: new Date(),
  }).where(sql`${t.tasks.status} in ('active','checking','reviewing','verifying')`).run();

  db.update(t.verificationRuns).set({
    status: 'error',
    endedAt: new Date(),
    summary: { v: 1, suites: [], note: 'interrupted by restart' },
  }).where(eq(t.verificationRuns.status, 'running')).run();

  const tasks = db.select().from(t.tasks).all();
  for (const task of tasks) {
    if (task.meta.review?.outcome === 'pending') {
      db.update(t.tasks).set({
        meta: { ...task.meta, review: { ...task.meta.review, outcome: 'error' } },
        updatedAt: new Date(),
      }).where(eq(t.tasks.id, task.id)).run();
    }
  }

  selector.recomputeConcurrency();
  seedModels();
}

export async function shutdown(signal: string) {
  systemState.stop();
  reconciler.stop();
  stopBackups();
  await executions.stopAll(signal);
  flushAllOutput();
  const running = db.select().from(t.executions)
    .where(sql`${t.executions.status} in ('starting','running')`)
    .all();
  for (const execution of running) {
    db.update(t.executions).set({
      status: 'crashed',
      error: `shutdown: ${signal}`,
      endedAt: new Date(),
    }).where(eq(t.executions.id, execution.id)).run();
    selector.releaseForExecution(execution.id);
  }
  sqlite.close();
}
