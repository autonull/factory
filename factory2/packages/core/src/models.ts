import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execa } from 'execa';
import type { FactoryConfig } from './config.js';

export interface ModelInfo {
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

/**
 * Transient provider-side failures that are worth automatically retrying the
 * same task (bounded by the caller): rate limits, provider outages, network
 * resets, and provider registry misses such as NVIDIA's
 * "Function '<id>': Not found for account '<id>'", which killed an otherwise
 * healthy plan loop mid-run. Deliberately excludes auth errors, genuine
 * model-not-found, and coding errors.
 */
export function isTransientProviderError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /not found for account|function\s+'[^']+'\s*:\s*not found|rate.?limit|too many requests|requests?\s+per\s+minute|\b429\b|quota exceeded|overloaded|service unavailable|bad gateway|temporarily unavailable|\b5\d\d\b|econnreset|socket hang up|请求(?:数)?限制|请求过于频繁|每分钟.{0,12}请求|限流/i
    .test(message);
}

/** Auto-retry a transient provider failure while the task has used <2 retries. */
export function shouldAutoRetryTransientProviderError(
  message: string | null | undefined,
  transientFailuresIncludingCurrent: number,
  maxAutoRetries = 2,
): boolean {
  return isTransientProviderError(message) && transientFailuresIncludingCurrent <= maxAutoRetries;
}

export function classifyError(message: string): FailureKind {
  const value = message.toLowerCase();
  if (/401|403|unauthor|authenticat|api key/.test(value)) return 'auth';
  if (/429|rate.?limit|quota|too many|请求(?:数)?限制|请求过于频繁|每分钟.{0,12}请求|限流/.test(value)) return 'rate_limit';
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

function modelsCachePath(explicit?: string): string {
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

/** Split `"provider/model"` into `{ providerID, modelID }`; null when malformed. */
export function parseModelId(model: string): { providerID: string; modelID: string } | null {
  const slash = model.indexOf('/');
  if (slash <= 0) return null;
  return { providerID: model.slice(0, slash), modelID: model.slice(slash + 1) };
}

/** Map opencode model entries to `"provider/model"` identifier strings. */
export function mapModelIds(models: ModelInfo[], providerID: string): string[] {
  return models
    .map((m) => {
      const id = m.id ?? m.modelID ?? '';
      const pid = m.providerID ?? providerID;
      return id ? `${pid}/${id}` : '';
    })
    .filter(Boolean);
}

/**
 * Read `provider/model` context limits from the opencode models.dev cache.
 * Missing file, bad JSON, or missing fields yield `null`; results are cached by
 * path + mtime so a refreshed cache is picked up without restarting.
 */
export function lookupContextWindowFromCache(model: string, cachePath?: string): number | null {
  const ids = parseModelId(model);
  if (!ids) return null;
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

/** Probe the opencode API for models of a provider; retries once on failure. */
export async function fetchOpencodeModels(
  config: FactoryConfig,
  providerID: string,
): Promise<ModelInfo[] | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { stdout } = await execa(
        config.opencodeBin,
        ['api', 'GET', `/api/model?providerID=${encodeURIComponent(providerID)}`],
        { timeout: 15_000 },
      );
      const parsed = JSON.parse(stdout) as { data?: ModelInfo[] };
      return parsed.data ?? [];
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return null;
}

export async function lookupContextWindowFromApi(config: FactoryConfig, model: string): Promise<number | null> {
  const ids = parseModelId(model);
  if (!ids) return null;
  const models = await fetchOpencodeModels(config, ids.providerID);
  if (!models) return null;
  const entry = models.find((m) =>
    (m.providerID === undefined || m.providerID === ids.providerID)
    && (m.modelID === ids.modelID || m.id === ids.modelID));
  const context = entry?.limit?.context;
  return typeof context === 'number' && context > 0 ? context : null;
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



