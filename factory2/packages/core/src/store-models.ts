import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';

const newId = () => randomUUID();
type RawModelRow = Omit<ModelRow, 'enabled'> & { enabled: number };
export interface ModelRow {
  id: string;
  identifier: string;
  enabled: boolean;
  priority: number;
  cooldown_until: number | null;
  created_at: number;
}
const toModel = (row: RawModelRow): ModelRow => ({ ...row, enabled: Boolean(row.enabled) });

export function seedModelQueue(db: Database, identifiers: string[]): void {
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
export function listModels(db: Database): ModelRow[] {
  const rows = db.prepare('SELECT * FROM models ORDER BY priority, created_at, id')
    .all() as unknown as RawModelRow[];
  return rows.map(toModel);
}
export function getModelByIdentifier(db: Database, identifier: string): ModelRow | undefined {
  const row = db.prepare('SELECT * FROM models WHERE identifier = ?')
    .get(identifier) as RawModelRow | undefined;
  return row ? toModel(row) : undefined;
}
export function requireModel(db: Database, id: string): ModelRow {
  const row = db.prepare('SELECT * FROM models WHERE id = ?')
    .get(id) as RawModelRow | undefined;
  if (!row) throw new Error('model not found');
  return toModel(row);
}
function nextModelPriority(db: Database): number {
  return (db.prepare('SELECT COALESCE(MAX(priority), -1) + 1 AS priority FROM models')
    .get() as { priority: number }).priority;
}
export function addModelRow(db: Database, identifier: string): ModelRow {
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
export function removeModelRow(db: Database, id: string): ModelRow {
  const model = requireModel(db, id);
  db.transaction(() => {
    db.prepare('DELETE FROM models WHERE id = ?').run(id);
    db.prepare('UPDATE projects SET model = NULL WHERE model = ?').run(model.identifier);
  })();
  return model;
}
export function addModels(db: Database, identifiers: string[]): { added: string[]; skipped: string[] } {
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
export function clearAllModels(db: Database): number {
  let deleted = 0;
  db.transaction(() => {
    deleted = db.prepare('DELETE FROM models').run().changes;
    db.prepare('UPDATE projects SET model = NULL WHERE model IS NOT NULL').run();
  })();
  return deleted;
}
export function setModelEnabled(db: Database, id: string, enabled: boolean): ModelRow {
  requireModel(db, id);
  db.prepare('UPDATE models SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
  return requireModel(db, id);
}
export function reorderModels(db: Database, ids: string[]): void {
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
export function reorderTasks(db: Database, projectId: string, ids: string[]): void {
  const all = db.prepare("SELECT id FROM tasks WHERE project_id = ? AND status = 'queued' ORDER BY priority, created_at")
    .all(projectId) as { id: string }[];
  if (ids.length !== all.length || new Set(ids).size !== ids.length) {
    throw new Error('ids must list every queued task once');
  }
  const update = db.prepare('UPDATE tasks SET priority = ? WHERE id = ?');
  db.transaction(() => {
    ids.forEach((id, index) => {
      const task = db.prepare('SELECT project_id, status FROM tasks WHERE id = ?').get(id) as { project_id: string; status: string } | undefined;
      if (!task || task.project_id !== projectId || task.status !== 'queued') {
        throw new Error(`task ${id} not found or not queued in project ${projectId}`);
      }
      update.run(index, id);
    });
  })();
}
export function setModelCooldown(db: Database, identifier: string, until: number): boolean {
  return db.prepare('UPDATE models SET cooldown_until = ? WHERE identifier = ?')
    .run(until, identifier).changes > 0;
}
export function clearModelCooldown(db: Database, identifier: string): boolean {
  return db.prepare('UPDATE models SET cooldown_until = NULL WHERE identifier = ? AND cooldown_until IS NOT NULL')
    .run(identifier).changes > 0;
}
