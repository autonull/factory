import { statSync } from 'node:fs';
import { ACTIVE_EXEC_STATUSES } from '@factory/shared';
import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import { db } from '../db/client';
import { readTail } from '../files';
import * as t from '../db/schema';
import { loadExecution, boundedLimit } from '../db/queries';
import { AppError } from '../errors';

export function listExecutions(limit = 100, projectId?: string) {
  const bounded = boundedLimit(limit, 100);
  const query = db.select().from(t.executions)
    .orderBy(desc(t.executions.startedAt))
    .limit(bounded);
  return (projectId
    ? query.where(eq(t.executions.projectId, projectId))
    : query
  ).all();
}

export function getExecution(id: string) {
  const execution = loadExecution(id);
  if (!execution) throw new AppError(404, 'execution not found', 'not_found');
  return execution;
}

export function activeExecutions() {
  return db.select().from(t.executions)
    .where(inArray(t.executions.status, ACTIVE_EXEC_STATUSES))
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

const OUTPUT_LIMIT = 2_000_000;

export function executionOutput(id: string) {
  const execution = getExecution(id);
  if (execution.outputRef) {
    try {
      const { size } = statSync(execution.outputRef);
      // Read only the tail: loading a whole (up to cap-sized) log into
      // memory just to slice it blocks the event loop for every lane.
      const output = readTail(execution.outputRef, OUTPUT_LIMIT);
      if (output !== null) return { output, truncated: size > OUTPUT_LIMIT };
    } catch {
      // The log file was pruned; fall back to streamed output events.
    }
  }
  // Events fallback: newest chunks only, accumulated under a byte budget
  // (never materialize an execution's whole streamed history), then
  // re-ordered for display.
  const rows = db.select({ payload: t.events.payload }).from(t.events)
    .where(and(
      eq(t.events.executionId, id),
      eq(t.events.type, 'execution.output'),
    ))
    .orderBy(desc(t.events.id))
    .limit(5_000)
    .all();
  const parts: string[] = [];
  let bytes = 0;
  for (const row of rows) {
    const chunk = (row.payload as { chunk?: string } | null)?.chunk ?? '';
    bytes += chunk.length;
    parts.push(chunk);
    if (bytes >= OUTPUT_LIMIT) break;
  }
  parts.reverse();
  const output = parts.join('');
  return {
    output: output.length > OUTPUT_LIMIT ? output.slice(-OUTPUT_LIMIT) : output,
    truncated: parts.length < rows.length || output.length > OUTPUT_LIMIT,
  };
}
