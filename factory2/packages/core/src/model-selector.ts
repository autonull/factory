import type { FactoryConfig } from './config.js';
import type { Database } from 'better-sqlite3';
import type { ModelRow } from './store.js';

export interface ModelChoice {
  model: string | null;
  waitingFor: string | null;
  waitMs: number;
  until: number | null;
}

export interface ModelSelectorDeps {
  db: Database;
  config: FactoryConfig;
}

function listModelsFromDb(db: Database): ModelRow[] {
  return db.prepare('SELECT * FROM models ORDER BY priority, created_at, id')
    .all() as unknown as ModelRow[];
}

function getModelByIdentifierFromDb(db: Database, identifier: string): ModelRow | undefined {
  const row = db.prepare('SELECT * FROM models WHERE identifier = ?')
    .get(identifier) as (Omit<ModelRow, 'enabled'> & { enabled: number }) | undefined;
  return row ? { ...row, enabled: Boolean(row.enabled) } : undefined;
}

export function modelCandidates(
  db: Database,
  projectModel: string | null,
  config: FactoryConfig,
): string[] {
  let queue = listModelsFromDb(db);
  if (queue.length === 0) {
    queue = [config.model, ...config.fallbackModels]
      .filter((identifier): identifier is string => Boolean(identifier))
      .map((identifier, index) => ({
        id: `env-${index}`,
        identifier,
        enabled: true,
        priority: index,
        cooldown_until: null,
        created_at: 0,
      }));
  }
  const byName = new Map(queue.map((model) => [model.identifier, model]));
  const enabled = queue
    .filter((model) => model.enabled)
    .toSorted((left, right) => left.priority - right.priority || left.created_at - right.created_at)
    .map((model) => model.identifier);
  const candidates: string[] = [];
  const add = (identifier: string | null) => {
    if (!identifier) return;
    const row = byName.get(identifier);
    if (row && !row.enabled) return;
    if (!candidates.includes(identifier)) candidates.push(identifier);
  };
  add(projectModel);
  for (const identifier of enabled) add(identifier);
  return candidates;
}

function cooldownUntil(db: Database, identifier: string, legacyCooldowns: Map<string, number>): number {
  const model = getModelByIdentifierFromDb(db, identifier);
  return model ? model.cooldown_until ?? 0 : legacyCooldowns.get(identifier) ?? 0;
}

export interface ModelSelector {
  nextModel(
    projectModel: string | null,
    exclude: Set<string>,
    legacyCooldowns: Map<string, number>,
  ): ModelChoice;
  noteFailure(identifier: string, legacyCooldowns: Map<string, number>): number;
  noteSuccess(identifier: string, legacyCooldowns: Map<string, number>): void;
}

export function createModelSelector(deps: ModelSelectorDeps): ModelSelector {
  return {
    nextModel(
      projectModel: string | null,
      exclude: Set<string>,
      legacyCooldowns: Map<string, number>,
    ): ModelChoice {
      const now = Date.now();
      const candidates = modelCandidates(deps.db, projectModel, deps.config).filter((model) => !exclude.has(model));
      if (candidates.length === 0) return { model: null, waitingFor: null, waitMs: 0, until: null };
      const ready = candidates.find((model) => cooldownUntil(deps.db, model, legacyCooldowns) <= now);
      if (ready) return { model: ready, waitingFor: null, waitMs: 0, until: null };
      let waitingFor = candidates[0]!;
      let until = cooldownUntil(deps.db, waitingFor, legacyCooldowns);
      for (const model of candidates) {
        const end = cooldownUntil(deps.db, model, legacyCooldowns);
        if (end < until) { waitingFor = model; until = end; }
      }
      return { model: null, waitingFor, waitMs: Math.max(1, until - now), until };
    },
    noteFailure(identifier: string, legacyCooldowns: Map<string, number>): number {
      const until = Date.now() + deps.config.cooldownMs;
      const updated = deps.db.prepare('UPDATE models SET cooldown_until = ? WHERE identifier = ?')
        .run(until, identifier).changes > 0;
      if (!updated) legacyCooldowns.set(identifier, until);
      return until;
    },
    noteSuccess(identifier: string, legacyCooldowns: Map<string, number>): void {
      const updated = deps.db.prepare('UPDATE models SET cooldown_until = NULL WHERE identifier = ? AND cooldown_until IS NOT NULL')
        .run(identifier).changes > 0;
      if (!updated) legacyCooldowns.delete(identifier);
    },
  };
}