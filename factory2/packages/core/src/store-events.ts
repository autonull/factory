import { appendFileSync } from 'node:fs';
import type { Database } from 'better-sqlite3';
import type { EventRow, EventFields } from './store.js';
import { listModels } from './store-models.js';

export interface ModelHealth {
  identifier: string;
  runsTotal: number;
  runsDone: number;
  runsFailed: number;
  runsStopped: number;
  lastError: string | null;
  lastRunAt: number | null;
}
export function recordEvent(
  db: Database,
  type: string,
  fields: EventFields = {},
  retention: number,
): EventRow {
  const ts = Date.now();
  const level = fields.level ?? 'info';
  const payload = fields.payload ?? null;
  const info = db
    .prepare(
      `INSERT INTO events (project_id, task_id, run_id, type, level, payload, ts)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      fields.projectId ?? null,
      fields.taskId ?? null,
      fields.runId ?? null,
      type,
      level,
      JSON.stringify(payload),
      ts,
    );
  db.prepare(
    'DELETE FROM events WHERE id <= (SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET ?)',
  ).run(retention);
  const entry: EventRow = {
    id: Number(info.lastInsertRowid),
    project_id: fields.projectId ?? null,
    task_id: fields.taskId ?? null,
    run_id: fields.runId ?? null,
    type,
    level,
    payload,
    ts,
  };
  const eventLog = process.env.FACTORY_EVENT_LOG;
  if (eventLog) {
    try { appendFileSync(eventLog, `${JSON.stringify(entry)}\n`); } catch { /* optional log */ }
  }
  return entry;
}
export function listEvents(
  db: Database,
  filters: { projectId?: string; level?: string; limit?: number } = {},
): EventRow[] {
  const where: string[] = [];
  const args: Array<string | number> = [];
  if (filters.projectId) {
    where.push('project_id = ?');
    args.push(filters.projectId);
  }
  if (filters.level) {
    where.push('level = ?');
    args.push(filters.level);
  }
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 2000);
  const rows = db
    .prepare(
      `SELECT * FROM events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY id DESC LIMIT ?`,
    )
    .all(...args, limit) as unknown as Array<
    Omit<EventRow, 'payload'> & { payload: string | null }
  >;
  return rows.map((row) => ({
    ...row,
    payload: row.payload ? (JSON.parse(row.payload) as unknown) : null,
  }));
}
export function modelHealth(db: Database): ModelHealth[] {
  const models = listModels(db);
  const rows = db.prepare(
    `SELECT model, status, error, started_at
     FROM runs
     WHERE model IS NOT NULL
     ORDER BY started_at DESC`
  ).all() as Array<{ model: string; status: string; error: string | null; started_at: number }>;
  const byModel = new Map<string, ModelHealth>();
  for (const m of models) {
    byModel.set(m.identifier, {
      identifier: m.identifier,
      runsTotal: 0,
      runsDone: 0,
      runsFailed: 0,
      runsStopped: 0,
      lastError: null,
      lastRunAt: null,
    });
  }
  for (const r of rows) {
    const h = byModel.get(r.model);
    if (!h) continue;
    h.runsTotal += 1;
    if (r.status === 'done') h.runsDone += 1;
    else if (r.status === 'failed') h.runsFailed += 1;
    else if (r.status === 'stopped') h.runsStopped += 1;
    if (r.error && !h.lastError) h.lastError = r.error;
    if (!h.lastRunAt) h.lastRunAt = r.started_at;
  }
  return models.map((m) => byModel.get(m.identifier) ?? {
    identifier: m.identifier,
    runsTotal: 0,
    runsDone: 0,
    runsFailed: 0,
    runsStopped: 0,
    lastError: null,
    lastRunAt: null,
  });
}
