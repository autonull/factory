import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const DB_PATH = isAbsolute(process.env.DB_PATH ?? '')
  ? process.env.DB_PATH!
  : resolve(root, process.env.DB_PATH ?? 'data/factory2.db');

mkdirSync(dirname(DB_PATH), { recursive: true });
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    repo_path TEXT NOT NULL UNIQUE,
    session_id TEXT,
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

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed';
export type TaskKind = 'plan' | 'prompt';
export type Dispatch = 'fresh' | 'continue' | 'fork';
export type RunStatus = 'running' | 'done' | 'failed';
export type EventLevel = 'info' | 'warn' | 'error';

export interface ProjectRow {
  id: string;
  name: string;
  repo_path: string;
  session_id: string | null;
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
export interface RunWithOutput extends RunRow {
  output: string;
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

export const DISPATCHES: readonly Dispatch[] = ['continue', 'fresh', 'fork'];
export const newId = () => randomUUID();

export function event(type: string, fields: {
  projectId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  level?: EventLevel;
  payload?: unknown;
} = {}): EventRow {
  const ts = Date.now();
  const level = fields.level ?? 'info';
  const payload = fields.payload ?? null;
  const info = db.prepare(`INSERT INTO events (project_id, task_id, run_id, type, level, payload, ts)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    fields.projectId ?? null, fields.taskId ?? null, fields.runId ?? null,
    type, level, JSON.stringify(payload), ts,
  );
  // Keep the log bounded: drop anything older than the newest 2000 events.
  db.prepare('DELETE FROM events WHERE id <= (SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET 2000)').run();
  return {
    id: Number(info.lastInsertRowid),
    project_id: fields.projectId ?? null,
    task_id: fields.taskId ?? null,
    run_id: fields.runId ?? null,
    type,
    level,
    payload,
    ts,
  };
}

export function events(filters: { projectId?: string; level?: string; limit?: number } = {}): EventRow[] {
  const where: string[] = [];
  const args: Array<string | number> = [];
  if (filters.projectId) { where.push('project_id = ?'); args.push(filters.projectId); }
  if (filters.level) { where.push('level = ?'); args.push(filters.level); }
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 2000);
  const rows = db.prepare(`SELECT * FROM events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY id DESC LIMIT ?`).all(...args, limit) as unknown as Array<Omit<EventRow, 'payload'> & { payload: string | null }>;
  return rows.map((row) => ({
    ...row,
    payload: row.payload ? JSON.parse(row.payload) as unknown : null,
  }));
}

export function snapshot(model: string) {
  return {
    projects: db.prepare('SELECT * FROM projects ORDER BY created_at').all() as unknown as ProjectRow[],
    tasks: db.prepare('SELECT * FROM tasks ORDER BY created_at').all() as unknown as TaskRow[],
    runs: db.prepare(`SELECT id, task_id, project_id, status, session_id, pid, error, started_at, ended_at
      FROM runs ORDER BY started_at DESC LIMIT 100`).all() as unknown as RunRow[],
    model,
  };
}
