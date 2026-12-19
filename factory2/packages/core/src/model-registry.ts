import type { Database } from 'better-sqlite3';
import { execa } from 'execa';
import type { FactoryConfig } from './config.js';
import type { ModelRow } from './store.js';

export interface ModelChoice {
  model: string | null;
  waitingFor: string | null;
  waitMs: number;
  until: number | null;
}

export interface ModelRegistryDeps {
  db: Database;
  config: FactoryConfig;
}

interface ModelInfo {
  providerID?: string;
  modelID?: string;
  id?: string;
  limit?: { context?: number };
}

export function listModelsFromDb(db: Database): ModelRow[] {
  return db.prepare('SELECT * FROM models ORDER BY priority, created_at, id')
    .all() as unknown as ModelRow[];
}

export function getModelByIdentifier(db: Database, identifier: string): ModelRow | undefined {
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

export function cooldownUntil(
  db: Database,
  identifier: string,
  legacyCooldowns: Map<string, number>,
): number {
  const model = getModelByIdentifier(db, identifier);
  return model ? model.cooldown_until ?? 0 : legacyCooldowns.get(identifier) ?? 0;
}

export interface ModelRegistry {
  candidates(projectModel: string | null): string[];
  cooldownUntil(identifier: string): number;
  nextModel(projectModel: string | null, exclude: Set<string>): ModelChoice;
  noteFailure(identifier: string): number;
  noteSuccess(identifier: string): void;
}

/**
 * One source for the model list, cooldowns, and selection order.
 * Models absent from the DB (env fallbacks) use the in-process cooldown map.
 */
export function createModelRegistry(deps: ModelRegistryDeps): ModelRegistry {
  const legacyCooldowns = new Map<string, number>();

  return {
    candidates(projectModel: string | null): string[] {
      return modelCandidates(deps.db, projectModel, deps.config);
    },
    cooldownUntil(identifier: string): number {
      return cooldownUntil(deps.db, identifier, legacyCooldowns);
    },
    nextModel(projectModel: string | null, exclude: Set<string>): ModelChoice {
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
    noteFailure(identifier: string): number {
      const until = Date.now() + deps.config.cooldownMs;
      const updated = deps.db.prepare('UPDATE models SET cooldown_until = ? WHERE identifier = ?')
        .run(until, identifier).changes > 0;
      if (!updated) legacyCooldowns.set(identifier, until);
      return until;
    },
    noteSuccess(identifier: string): void {
      const updated = deps.db.prepare('UPDATE models SET cooldown_until = NULL WHERE identifier = ? AND cooldown_until IS NOT NULL')
        .run(identifier).changes > 0;
      if (!updated) legacyCooldowns.delete(identifier);
    },
  };
}

/** Check if a model identifier exists in opencode's model list. */
export async function validateModelWithApi(
  config: FactoryConfig,
  model: string,
): Promise<{ valid: boolean; availableModels: string[] }> {
  const slash = model.indexOf('/');
  if (slash <= 0) return { valid: false, availableModels: [] };
  const providerID = model.slice(0, slash);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { stdout } = await execa(
        config.opencodeBin,
        ['api', 'GET', `/api/model?providerID=${encodeURIComponent(providerID)}`],
        { timeout: 15_000 },
      );
      const parsed = JSON.parse(stdout) as { data?: ModelInfo[] };
      const availableModels = (parsed.data ?? []).map((m) => {
        const id = m.id ?? m.modelID ?? '';
        const pid = m.providerID ?? providerID;
        return id ? `${pid}/${id}` : '';
      }).filter(Boolean);
      return { valid: availableModels.includes(model), availableModels };
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return { valid: false, availableModels: [] };
}

/** Auto-pick the first available model from the provider if default is missing. */
export async function pickAvailableModel(config: FactoryConfig, preferred: string): Promise<string | null> {
  const { valid, availableModels } = await validateModelWithApi(config, preferred);
  if (valid) return preferred;
  if (availableModels.length > 0) return availableModels[0] ?? null;
  for (const fallback of config.fallbackModels) {
    const { valid: fallbackValid } = await validateModelWithApi(config, fallback);
    if (fallbackValid) return fallback;
  }
  return null;
}
