import { readFileSync } from 'node:fs';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';

export function listExecutions(limit = 100) {
  return db.select().from(t.executions)
    .orderBy(desc(t.executions.startedAt))
    .limit(limit)
    .all();
}

export function getExecution(id: string) {
  const execution = db.select().from(t.executions).where(eq(t.executions.id, id)).get();
  if (!execution) throw new AppError(404, 'execution not found', 'not_found');
  return execution;
}

export function activeExecutions() {
  return db.select().from(t.executions)
    .where(sql`${t.executions.status} in ('starting','running')`)
    .all();
}

export function executionEvents(id: string, after = 0) {
  return db.select().from(t.events)
    .where(and(
      eq(t.events.executionId, id),
      gt(t.events.id, after),
    ))
    .orderBy(t.events.id)
    .limit(1000)
    .all();
}

export function executionOutput(id: string) {
  const execution = getExecution(id);
  if (execution.outputRef) {
    try {
      return { output: readFileSync(execution.outputRef, 'utf8').slice(0, 2_000_000) };
    } catch {
      // The log file was pruned; fall back to streamed output events.
    }
  }
  const rows = db.select({ payload: t.events.payload }).from(t.events)
    .where(and(
      eq(t.events.executionId, id),
      eq(t.events.type, 'execution.output'),
    ))
    .orderBy(t.events.id)
    .all();
  const output = rows
    .map((row) => (row.payload as { chunk?: string } | null)?.chunk ?? '')
    .join('')
    .slice(0, 2_000_000);
  return { output };
}
