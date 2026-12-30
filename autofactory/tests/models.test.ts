import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { loadModels, resolveModel, modelEnabled } from '../packages/core/src/models.js'
import { type ModelProfile } from '../packages/core/src/types.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-models-'))

const m1: ModelProfile = { id: 'm1', provider: 'p', quality: 90, enabled: true, schemaVersion: 2 }
const m2: ModelProfile = { id: 'm2', provider: 'p', quality: 50, enabled: true, schemaVersion: 2 }
const m3: ModelProfile = { id: 'm3', provider: 'p', quality: 10, enabled: false, schemaVersion: 2 }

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
        { id: 'm1', provider: 'p', quality: 90, enabled: true, priority: 1, schemaVersion: 2 },
        { id: 'm2', provider: 'p', quality: 50, enabled: false, priority: 2, schemaVersion: 2 },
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
