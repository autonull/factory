import { describe, it, expect } from 'vitest'
import {
  compileControlModel,
  requiredProbesForRigor,
  gatesForOversight,
  PRESETS,
  authorize,
  resolvePolicy,
  snapshotPolicy,
  type PresetName,
} from '../packages/core/src/policy.js'
import { newControlModel } from '../packages/core/src/types.js'

describe('compileControlModel', () => {
  it('builds monotonic grants across L0..L5', () => {
    const prev: Record<string, boolean> = {}
    for (const level of ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'] as const) {
      const cm = compileControlModel(`cm-${level.toLowerCase()}`, `m ${level}`, level)
      const enabled: Record<string, boolean> = {}
      for (const [cap, g] of Object.entries(cm.grants)) enabled[cap] = g.enabled
      for (const cap of Object.keys(prev)) {
        expect(enabled[cap]).toBe(true) // never loses a grant
      }
      for (const [cap, v] of Object.entries(enabled)) if (v) prev[cap] = true
      expect(cm.level).toBe(level)
      expect(cm.preset).toBe(true)
    }
  })

  it('never grants git.push by default', () => {
    for (const level of ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'] as const) {
      const cm = compileControlModel('cm', 'm', level)
      expect(cm.grants['git.push']?.enabled).not.toBe(true)
    }
  })

  it('applies preset dial overrides', () => {
    const base = compileControlModel('cm', 'm', 'L3', 'balanced')
    const ov = compileControlModel('cm', 'm', 'L3', 'overnight')
    expect(base.dials.oversight.value).toBe(1)
    expect(ov.dials.rigor.value).toBe(2)
    expect(ov.dials.thrift.value).toBe(0)
  })

  it('maps rigor to required probes and oversight to gates', () => {
    expect(requiredProbesForRigor(0)).toEqual([])
    expect(requiredProbesForRigor(1)).toEqual(['typecheck', 'test'])
    expect(requiredProbesForRigor(2)).toEqual(['typecheck', 'test', 'lint'])
    expect(gatesForOversight(0)).toEqual([])
    expect(gatesForOversight(1)).toEqual(['review-required'])
    expect(gatesForOversight(2)).toEqual(['human-approval'])

    const interactive = compileControlModel('cm', 'm', 'L2', 'interactive')
    expect(interactive.gates).toContain('human-approval')
    const flow = compileControlModel('cm', 'm', 'L2', 'flow')
    expect(flow.gates).not.toContain('human-approval')
    expect(flow.gates).not.toContain('review-required')
  })
})

describe('PRESETS', () => {
  it('has the four v1 presets', () => {
    expect(Object.keys(PRESETS)).toEqual([
      'interactive',
      'balanced',
      'flow',
      'overnight',
    ])
  })
})

describe('authorize', () => {
  it('denies disabled grant', () => {
    expect(authorize(undefined, 'read', '/x')).toEqual({
      allowed: false,
      reason: 'grant not enabled',
    })
    expect(
      authorize({ enabled: false } as any, 'write', '/x'),
    ).toEqual({ allowed: false, reason: 'grant not enabled' })
  })

  it('allows read within scope, denies outside', () => {
    const g = { enabled: true, scope: { paths: ['/repo/src'] } } as any
    expect(authorize(g, 'read', '/repo/src/index.ts')).toEqual({
      allowed: true,
    })
    expect(authorize(g, 'read', '/repo/secret/x')).toEqual({
      allowed: false,
      reason: 'path outside grant scope',
    })
  })

  it('allows exec only for allowlisted commands', () => {
    const g = {
      enabled: true,
      scope: { commands: ['node', 'tsc'] },
    } as any
    expect(authorize(g, 'exec', 'node tsc.js')).toEqual({ allowed: true })
    expect(authorize(g, 'exec', 'rm -rf /')).toEqual({
      allowed: false,
      reason: 'command not in allowlist',
    })
  })
})

describe('resolvePolicy', () => {
  it('inherits global -> project -> objective', () => {
    const global = {
      grants: { 'repo.read': { enabled: true } },
      dials: { rigor: { value: 2 } },
      gates: ['human-commits'],
    } as any
    const project = {
      grants: { 'repo.write': { enabled: true } },
      dials: { rigor: { value: 1 } },
      gates: ['plan-edits'],
    } as any
    const objective = { dials: { thrift: { value: 0 } } } as any

    const p = resolvePolicy({ global, project, objective })
    expect(p.grants['repo.read']?.enabled).toBe(true)
    expect(p.grants['repo.write']?.enabled).toBe(true)
    expect(p.dials.rigor.value).toBe(1) // project overrides global
    expect(p.dials.thrift.value).toBe(0) // objective adds
    expect(p.gates).toEqual(['plan-edits']) // last non-empty wins
  })

  it('works with partial layers', () => {
    expect(resolvePolicy({}).grants).toEqual({})
    expect(resolvePolicy({ project: { grants: {}, dials: {}, gates: [] } }).gates)
      .toEqual([])
  })
})

describe('snapshotPolicy', () => {
  it('deep-copies so mutations do not leak', () => {
    const p = {
      grants: { 'repo.read': { enabled: true, scope: { paths: ['/a'] } } },
      dials: { rigor: { value: 2 } },
      gates: ['g'],
    } as any
    const s = snapshotPolicy(p)
    s.grants['repo.read'].enabled = false
    s.dials.rigor.value = 0
    expect(p.grants['repo.read'].enabled).toBe(true)
    expect(p.dials.rigor.value).toBe(2)
  })
})

describe('newControlModel default', () => {
  it('parses with empty grants/dials', () => {
    const cm = newControlModel('cm', 'm', 'L2')
    expect(cm.level).toBe('L2')
    expect(cm.grants).toEqual({})
    expect(cm.schemaVersion).toBe(2)
  })
})
