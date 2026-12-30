/*
models.ts — model profiles and resolution (TODO5 §7/M1.4, extended in M2.1).

`data/models.json` holds ModelProfile entries (array, priority order). Resolution:
  1. AUTOFACTORY_MODEL env (explicit user choice)
  2. first enabled profile in models.json
  3. undefined -> caller must surface a "no model" error
*/

import * as fs from 'node:fs'
import * as path from 'node:path'
import { ModelProfileSchema, type ModelProfile } from './types.js'

export function loadModels(dataDir: string): ModelProfile[] {
  try {
    const raw = fs.readFileSync(path.join(dataDir, 'models.json'), 'utf8')
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map((e) => ModelProfileSchema.parse(e))
  } catch {
    return []
  }
}

/** Pick the model to run: explicit env choice, else first enabled profile. */
export function resolveModel(
  models: ModelProfile[],
  envModel?: string,
): string | undefined {
  if (envModel && envModel.length > 0) return envModel
  return models.find((m) => m.enabled !== false)?.id
}

export function modelEnabled(models: ModelProfile[], id: string): boolean {
  return models.some((m) => m.id === id && m.enabled !== false)
}
