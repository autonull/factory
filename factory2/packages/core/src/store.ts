import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';

type Db = Database.Database;

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function resolveDbPath(dbPath?: string): string {
  return isAbsolute(dbPath ?? '')
    ? dbPath!
    : resolve(root, dbPath ?? process.env.DB_PATH ?? 'data/factory2.db');
}

export function createDb(dbPath?: string): Db {
  const DB_PATH = resolveDbPath(dbPath);

  mkdirSync(dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      repo_path TEXT NOT NULL UNIQUE,
      session_id TEXT,
      model TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'plan',
      path TEXT,
      prompt TEXT,
      dispatch TEXT NOT NULL DEFAULT 'continue',
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      session_id TEXT,
      pid INTEGER,
      error TEXT,
      output TEXT NOT NULL DEFAULT '',
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT,
      task_id TEXT,
      run_id TEXT,
      type TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      payload TEXT,
      ts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS models (
      id TEXT PRIMARY KEY,
      identifier TEXT NOT NULL UNIQUE,
      enabled INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 0,
      cooldown_until INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS runs_task_idx ON runs(task_id, started_at);
    CREATE INDEX IF NOT EXISTS events_project_idx ON events(project_id, id);
    CREATE INDEX IF NOT EXISTS models_priority_idx ON models(priority, created_at);
  `);
  ensureColumns(db, 'projects', { model: 'TEXT' });
  ensureColumns(db, 'tasks', {
    dispatch: "TEXT NOT NULL DEFAULT 'continue'",
    plan_path: 'TEXT',
    source_prompt: 'TEXT',
    iteration: 'INTEGER NOT NULL DEFAULT 1',
    priority: 'INTEGER NOT NULL DEFAULT 0',
  });
  ensureColumns(db, 'runs', {
    model: 'TEXT',
    context_tokens: 'INTEGER',
    context_window: 'INTEGER',
  });

  return db;
}

/** Additive schema growth without migrations: add missing columns only. */
function ensureColumns(db: Db, table: string, columns: Record<string, string>) {
  const have = new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name),
  );
  for (const [name, ddl] of Object.entries(columns)) {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
  }
}

export const DISPATCHES = ['continue', 'fresh', 'fork'] as const;
export type Dispatch = (typeof DISPATCHES)[number];

export type TaskStatus = 'queued' | 'pending' | 'running' | 'done' | 'failed' | 'stopped';
export type TaskKind = 'plan' | 'prompt';
export type RunStatus = 'running' | 'done' | 'failed' | 'stopped' | 'yielded';
export type EventLevel = 'info' | 'warn' | 'error';

export interface ProjectRow {
  id: string;
  name: string;
  repo_path: string;
  session_id: string | null;
  model: string | null;
  created_at: number;
}

export interface TaskRow {
  id: string;
  project_id: string;
  kind: TaskKind;
  path: string | null;
  prompt: string | null;
  dispatch: Dispatch;
  status: TaskStatus;
  error: string | null;
  plan_path: string | null;
  source_prompt: string | null;
  iteration: number;
  priority: number;
  created_at: number;
  updated_at: number;
}

export interface RunRow {
  id: string;
  task_id: string;
  project_id: string;
  status: RunStatus;
  session_id: string | null;
  pid: number | null;
  error: string | null;
  model: string | null;
  context_tokens: number | null;
  context_window: number | null;
  started_at: number;
  ended_at: number | null;
}

export interface ModelRow {
  id: string;
  identifier: string;
  enabled: boolean;
  priority: number;
  cooldown_until: number | null;
  created_at: number;
}

export interface EventRow {
  id: number;
  project_id: string | null;
  task_id: string | null;
  run_id: string | null;
  type: string;
  level: EventLevel;
  payload: unknown;
  ts: number;
}

export interface EventFields {
  projectId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  level?: EventLevel;
  payload?: unknown;
}

export interface Snapshot {
  projects: ProjectRow[];
  tasks: TaskRow[];
  runs: RunRow[];
  model: string;
  models: ModelRow[];
}

export const newId = () => randomUUID();

const getProject = (db: Db, id: string) =>
  db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;

export function requireProject(db: Db, id: string): ProjectRow {
  const project = getProject(db, id);
  if (!project) throw new Error('project not found');
  return project;
}

const getTask = (db: Db, id: string) =>
  db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;

export function requireTask(db: Db, id: string): TaskRow {
  const task = getTask(db, id);
  if (!task) throw new Error('task not found');
  return task;
}

/** Insert a new queued task row. Centralizes the tasks INSERT so callers
 * (addTask, continuation scheduling) cannot drift out of sync on columns. */
export function insertTask(db: Db, fields: {
  id: string;
  project_id: string;
  kind: TaskKind;
  path: string | null;
  prompt: string | null;
  dispatch: Dispatch;
  plan_path: string | null;
  source_prompt: string | null;
  iteration: number;
  created_at: number;
  updated_at: number;
}): void {
  db.prepare(`INSERT INTO tasks (id, project_id, kind, path, prompt, dispatch, status, plan_path, source_prompt, iteration, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`).run(
    fields.id, fields.project_id, fields.kind, fields.path, fields.prompt, fields.dispatch,
    fields.plan_path, fields.source_prompt, fields.iteration, fields.created_at, fields.updated_at,
  );
}

type RawModelRow = Omit<ModelRow, 'enabled'> & { enabled: number };

const toModel = (row: RawModelRow): ModelRow => ({ ...row, enabled: Boolean(row.enabled) });

export function seedModelQueue(db: Db, identifiers: string[]): void {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM models').get() as { n: number }).n;
  if (count > 0) return;
  const insert = db.prepare(
    'INSERT INTO models (id, identifier, enabled, priority, created_at) VALUES (?, ?, 1, ?, ?)',
  );
  const now = Date.now();
  const seen = new Set<string>();
  let priority = 0;
  db.transaction(() => {
    for (const raw of identifiers) {
      const identifier = raw.trim();
      if (!identifier || seen.has(identifier)) continue;
      seen.add(identifier);
      insert.run(newId(), identifier, priority, now);
      priority += 1;
    }
  })();
}

export function listModels(db: Db): ModelRow[] {
  const rows = db.prepare('SELECT * FROM models ORDER BY priority, created_at, id')
    .all() as unknown as RawModelRow[];
  return rows.map(toModel);
}

/** All queued tasks joined with their project repo path, in queue order. */
export interface QueuedTaskWithRepo extends TaskRow {
  repo_path: string;
}
export function listQueuedTasks(db: Db): QueuedTaskWithRepo[] {
  return db.prepare(
    `SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
     WHERE t.status = 'queued' ORDER BY t.priority, t.created_at`,
  ).all() as unknown as QueuedTaskWithRepo[];
}

export function getModelByIdentifier(db: Db, identifier: string): ModelRow | undefined {
  const row = db.prepare('SELECT * FROM models WHERE identifier = ?')
    .get(identifier) as RawModelRow | undefined;
  return row ? toModel(row) : undefined;
}

export function requireModel(db: Db, id: string): ModelRow {
  const row = db.prepare('SELECT * FROM models WHERE id = ?').get(id) as RawModelRow | undefined;
  if (!row) throw new Error('model not found');
  return toModel(row);
}

/** Next priority to assign: one above the current maximum (or 0 when empty). */
function nextModelPriority(db: Db): number {
  return (db.prepare('SELECT COALESCE(MAX(priority), -1) + 1 AS priority FROM models')
    .get() as { priority: number }).priority;
}

export function addModelRow(db: Db, identifier: string): ModelRow {
  const value = identifier.trim();
  if (!value) throw new Error('identifier required');
  if (getModelByIdentifier(db, value)) throw new Error(`already in the model queue: ${value}`);
  const id = newId();
  const priority = nextModelPriority(db);
  const now = Date.now();
  db.prepare('INSERT INTO models (id, identifier, enabled, priority, created_at) VALUES (?, ?, 1, ?, ?)')
    .run(id, value, priority, now);
  return requireModel(db, id);
}

export function removeModelRow(db: Db, id: string): ModelRow {
  const model = requireModel(db, id);
  db.transaction(() => {
    db.prepare('DELETE FROM models WHERE id = ?').run(id);
    db.prepare('UPDATE projects SET model = NULL WHERE model = ?').run(model.identifier);
  })();
  return model;
}

/** Add many models at once, skipping identifiers already queued (and duplicates within the input). */
export function addModels(db: Db, identifiers: string[]): { added: string[]; skipped: string[] } {
  const added: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  const insert = db.prepare(
    'INSERT INTO models (id, identifier, enabled, priority, created_at) VALUES (?, ?, 1, ?, ?)',
  );
  let priority = nextModelPriority(db);
  const now = Date.now();
  const clean = identifiers.map((value) => String(value ?? '').trim()).filter(Boolean);
  if (!clean.length) throw new Error('identifiers required');
  db.transaction(() => {
    for (const identifier of clean) {
      if (seen.has(identifier) || getModelByIdentifier(db, identifier)) {
        skipped.push(identifier);
        continue;
      }
      seen.add(identifier);
      insert.run(newId(), identifier, priority, now);
      priority += 1;
      added.push(identifier);
    }
  })();
  return { added, skipped };
}

/** Remove every model from the queue and clear matching lane preferences. */
export function clearAllModels(db: Db): number {
  let deleted = 0;
  db.transaction(() => {
    deleted = db.prepare('DELETE FROM models').run().changes;
    db.prepare('UPDATE projects SET model = NULL WHERE model IS NOT NULL').run();
  })();
  return deleted;
}

export function setModelEnabled(db: Db, id: string, enabled: boolean): ModelRow {
  requireModel(db, id);
  db.prepare('UPDATE models SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
  return requireModel(db, id);
}

export function reorderModels(db: Db, ids: string[]): void {
  const all = listModels(db);
  if (ids.length !== all.length || new Set(ids).size !== ids.length) {
    throw new Error('ids must list every model once');
  }
  const update = db.prepare('UPDATE models SET priority = ? WHERE id = ?');
  db.transaction(() => {
    ids.forEach((id, index) => {
      requireModel(db, id);
      update.run(index, id);
    });
  })();
}

export function reorderTasks(db: Db, projectId: string, ids: string[]): void {
  const all = db.prepare("SELECT id FROM tasks WHERE project_id = ? AND status = 'queued' ORDER BY priority, created_at")
    .all(projectId) as { id: string }[];
  if (ids.length !== all.length || new Set(ids).size !== ids.length) {
    throw new Error('ids must list every queued task once');
  }
  const update = db.prepare('UPDATE tasks SET priority = ? WHERE id = ?');
  db.transaction(() => {
    ids.forEach((id, index) => {
      // Verify task belongs to project and is queued
      const task = db.prepare('SELECT project_id, status FROM tasks WHERE id = ?').get(id) as { project_id: string; status: string } | undefined;
      if (!task || task.project_id !== projectId || task.status !== 'queued') {
        throw new Error(`task ${id} not found or not queued in project ${projectId}`);
      }
      update.run(index, id);
    });
  })();
}

export function setModelCooldown(db: Db, identifier: string, until: number): boolean {
  return db.prepare('UPDATE models SET cooldown_until = ? WHERE identifier = ?')
    .run(until, identifier).changes > 0;
}

export function clearModelCooldown(db: Db, identifier: string): boolean {
  return db.prepare('UPDATE models SET cooldown_until = NULL WHERE identifier = ? AND cooldown_until IS NOT NULL')
    .run(identifier).changes > 0;
}

export function recordEvent(
  db: Db,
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
  db: Db,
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

export interface ModelHealth {
  identifier: string;
  runsTotal: number;
  runsDone: number;
  runsFailed: number;
  runsStopped: number;
  lastError: string | null;
  lastRunAt: number | null;
}

export function modelHealth(db: Db): ModelHealth[] {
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

export function snapshot(db: Db, model: string): Snapshot {
  return {
    projects: db.prepare('SELECT * FROM projects ORDER BY created_at').all() as unknown as ProjectRow[],
    tasks: db.prepare('SELECT * FROM tasks ORDER BY created_at').all() as unknown as TaskRow[],
    runs: db
      .prepare(
        `SELECT id, task_id, project_id, status, session_id, pid, error, model,
                context_tokens, context_window, started_at, ended_at
       FROM runs ORDER BY started_at DESC LIMIT 100`,
      )
      .all() as unknown as RunRow[],
    model,
    models: listModels(db),
  };
}