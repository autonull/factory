import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newObjective, newProject } from '../packages/core/src/types.js'
import {
  loadModels,
  saveModels,
  seedModels,
  syncModels,
  resolveModel,
  resolveUsableModel,
  nextModel,
  isCooling,
  applyCooldown,
  modelEnabled,
  recordModelFailure,
  fetchOpencodeModels,
  selectModel,
  resolveRoutingMode,
  estimateModelCostUsd,
  type RecordModelFailureOptions,
} from '../packages/core/src/models.js'
import { type ModelProfile } from '../packages/core/src/types.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-models-'))

const m1: ModelProfile = { id: 'm1', provider: 'p', quality: 90, enabled: true, maxConcurrency: 1, schemaVersion: 2 }
const m2: ModelProfile = { id: 'm2', provider: 'p', quality: 50, enabled: true, maxConcurrency: 1, schemaVersion: 2 }
const m3: ModelProfile = { id: 'm3', provider: 'p', quality: 10, enabled: false, maxConcurrency: 1, schemaVersion: 2 }

describe('loadModels', () => {
  it('returns [] for a missing data dir', () => {
    expect(loadModels(path.join(root, 'nope'))).toEqual([])
  })

  it('parses an array of ModelProfile entries', () => {
    const dir = path.join(root, 'hasmodels')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'models.json'),
      JSON.stringify([
        { id: 'm1', provider: 'p', quality: 90, enabled: true, priority: 1, maxConcurrency: 1, schemaVersion: 2 },
        { id: 'm2', provider: 'p', quality: 50, enabled: false, priority: 2, maxConcurrency: 1, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const models = loadModels(dir)
    expect(models.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(models[0].quality).toBe(90)
    expect(models[1].enabled).toBe(false)
  })

  it('ignores non-array models.json', () => {
    const dir = path.join(root, 'notarray')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'models.json'), '{}', 'utf8')
    expect(loadModels(dir)).toEqual([])
  })

  it('accepts provider/model ids with slashes and dots', () => {
    const dir = path.join(root, 'provider-model-ids')
    fs.mkdirSync(dir, { recursive: true })
    saveModels(dir, [
      {
        id: 'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b',
        provider: 'nvidia',
        quality: 80,
        enabled: true,
        maxConcurrency: 1,
        schemaVersion: 2,
      },
    ])
    const models = loadModels(dir)
    expect(models).toHaveLength(1)
    expect(models[0].id).toBe('nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b')
  })

  it('seedModels seeds from identifiers once and never overwrites existing', () => {
    const dir = path.join(root, 'seed-models')
    fs.mkdirSync(dir, { recursive: true })
    const seeded = seedModels(dir, ['p/m-1', 'p/m-1', '', 'p/m-2'])
    expect(seeded.map((m) => m.id)).toEqual(['p/m-1', 'p/m-2'])
    const again = seedModels(dir, ['p/other'])
    expect(again.map((m) => m.id)).toEqual(['p/m-1', 'p/m-2'])
  })
})

describe('resolveModel', () => {
  const models: ModelProfile[] = [m1, m2, m3]

  it('picks the explicit AUTOFACTORY_MODEL first', () => {
    expect(resolveModel(models, 'm2')).toBe('m2')
  })

  it('picks the first enabled model otherwise', () => {
    expect(resolveModel(models)).toBe('m1')
  })

  it('skips disabled models', () => {
    expect(resolveModel([m3])).toBeUndefined()
  })

  it('is undefined for an empty list', () => {
    expect(resolveModel([])).toBeUndefined()
  })
})

describe('modelEnabled', () => {
  const models: ModelProfile[] = [m1, m3]

  it('reports enabled/disabled state', () => {
    expect(modelEnabled(models, 'm1')).toBe(true)
    expect(modelEnabled(models, 'm3')).toBe(false)
    expect(modelEnabled(models, 'missing')).toBe(false)
  })
})

const cooling: ModelProfile = {
  id: 'cold',
  provider: 'p',
  quality: 90,
  enabled: true,
  maxConcurrency: 1,
  cooldownUntil: new Date(Date.now() + 60_000).toISOString(),
  schemaVersion: 2,
}
const recovered: ModelProfile = {
  id: 'warm',
  provider: 'p',
  quality: 90,
  enabled: true,
  maxConcurrency: 1,
  cooldownUntil: new Date(Date.now() - 60_000).toISOString(),
  schemaVersion: 2,
}

describe('nextModel', () => {
  it('picks the first enabled model that is not cooling', () => {
    expect(nextModel([m3, m1, m2])?.id).toBe('m1')
  })

  it('skips models that are cooling', () => {
    expect(nextModel([cooling, m1])?.id).toBe('m1')
    expect(nextModel([cooling])).toBeUndefined()
  })

  it('skips disabled models even when not cooling', () => {
    expect(nextModel([m3, m2])?.id).toBe('m2')
    expect(nextModel([m3])).toBeUndefined()
  })

  it('is undefined for an empty list', () => {
    expect(nextModel([])).toBeUndefined()
  })

  it('picks a model whose cooldown has expired', () => {
    expect(nextModel([cooling, recovered])?.id).toBe('warm')
  })
})

describe('isCooling', () => {
  it('is true while cooldownUntil is in the future', () => {
    expect(isCooling(cooling)).toBe(true)
  })

  it('is false when cooldownUntil is in the past', () => {
    expect(isCooling(recovered)).toBe(false)
  })

  it('is false when there is no cooldownUntil', () => {
    expect(isCooling(m1)).toBe(false)
  })
})

describe('applyCooldown', () => {
  it('sets cooldownUntil on the matching model without mutating the input', () => {
    const out = applyCooldown([m1, m2], 'm1', 30)
    expect(out[0].id).toBe('m1')
    expect(out[0].cooldownUntil).toBeDefined()
    expect(out[1].cooldownUntil).toBeUndefined()
    expect(m1.cooldownUntil).toBeUndefined() // input not mutated
  })

  it('leaves unknown ids untouched', () => {
    const out = applyCooldown([m1], 'nope', 30)
    expect(out[0].cooldownUntil).toBeUndefined()
  })
})

describe('saveModels / loadModels roundtrip', () => {
  it('persists cooldownUntil and reloads it', () => {
    const dir = path.join(root, 'roundtrip')
    fs.mkdirSync(dir, { recursive: true })
    saveModels(dir, [cooling])
    const reloaded = loadModels(dir)
    expect(reloaded[0].id).toBe('cold')
    expect(isCooling(reloaded[0])).toBe(true)
  })
})

describe('recordModelFailure', () => {
  it('cools the model, persists models.json, and appends Decision + Usage', () => {
    const dir = path.join(root, 'failure')
    fs.mkdirSync(dir, { recursive: true })
    saveModels(dir, [m1, m2])
    const localStore = new FileStore(dir)
    const pid = 'proj'
    const oid = 'obj'
    localStore.writeProject(newProject(pid, 'Proj', dir))
    localStore.writeObjective(pid, newObjectiveTest(pid, oid))

    recordModelFailure({
      store: localStore,
      pid,
      oid,
      flowRunId: 'run-1',
      modelId: 'm1',
      cooldownSec: 60,
      tokens: 100,
    })

    const models = loadModels(dir)
    const m1After = models.find((m) => m.id === 'm1')
    expect(m1After?.cooldownUntil).toBeDefined()
    expect(isCooling(m1After!)).toBe(true)

    const decisions = localStore.listDecisions(pid, oid)
    expect(decisions.length).toBe(1)
    expect(decisions[0].type).toBe('degrade')
    expect(decisions[0].reason).toContain('m1')

    const usage = localStore.listUsage(pid, oid)
    expect(usage.length).toBe(1)
    expect(usage[0].model).toBe('m1')
    expect(usage[0].tokens).toBe(100)
  })
})

function newObjectiveTest(pid: string, oid: string) {
  return newObjective(pid, oid, 't', 's')
}

describe('selectModel routing modes', () => {
  const expensive: ModelProfile = {
    id: 'expensive', provider: 'p', quality: 90,
    price: { input: 12, output: 12 }, priority: 0, enabled: true, maxConcurrency: 1, schemaVersion: 2,
  }
  const mid: ModelProfile = {
    id: 'mid', provider: 'p', quality: 80,
    price: { input: 1, output: 1 }, priority: 1, enabled: true, maxConcurrency: 1, schemaVersion: 2,
  }
  const cheap: ModelProfile = {
    id: 'cheap', provider: 'p', quality: 30,
    price: { input: 0.5, output: 0.5 }, priority: 2, enabled: true, maxConcurrency: 1, schemaVersion: 2,
  }
  const models = [expensive, mid, cheap]

  it('priority picks the lowest priority number', () => {
    expect(selectModel(models, { mode: 'priority' })?.id).toBe('expensive')
  })

  it('quality picks the highest quality', () => {
    expect(selectModel(models, { mode: 'quality' })?.id).toBe('expensive')
  })

  it('frugal picks the cheapest above the quality floor', () => {
    expect(selectModel(models, { mode: 'frugal', qualityFloor: 70 })?.id).toBe('mid')
    expect(selectModel(models, { mode: 'frugal', qualityFloor: 0 })?.id).toBe('cheap')
  })

  it('balanced picks the best quality per price', () => {
    // cheap 30/0.5=60, mid 80/1=80, expensive 90/12=7.5 -> mid
    expect(selectModel(models, { mode: 'balanced' })?.id).toBe('mid')
  })

  it('filters disabled, cooling, context and budget candidates', () => {
    const disabled = { ...expensive, enabled: false }
    const cooling = { ...mid, cooldownUntil: '2099-01-01T00:00:00.000Z' }
    const small = { ...cheap, id: 'small', contextWindow: 1000 }
    const big = { ...mid, id: 'big', contextWindow: 200000 }
    expect(selectModel([disabled, cooling], { mode: 'quality' })).toBeUndefined()
    expect(selectModel([small, big], { mode: 'quality', requiredContext: 10000 })?.id).toBe('big')
    expect(estimateModelCostUsd(expensive, 1_000_000)).toBe(12)
    expect(
      selectModel([expensive, mid], { mode: 'frugal', maxUsd: 1, estimatedTokens: 1_000_000 })?.id,
    ).toBe('mid')
  })

  it('resolveRoutingMode maps thrift dial and objective override', () => {
    const mk = (thrift: number) => ({
      grants: {}, gates: [],
      dials: { thrift: { value: thrift, bounds: { min: 0, max: 2 }, proposeOnly: false } },
    })
    expect(resolveRoutingMode(mk(0))).toBe('quality')
    expect(resolveRoutingMode(mk(1))).toBe('balanced')
    expect(resolveRoutingMode(mk(2))).toBe('frugal')
    expect(resolveRoutingMode(undefined)).toBe('priority')
    expect(resolveRoutingMode(mk(0), 'priority')).toBe('priority')
  })
})

describe('fetchOpencodeModels', () => {
  it('parses provider/model lines from a stub binary and filters by provider', () => {
    const dir = path.join(root, 'fetch-models')
    fs.mkdirSync(dir, { recursive: true })
    const bin = path.join(dir, 'stub-opencode')
    fs.writeFileSync(
      bin,
      '#!/bin/sh\nprintf "p/a\\np/b\\nq/c\\njunk\\n\\np/a\\n"\n',
      'utf8',
    )
    fs.chmodSync(bin, 0o755)
    expect(fetchOpencodeModels({ binary: bin })).toEqual(['p/a', 'p/b', 'q/c'])
    expect(fetchOpencodeModels({ binary: bin, provider: 'q' })).toEqual(['q/c'])
    expect(fetchOpencodeModels({ binary: bin, provider: 'p' })).toEqual(['p/a', 'p/b'])
  })

  it('throws for a missing binary', () => {
    expect(() => fetchOpencodeModels({ binary: '/nonexistent/opencode' })).toThrow()
  })
})

describe('syncModels', () => {
  function stubOpencode(dir: string, output: string): string {
    const bin = path.join(dir, 'stub-opencode')
    fs.writeFileSync(bin, `#!/bin/sh\nprintf "${output}\n"`, 'utf8')
    fs.chmodSync(bin, 0o755)
    return bin
  }

  it('imports missing models, preserves existing entries, and persists models.json', () => {
    const dir = path.join(root, 'sync-import')
    fs.mkdirSync(dir, { recursive: true })
    saveModels(dir, [m1])
    const bin = stubOpencode(dir, 'm1\np/m2\nq/m3')
    const merged = syncModels(dir, { binary: bin })
    expect(merged.map((m) => m.id)).toEqual(['m1', 'p/m2', 'q/m3'])
    const m1After = merged.find((m) => m.id === 'm1')!
    expect(m1After.quality).toBe(90)
    expect(m1After.enabled).toBe(true)
    const onDisk = loadModels(dir)
    expect(onDisk.map((m) => m.id)).toEqual(['m1', 'p/m2', 'q/m3'])
    const imported = onDisk.find((m) => m.id === 'p/m2')!
    expect(imported.provider).toBe('p')
    expect(imported.enabled).toBe(true)
    expect(imported.priority).toBe(1)
    expect(imported.schemaVersion).toBe(2)
  })

  it('does not rewrite models.json when nothing is new', () => {
    const dir = path.join(root, 'sync-nonew')
    fs.mkdirSync(dir, { recursive: true })
    saveModels(dir, [m1, m2])
    const bin = stubOpencode(dir, 'm1\nm2')
    const before = fs.readFileSync(path.join(dir, 'models.json'), 'utf8')
    syncModels(dir, { binary: bin })
    expect(fs.readFileSync(path.join(dir, 'models.json'), 'utf8')).toBe(before)
  })

  it('enable: false imports disabled; enable: true imports enabled', () => {
    const dir = path.join(root, 'sync-disable')
    fs.mkdirSync(dir, { recursive: true })
    saveModels(dir, [])
    const bin = stubOpencode(dir, 'p/m2')
    const imported = syncModels(dir, { binary: bin, enable: false })
    expect(imported.find((m) => m.id === 'p/m2')?.enabled).toBe(false)

    const dir2 = path.join(root, 'sync-enable')
    fs.mkdirSync(dir2, { recursive: true })
    saveModels(dir2, [])
    const bin2 = stubOpencode(dir2, 'p/m2')
    const enabled = syncModels(dir2, { binary: bin2, enable: true })
    expect(enabled.find((m) => m.id === 'p/m2')?.enabled).toBe(true)
  })

  it('throws when the opencode binary is missing', () => {
    expect(() => syncModels(path.join(root, 'sync-no-bin'), { binary: '/nonexistent/opencode' })).toThrow()
  })
})

describe('resolveUsableModel', () => {
  const enabled: ModelProfile = { id: 'p/ok', provider: 'p', quality: 80, enabled: true, maxConcurrency: 1, schemaVersion: 2 }
  const disabled: ModelProfile = { id: 'p/off', provider: 'p', quality: 80, enabled: false, maxConcurrency: 1, schemaVersion: 2 }
  const cooling: ModelProfile = {
    id: 'p/cold',
    provider: 'p',
    quality: 80,
    enabled: true,
    maxConcurrency: 1,
    cooldownUntil: new Date(Date.now() + 60_000).toISOString(),
    schemaVersion: 2,
  }

  it('uses the preferred model when it is enabled and not cooling', () => {
    expect(resolveUsableModel([enabled, disabled], 'p/ok')?.modelId).toBe('p/ok')
    expect(resolveUsableModel([enabled, disabled], 'p/ok')?.fallback).toBe(false)
  })

  it('falls back to the next enabled non-cooling model when the preferred is disabled', () => {
    const r = resolveUsableModel([disabled, enabled], 'p/off')
    expect(r?.modelId).toBe('p/ok')
    expect(r?.fallback).toBe(true)
    expect(r?.reason).toContain('disabled')
  })

  it('falls back to the next enabled non-cooling model when the preferred is cooling', () => {
    const r = resolveUsableModel([cooling, enabled], 'p/cold')
    expect(r?.modelId).toBe('p/ok')
    expect(r?.fallback).toBe(true)
    expect(r?.reason).toContain('cooling')
  })

  it('respects an explicit choice absent from the catalogue', () => {
    expect(resolveUsableModel([enabled], 'p/absent')?.modelId).toBe('p/absent')
    expect(resolveUsableModel([enabled], 'p/absent')?.fallback).toBe(false)
  })

  it('falls back when no preferred is given and picks the first enabled non-cooling', () => {
    expect(resolveUsableModel([disabled, enabled, cooling])?.modelId).toBe('p/ok')
    expect(resolveUsableModel([disabled, enabled, cooling])?.fallback).toBe(false)
  })

  it('returns undefined when no usable model exists', () => {
    expect(resolveUsableModel([disabled])).toBeUndefined()
    expect(resolveUsableModel([cooling])).toBeUndefined()
    expect(resolveUsableModel([])).toBeUndefined()
    expect(resolveUsableModel([disabled], 'p/off')).toBeUndefined()
  })
})

