import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execa } from 'execa';
import type { FactoryConfig } from './config.js';

interface ModelInfo {
  providerID?: string;
  modelID?: string;
  id?: string;
  limit?: { context?: number };
}

export type FailureKind =
  | 'auth' | 'rate_limit' | 'provider_outage' | 'model_unavailable' | 'network' | 'coding';

/** Provider refused the prompt for context length; a fresh session may succeed. */
export function isContextOverflowError(message: string): boolean {
  return /context.{0,40}(length|window|limit|exceed|overflow|full|too|maximum)|maximum context|prompt is too long|input.{0,30}too long|max.*context.*tokens/i
    .test(message);
}

export function classifyError(message: string): FailureKind {
  const value = message.toLowerCase();
  if (/401|403|unauthor|authenticat|api key/.test(value)) return 'auth';
  if (/429|rate.?limit|quota|too many/.test(value)) return 'rate_limit';
  if (/404|model.*(not found|unavailable|unknown)/.test(value)) return 'model_unavailable';
  if (/econnrefused|enotfound|etimedout|eai_again|network|socket hang up|timed? ?out/.test(value)) {
    return 'network';
  }
  if (/\b5\d\d\b|bad gateway|service unavailable|overloaded/.test(value)) return 'provider_outage';
  return 'coding';
}

export type ContextWindowSource = 'api' | 'cache';

export interface ContextWindowResolution {
  window: number | null;
  source: ContextWindowSource | null;
}

export function modelsCachePath(explicit?: string): string {
  if (explicit) return explicit;
  if (process.env.FACTORY_MODELS_DEV_CACHE) return process.env.FACTORY_MODELS_DEV_CACHE;
  const base = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(base, 'opencode', 'models.json');
}

interface CacheState {
  path: string;
  mtimeMs: number;
  windows: Map<string, number>;
}

let cacheState: CacheState | null = null;

/**
 * Read `provider/model` context limits from the opencode models.dev cache.
 * Missing file, bad JSON, or missing fields yield `null`; results are cached by
 * path + mtime so a refreshed cache is picked up without restarting.
 */
export function lookupContextWindowFromCache(model: string, cachePath?: string): number | null {
  const slash = model.indexOf('/');
  if (slash <= 0) return null;
  const path = modelsCachePath(cachePath);
  try {
    const mtimeMs = statSync(path).mtimeMs;
    if (!cacheState || cacheState.path !== path || cacheState.mtimeMs !== mtimeMs) {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      const windows = new Map<string, number>();
      if (parsed && typeof parsed === 'object') {
        for (const [providerID, provider] of Object.entries(parsed)) {
          const models = (provider as { models?: unknown } | null)?.models;
          if (!models || typeof models !== 'object') continue;
          for (const [modelID, info] of Object.entries(models)) {
            const context = (info as { limit?: { context?: unknown } } | null)?.limit?.context;
            if (typeof context === 'number' && context > 0) windows.set(`${providerID}/${modelID}`, context);
          }
        }
      }
      cacheState = { path, mtimeMs, windows };
    }
    return cacheState.windows.get(model) ?? null;
  } catch {
    return null;
  }
}

export async function lookupContextWindowFromApi(config: FactoryConfig, model: string): Promise<number | null> {
  const slash = model.indexOf('/');
  if (slash <= 0) return null;
  const providerID = model.slice(0, slash);
  const modelID = model.slice(slash + 1);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { stdout } = await execa(
        config.opencodeBin,
        ['api', 'GET', `/api/model?providerID=${encodeURIComponent(providerID)}`],
        { timeout: 15_000 },
      );
      const parsed = JSON.parse(stdout) as { data?: ModelInfo[] };
      const entry = (parsed.data ?? []).find((m) =>
        (m.providerID === undefined || m.providerID === providerID)
        && (m.modelID === modelID || m.id === modelID));
      const context = entry?.limit?.context;
      return typeof context === 'number' && context > 0 ? context : null;
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return null;
}

/** API probe first, then the models.dev cache; `source` names the winner. */
export async function resolveContextWindow(
  config: FactoryConfig,
  model: string,
): Promise<ContextWindowResolution> {
  const api = await lookupContextWindowFromApi(config, model);
  if (api) return { window: api, source: 'api' };
  const cached = lookupContextWindowFromCache(model);
  if (cached) return { window: cached, source: 'cache' };
  return { window: null, source: null };
}

export async function lookupContextWindow(config: FactoryConfig, model: string): Promise<number | null> {
  return (await resolveContextWindow(config, model)).window;
}

/** Check if a model identifier exists in opencode's model list. */
export async function validateModelWithApi(config: FactoryConfig, model: string): Promise<{ valid: boolean; availableModels: string[] }> {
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
      const valid = availableModels.includes(model);
      return { valid, availableModels };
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
  // Fallback to fallbackModels
  for (const fb of config.fallbackModels) {
    const { valid: fbValid } = await validateModelWithApi(config, fb);
    if (fbValid) return fb;
  }
  return null;
}
