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

export async function lookupContextWindow(config: FactoryConfig, model: string): Promise<number | null> {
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
