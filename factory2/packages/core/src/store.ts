import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';

type Db = Database.Database;

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function createDb(dbPath?: string): Db {
  const DB_PATH = isAbsolute(dbPath ?? '')
    ? dbPath!
    : resolve(root, dbPath ?? process.env.DB_PATH ?? 'data/factory2.db');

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
    CREATE INDEX IF NOT EXISTS runs_task_idx ON runs(task_id, started_at);
    CREATE INDEX IF NOT EXISTS events_project_idx ON events(project_id, id);
  `);
  ensureColumns(db, 'projects', { model: 'TEXT' });
  ensureColumns(db, 'tasks', {
    dispatch: "TEXT NOT NULL DEFAULT 'continue'",
    plan_path: 'TEXT',
    source_prompt: 'TEXT',
    iteration: 'INTEGER NOT NULL DEFAULT 1',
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

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'stopped';
export type TaskKind = 'plan' | 'prompt';
export type RunStatus = 'running' | 'done' | 'failed' | 'stopped';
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
  started_at: number;
  ended_at: number | null;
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

export function snapshot(db: Db, model: string): Snapshot {
  return {
    projects: db.prepare('SELECT * FROM projects ORDER BY created_at').all() as unknown as ProjectRow[],
    tasks: db.prepare('SELECT * FROM tasks ORDER BY created_at').all() as unknown as TaskRow[],
    runs: db
      .prepare(
        `SELECT id, task_id, project_id, status, session_id, pid, error, started_at, ended_at
       FROM runs ORDER BY started_at DESC LIMIT 100`,
      )
      .all() as unknown as RunRow[],
    model,
  };
}