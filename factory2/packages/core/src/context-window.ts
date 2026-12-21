import type { FactoryConfig } from './config.js';
import { resolveContextWindow, type ContextWindowSource } from './models.js';
import { createLogger } from './logger.js';

const log = createLogger('context-window');

export type WindowSource = ContextWindowSource | 'fallback';
export interface WindowInfo { window: number; source: WindowSource }

export interface ContextWindowDeps {
  config: FactoryConfig;
}

export function createContextWindowResolver(deps: ContextWindowDeps) {
  const contextWindows = new Map<string, WindowInfo | null>();
  const warnedFallback = new Set<string>();

  async function contextWindowFor(model: string): Promise<WindowInfo> {
    if (contextWindows.has(model)) {
      return contextWindows.get(model) ?? { window: deps.config.contextWindowTokens, source: 'fallback' };
    }
    const resolved = await resolveContextWindow(deps.config, model);
    if (resolved.window && resolved.source) {
      const info: WindowInfo = { window: resolved.window, source: resolved.source };
      contextWindows.set(model, info);
      return info;
    }
    if (!warnedFallback.has(model)) {
      warnedFallback.add(model);
      log.warn('[context] lookup failed for %s; using fallback %d', model, deps.config.contextWindowTokens);
    }
    contextWindows.set(model, null);
    return { window: deps.config.contextWindowTokens, source: 'fallback' };
  }

  return { contextWindowFor };
}