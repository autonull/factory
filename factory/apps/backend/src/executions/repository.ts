import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';

export function listExecutions(limit = 100, projectId?: string) {
  const bounded = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
  const query = db.select().from(t.executions)
    .orderBy(desc(t.executions.startedAt))
    .limit(bounded);
  return (projectId
    ? query.where(eq(t.executions.projectId, projectId))
    : query
  ).all();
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

const OUTPUT_LIMIT = 2_000_000;

// Read only the tail of the log file: loading a whole (up to cap-sized)
// log into memory just to slice it blocks the event loop for every lane.
function readTail(path: string): string {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - OUTPUT_LIMIT);
    const length = size - start;
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, start);
    return buffer.toString('utf8');
  } finally {
    closeSync(fd);
  }
}

export function executionOutput(id: string) {
  const execution = getExecution(id);
  if (execution.outputRef) {
    try {
      const { size } = statSync(execution.outputRef);
      const output = readTail(execution.outputRef);
      return { output, truncated: size > OUTPUT_LIMIT };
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
