import { execa } from 'execa';
import type { FactoryConfig } from './config.js';

interface ModelInfo {
  providerID?: string;
  modelID?: string;
  id?: string;
  limit?: { context?: number };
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
