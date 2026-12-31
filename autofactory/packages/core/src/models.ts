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

Concurrency slots (TODO18 L2): each model has `maxConcurrency` (default 1).
A shared process-wide slot pool keyed by data root tracks available slots.
Model selection prefers the preferred/selected model if it has free slots;
otherwise falls back to next enabled, non-cooling model with free slots.
If all usable models are saturated, wait in FIFO order until a slot frees.
Slots are released on success/error/abort. Decisions recorded for saturation waits.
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
      maxConcurrency: 1,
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
        maxConcurrency: 1,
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

/* ---------- Concurrency slot pool (TODO18 L2) ---------- */

/** Internal slot pool state per data root. */
interface SlotPoolState {
  /** Map of modelId -> { total: maxConcurrency, used: number } */
  slots: Map<string, { total: number; used: number }>
  /** Queue of waiters: { modelId, resolve, reject, signal?, timeoutId? } */
  waiters: Array<{
    modelId: string
    resolve: (modelId: string) => void
    reject: (err: Error) => void
    signal?: AbortSignal
    timeoutId?: ReturnType<typeof setTimeout>
  }>
}

/** Global slot pools keyed by data root path. */
const slotPools = new Map<string, SlotPoolState>()

/** Get or create the slot pool for a data root. */
function getSlotPool(dataRoot: string): SlotPoolState {
  let pool = slotPools.get(dataRoot)
  if (!pool) {
    pool = { slots: new Map(), waiters: [] }
    slotPools.set(dataRoot, pool)
  }
  return pool
}

/** Initialize/reset slots for all models in the pool from the current models.json. */
function syncSlots(dataRoot: string, models: ModelProfile[]): void {
  const pool = getSlotPool(dataRoot)
  // Reset slot totals to match current model configs
  for (const model of models) {
    if (model.enabled !== false) {
      const maxConcurrency = model.maxConcurrency ?? 1
      const existing = pool.slots.get(model.id)
      if (existing) {
        existing.total = maxConcurrency
      } else {
        pool.slots.set(model.id, { total: maxConcurrency, used: 0 })
      }
    }
  }
  // Remove slots for models no longer in the list
  for (const modelId of pool.slots.keys()) {
    if (!models.some(m => m.id === modelId && m.enabled !== false)) {
      pool.slots.delete(modelId)
    }
  }
}

/** Check if a model has an available slot. */
function hasFreeSlot(dataRoot: string, modelId: string): boolean {
  const pool = getSlotPool(dataRoot)
  const slot = pool.slots.get(modelId)
  if (!slot) return false
  return slot.used < slot.total
}

/** Acquire a slot for the given model. Returns true if acquired immediately. */
function tryAcquireSlot(dataRoot: string, modelId: string): boolean {
  const pool = getSlotPool(dataRoot)
  const slot = pool.slots.get(modelId)
  if (!slot) return false
  if (slot.used < slot.total) {
    slot.used++
    return true
  }
  return false
}

/** Release a slot for the given model. */
function releaseSlot(dataRoot: string, modelId: string): void {
  const pool = getSlotPool(dataRoot)
  const slot = pool.slots.get(modelId)
  if (slot && slot.used > 0) {
    slot.used--
    // Notify waiters
    processWaiters(dataRoot)
  }
}

/** Get the number of free slots for a model. */
function getFreeSlots(dataRoot: string, modelId: string): number {
  const pool = getSlotPool(dataRoot)
  const slot = pool.slots.get(modelId)
  if (!slot) return 0
  return Math.max(0, slot.total - slot.used)
}

/** Get total capacity across all enabled, non-cooling models. */
function getTotalCapacity(dataRoot: string, models: ModelProfile[], nowMs = Date.now()): number {
  let total = 0
  for (const model of models) {
    if (model.enabled !== false && !isCooling(model, nowMs)) {
      total += model.maxConcurrency ?? 1
    }
  }
  return total
}

/** Process waiters queue for a data root. */
function processWaiters(dataRoot: string): void {
  const pool = getSlotPool(dataRoot)
  const models = loadModels(dataRoot)
  const nowMs = Date.now()
  
  // Find waiters that can now be satisfied
  const stillWaiting: typeof pool.waiters = []
  for (const waiter of pool.waiters) {
    // Check if aborted
    if (waiter.signal?.aborted) {
      clearTimeout(waiter.timeoutId)
      waiter.reject(new Error('aborted'))
      continue
    }
    // Check if the specific model has a free slot
    if (hasFreeSlot(dataRoot, waiter.modelId)) {
      clearTimeout(waiter.timeoutId)
      if (tryAcquireSlot(dataRoot, waiter.modelId)) {
        waiter.resolve(waiter.modelId)
        continue
      }
    }
    // Check if any other enabled, non-cooling model has a free slot (fallback)
    let fallbackModel: string | undefined
    for (const model of models) {
      if (model.enabled !== false && !isCooling(model, nowMs) && hasFreeSlot(dataRoot, model.id)) {
        fallbackModel = model.id
        break
      }
    }
    if (fallbackModel) {
      clearTimeout(waiter.timeoutId)
      if (tryAcquireSlot(dataRoot, fallbackModel)) {
        waiter.resolve(fallbackModel)
        continue
      }
    }
    stillWaiting.push(waiter)
  }
  pool.waiters = stillWaiting
}

/** Error thrown when no slot is available for any non-cooling model. */
export class NoSlotAvailableError extends Error {
  constructor(public readonly coolingWaitMs: number | undefined) {
    super(coolingWaitMs !== undefined
      ? `no slot available; all models cooling, earliest cooldown in ${coolingWaitMs}ms`
      : 'no slot available; no enabled models')
    this.name = 'NoSlotAvailableError'
  }
}

/**
 * Acquire a slot for the preferred model, with fallback and fair waiting.
 * Returns the modelId that got a slot.
 * Throws if aborted, no enabled models, or all non-cooling models have no free slots.
 * Does NOT wait for model cooldowns - caller handles cooldown waits separately.
 * If the preferred model is not in the local catalogue, it is allowed to run
 * without slot limits (since we can't track its concurrency).
 */
export async function acquireModelSlot(
  dataRoot: string,
  preferredModelId: string,
  models: ModelProfile[],
  options: {
    signal?: AbortSignal
    maxWaitMs?: number
    pid?: string
    oid?: string
    flowRunId?: string
  } = {}
): Promise<string> {
  const { signal, maxWaitMs = 300_000, pid, oid, flowRunId } = options
  const nowMs = Date.now()
  
  // Sync slots with current model configs
  syncSlots(dataRoot, models)
  
  // Check if preferred model is in the local catalogue
  const preferred = models.find(m => m.id === preferredModelId)
  const isKnownModel = !!preferred
  
  // If preferred model is unknown (not in catalogue), allow it to run without slot limits
  if (!isKnownModel) {
    return preferredModelId
  }
  
  // First, try preferred model if it has a free slot and is not cooling
  if (preferred.enabled !== false && !isCooling(preferred, nowMs)) {
    if (tryAcquireSlot(dataRoot, preferredModelId)) {
      return preferredModelId
    }
  }
  
  // Try any enabled, non-cooling model with free slots (priority order)
  for (const model of models) {
    if (model.enabled !== false && !isCooling(model, nowMs)) {
      if (tryAcquireSlot(dataRoot, model.id)) {
        if (model.id !== preferredModelId && pid && oid && flowRunId) {
          const store = { root: dataRoot } as { root: string }
          // Note: we can't easily access store here, decision will be recorded by caller
        }
        return model.id
      }
    }
  }
  
  // No enabled, non-cooling model with free slots.
  // Check if there are any enabled, non-cooling models at all (just saturated)
  const hasNonCoolingModels = models.some(m => m.enabled !== false && !isCooling(m, nowMs))
  
  if (!hasNonCoolingModels) {
    // All enabled models are cooling - caller should handle cooldown wait
    const coolingWaitMs = earliestCooldownWaitMs(models, nowMs)
    throw new NoSlotAvailableError(coolingWaitMs)
  }
  
  // Some non-cooling models exist but all slots saturated: wait in FIFO order
  return new Promise<string>((resolve, reject) => {
    const pool = getSlotPool(dataRoot)
    
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    if (maxWaitMs > 0) {
      timeoutId = setTimeout(() => {
        // Remove from waiters
        const idx = pool.waiters.findIndex(w => w.resolve === resolve)
        if (idx >= 0) pool.waiters.splice(idx, 1)
        reject(new Error(`model slot wait timeout after ${maxWaitMs}ms`))
      }, maxWaitMs)
    }
    
    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId)
      const idx = pool.waiters.findIndex(w => w.resolve === resolve)
      if (idx >= 0) pool.waiters.splice(idx, 1)
    }
    
    if (signal?.aborted) {
      cleanup()
      reject(new Error('aborted'))
      return
    }
    
    const onAbort = () => {
      cleanup()
      reject(new Error('aborted'))
    }
    signal?.addEventListener('abort', onAbort)
    
    pool.waiters.push({
      modelId: preferredModelId,
      resolve: (modelId: string) => {
        signal?.removeEventListener('abort', onAbort)
        cleanup()
        resolve(modelId)
      },
      reject: (err: Error) => {
        signal?.removeEventListener('abort', onAbort)
        cleanup()
        reject(err)
      },
      signal,
      timeoutId,
    })
  })
}

/** Get the earliest cooldown wait time across all models. */
export function earliestCooldownWaitMs(
  models: ModelProfile[],
  nowMs = Date.now()
): number | undefined {
  let best: number | undefined
  for (const m of models) {
    if (m.enabled === false) continue
    if (!m.cooldownUntil) return 0
    const until = new Date(m.cooldownUntil).getTime()
    if (!Number.isFinite(until)) continue
    const wait = Math.max(0, until - nowMs)
    if (best === undefined || wait < best) best = wait
  }
  return best
}

/** Release a model slot, with optional decision recording for telemetry. */
export function releaseModelSlot(
  dataRoot: string,
  modelId: string,
  options: {
    pid?: string
    oid?: string
    flowRunId?: string
    store?: FileStore
    success?: boolean
    waitMs?: number
  } = {}
): void {
  const { store, pid, oid, flowRunId, success = true, waitMs = 0 } = options
  const models = loadModels(dataRoot)
  const isKnownModel = models.some(m => m.id === modelId)
  
  if (isKnownModel) {
    releaseSlot(dataRoot, modelId)
  }
  
  // Record telemetry decision if we waited for a slot
  if (waitMs > 0 && store && pid && oid && flowRunId) {
    store.appendDecision(
      pid,
      oid,
      newDecision(
        flowRunId,
        'retry',
        `model slot wait: acquired slot for ${modelId} after ${waitMs}ms`,
        'agent',
      ),
    )
  }
}

/** Get slot pool status for debugging/monitoring. */
export function getSlotPoolStatus(dataRoot: string): Array<{ modelId: string; total: number; used: number; free: number }> {
  const pool = getSlotPool(dataRoot)
  const status: Array<{ modelId: string; total: number; used: number; free: number }> = []
  for (const [modelId, slot] of pool.slots) {
    status.push({
      modelId,
      total: slot.total,
      used: slot.used,
      free: Math.max(0, slot.total - slot.used),
    })
  }
  return status
}
