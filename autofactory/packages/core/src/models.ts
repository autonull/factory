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
  type Policy,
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
 * Options for `syncModels`.
 */
export interface SyncModelsOptions {
  binary?: string
  /** When true (default) imported profiles are enabled; pass false to import disabled for review. */
  enable?: boolean
}

/**
 * Import `provider/model` ids from `opencode models` into `data/models.json`,
 * preserving existing entries (never overwriting or re-prioritizing them).
 * Returns the merged list and persists it only when new profiles were added.
 */
export function syncModels(
  dataDir: string,
  options: SyncModelsOptions = {},
): ModelProfile[] {
  const ids = fetchOpencodeModels({ binary: options.binary })
  const existing = loadModels(dataDir)
  const byId = new Map(existing.map((m) => [m.id, m]))
  const merged = [...existing]
  let priority = existing.length
  let added = 0
  for (const id of ids) {
    if (byId.has(id)) continue
    const profile: ModelProfile = {
      id,
      provider: id.split('/')[0] || 'unknown',
      quality: 80,
      enabled: options.enable !== false,
      priority: priority++,
      schemaVersion: 2,
    }
    byId.set(id, profile)
    merged.push(profile)
    added++
  }
  if (added > 0) saveModels(dataDir, merged)
  return merged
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

/** Result of `resolveUsableModel`: the model id to use plus whether we fell back. */
export interface ResolvedUsableModel {
  modelId: string
  fallback: boolean
  reason?: string
}

/**
 * Resolve a usable model: the preferred (explicit/env) choice is used when it
 * is enabled and not cooling; if it is present in the catalogue but disabled
 * or cooling, fall back to the next enabled, non-cooling profile. An explicit
 * choice absent from the catalogue is still respected (opencode may serve it).
 * Returns undefined only when no usable model exists, so the caller can fail
 * cleanly with an actionable error.
 */
export function resolveUsableModel(
  models: ModelProfile[],
  preferred?: string,
  nowMs = Date.now(),
): ResolvedUsableModel | undefined {
  if (preferred && preferred.length > 0) {
    const chosen = models.find((m) => m.id === preferred)
    if (chosen) {
      if (chosen.enabled === false) {
        const fb = nextModel(models)
        if (fb) return { modelId: fb.id, fallback: true, reason: `model ${preferred} is disabled` }
        return undefined
      }
      if (isCooling(chosen, nowMs)) {
        const fb = nextModel(models)
        if (fb) return { modelId: fb.id, fallback: true, reason: `model ${preferred} is cooling` }
        return undefined
      }
      return { modelId: preferred, fallback: false }
    }
    // preferred not in the local catalogue: respect the explicit choice.
    return { modelId: preferred, fallback: false }
  }
  const fb = nextModel(models)
  if (fb) return { modelId: fb.id, fallback: false }
  return undefined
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

/* ---------- thrift routing modes ---------- */

export type RoutingMode = 'priority' | 'frugal' | 'balanced' | 'quality'

export interface ModelRoutingOptions {
  mode?: RoutingMode
  qualityFloor?: number
  maxUsd?: number
  estimatedTokens?: number
  requiredContext?: number
  nowMs?: number
}

export function resolveRoutingMode(
  policy: Policy | undefined,
  override?: RoutingMode,
): RoutingMode {
  if (override) return override
  const thrift = policy?.dials?.thrift?.value
  if (thrift === 0) return 'quality'
  if (thrift === 2) return 'frugal'
  if (thrift === 1) return 'balanced'
  return 'priority'
}

/** Average numeric price unit from `ModelProfile.price` (e.g. USD/1M tokens). */
export function modelPriceValue(model: ModelProfile): number | undefined {
  const price = model.price
  if (!price) return undefined
  const nums = Object.values(price).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v),
  )
  if (nums.length === 0) return undefined
  return nums.reduce((sum, v) => sum + v, 0) / nums.length
}

export function estimateModelCostUsd(
  model: ModelProfile,
  tokens: number,
): number | undefined {
  const unit = modelPriceValue(model)
  if (unit === undefined) return undefined
  return (tokens / 1_000_000) * unit
}

function priorityOrder(models: ModelProfile[], a: ModelProfile, b: ModelProfile): number {
  const pa = a.priority ?? Infinity
  const pb = b.priority ?? Infinity
  if (pa !== pb) return pa - pb
  return models.indexOf(a) - models.indexOf(b)
}

function satisfiesLimits(
  model: ModelProfile,
  options: ModelRoutingOptions,
  nowMs: number,
): boolean {
  if (model.enabled === false) return false
  if (isCooling(model, nowMs)) return false
  if (options.requiredContext !== undefined) {
    if (model.contextWindow === undefined || model.contextWindow < options.requiredContext) {
      return false
    }
  }
  if (
    options.maxUsd !== undefined &&
    options.estimatedTokens !== undefined
  ) {
    const cost = estimateModelCostUsd(model, options.estimatedTokens)
    if (cost !== undefined && cost > options.maxUsd) return false
  }
  return true
}

/**
 * Select a model under a thrift routing mode.
 *  - priority: lowest priority number (current behaviour)
 *  - frugal: cheapest above qualityFloor (or all if none meet the floor)
 *  - balanced: highest quality per price unit
 *  - quality: highest quality
 * Unknown prices fall back to priority order for balanced/frugal.
 */
export function selectModel(
  models: ModelProfile[],
  options: ModelRoutingOptions = {},
): ModelProfile | undefined {
  const mode = options.mode ?? 'priority'
  const nowMs = options.nowMs ?? Date.now()
  const candidates = models.filter((m) => satisfiesLimits(m, options, nowMs))
  if (candidates.length === 0) return undefined
  const byPriority = [...candidates].sort((a, b) => priorityOrder(models, a, b))
  if (mode === 'priority') return byPriority[0]
  if (mode === 'quality') {
    return [...candidates].sort(
      (a, b) => b.quality - a.quality || priorityOrder(models, a, b),
    )[0]
  }
  if (mode === 'frugal') {
    const floor = options.qualityFloor ?? 0
    const above = candidates.filter((m) => m.quality >= floor)
    const pool = above.length > 0 ? above : candidates
    const priced = pool
      .map((m) => ({ m, price: modelPriceValue(m) }))
      .filter((x): x is { m: ModelProfile; price: number } => x.price !== undefined)
    if (priced.length === 0) return byPriority[0]
    return priced.sort(
      (a, b) =>
        a.price - b.price ||
        b.m.quality - a.m.quality ||
        priorityOrder(models, a.m, b.m),
    )[0].m
  }
  const priced = candidates
    .map((m) => ({ m, price: modelPriceValue(m) }))
    .filter((x): x is { m: ModelProfile; price: number } =>
      x.price !== undefined && x.price > 0,
    )
  if (priced.length === 0) return byPriority[0]
  return priced.sort(
    (a, b) =>
      b.m.quality / b.price - a.m.quality / a.price ||
      priorityOrder(models, a.m, b.m),
  )[0].m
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
 * Reorder model profiles by setting their `priority` field.
 * Models in `order` get priority 0..N in the given order; models not in
 * `order` keep their relative order after the ordered ones.
 * Returns the reordered list and persists it to `data/models.json`.
 */
export function reorderModels(
  dataDir: string,
  order: string[],
): ModelProfile[] {
  const models = loadModels(dataDir)
  const orderSet = new Set(order)
  const ordered = order
    .map((id) => models.find((m) => m.id === id))
    .filter((m): m is ModelProfile => m !== undefined)
  const remaining = models.filter((m) => !orderSet.has(m.id))
  const reordered = [...ordered, ...remaining].map((m, i) => ({ ...m, priority: i }))
  saveModels(dataDir, reordered)
  return reordered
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
