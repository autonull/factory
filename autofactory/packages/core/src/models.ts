/*
models.ts — model profiles, resolution and the cooldown router
(TODO5 §7/M1.4, extended in M2.1).

`data/models.json` holds ModelProfile entries (array, priority order). Each
entry may carry `cooldownUntil`; while a model is cooling it is skipped by the
router.

Resolution (M1.4):
  1. AUTOFACTORY_MODEL env (explicit user choice)
  2. first enabled profile in models.json
  3. undefined -> caller must surface a "no model" error

Router (M2.1): pick the first enabled model that is not cooling. On an LM
failure, set `cooldownUntil` on the failed model, persist models.json, and
record a fallback (`Decision` + `Usage`) so the trajectory shows why a
different model was tried next.
*/

import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { FileStore } from './store.js'
import {
  ModelProfileSchema,
  type ModelProfile,
  newDecision,
  newUsage,
  now,
} from './types.js'

export interface FetchModelsOptions {
  binary?: string
  provider?: string
  cwd?: string
}

/** List `provider/model` ids printed by `opencode models`, optionally filtered. */
export function fetchOpencodeModels(options: FetchModelsOptions = {}): string[] {
  const binary =
    options.binary ?? process.env.AUTOFACTORY_OPENCODE_BIN ?? 'opencode'
  const result = cp.spawnSync(binary, ['models'], {
    cwd: options.cwd,
    encoding: 'utf8',
  })
  if (result.error) {
    throw new Error(`model.fetch: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(
      `model.fetch: ${binary} models exited ${result.status}: ${(result.stderr || '').trim()}`,
    )
  }
  const ids = [...new Set(
    (result.stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[^\s]+\/[^\s]+$/.test(line)),
  )]
  if (options.provider) {
    const prefix = `${options.provider}/`
    return ids.filter((id) => id.startsWith(prefix))
  }
  return ids
}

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

export function saveModels(dataDir: string, models: ModelProfile[]): void {
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(
    path.join(dataDir, 'models.json'),
    JSON.stringify(models, null, 2) + '\n',
    'utf8',
  )
}

/**
 * Seed models.json on first init from env identifiers (AUTOFACTORY_MODEL /
 * FACTORY_FALLBACK_MODELS). Existing models.json is never overwritten.
 */
export function seedModels(dataDir: string, identifiers: string[]): ModelProfile[] {
  const existing = loadModels(dataDir)
  if (existing.length > 0) return existing
  const seen = new Set<string>()
  const models: ModelProfile[] = []
  for (const raw of identifiers) {
    const id = raw.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    models.push(
      ModelProfileSchema.parse({
        id,
        provider: id.split('/')[0] || 'unknown',
        quality: 80,
        enabled: true,
        priority: models.length,
        schemaVersion: 2,
      }),
    )
  }
  if (models.length > 0) saveModels(dataDir, models)
  return models
}

/** Pick the model to run: explicit env choice, else first enabled profile. */
export function resolveModel(
  models: ModelProfile[],
  envModel?: string,
): string | undefined {
  if (envModel && envModel.length > 0) return envModel
  return models.find((m) => m.enabled !== false)?.id
}

/** Router: first enabled model whose cooldown (if any) has expired. */
export function nextModel(models: ModelProfile[]): ModelProfile | undefined {
  const nowMs = Date.now()
  return models.find((m) => m.enabled !== false && !isCooling(m, nowMs))
}

export function isCooling(model: ModelProfile, nowMs = Date.now()): boolean {
  if (!model.cooldownUntil) return false
  return new Date(model.cooldownUntil).getTime() > nowMs
}

/** Return a copy of `models` with `modelId` cooled down for `cooldownSec`. */
export function applyCooldown(
  models: ModelProfile[],
  modelId: string,
  cooldownSec: number,
): ModelProfile[] {
  const until = new Date(Date.now() + cooldownSec * 1000).toISOString()
  return models.map((m) =>
    m.id === modelId ? { ...m, cooldownUntil: until } : m,
  )
}

export function modelEnabled(models: ModelProfile[], id: string): boolean {
  return models.some((m) => m.id === id && m.enabled !== false)
}

/**
 * Record an LM failure on `modelId`: cool the model down, persist models.json,
 * and append a `degrade` Decision plus a `Usage` entry to the objective log.
 */
export interface RecordModelFailureOptions {
  store: FileStore
  pid: string
  oid: string
  flowRunId: string
  modelId: string
  cooldownSec: number
  tokens?: number
}

export function recordModelFailure(opts: RecordModelFailureOptions): void {
  const { store, pid, oid, flowRunId, modelId, cooldownSec, tokens } = opts
  const models = loadModels(store.root)
  const cooled = applyCooldown(models, modelId, cooldownSec)
  saveModels(store.root, cooled)

  store.appendDecision(
    pid,
    oid,
    newDecision(flowRunId, 'degrade', `model ${modelId} cooled down for ${cooldownSec}s`, 'agent'),
  )

  store.appendUsage(
    pid,
    oid,
    newUsage(flowRunId, modelId, {
      tokens,
      usd: undefined,
      seconds: undefined,
    }),
  )
}
