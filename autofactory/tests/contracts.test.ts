import { describe, it, expect } from 'vitest'
import {
  clampAutonomy,
  checkContractChange,
} from '../packages/core/src/contracts.js'
import { compileControlModel } from '../packages/core/src/policy.js'

describe('clampAutonomy', () => {
  it('clamps levels above the project ceiling', () => {
    expect(clampAutonomy('L4', 'L1')).toBe('L1')
    expect(clampAutonomy('L1', 'L4')).toBe('L1')
    expect(clampAutonomy('L3')).toBe('L3')
  })
})

describe('checkContractChange', () => {
  const base = {
    acceptance: [{ probe: 'verify', op: 'pass', target: true }],
    budget: { maxTokens: 100, maxUsd: 1, onExhaustion: 'stop' },
    grants: { 'repo.read': { enabled: true }, 'repo.write': { enabled: true } },
    maxAutonomy: 'L2',
    push: false,
  }

  it('allows strengthening or unchanged contracts', () => {
    expect(checkContractChange(base, { ...base })).toEqual([])
    expect(checkContractChange(base, {
      ...base,
      acceptance: [...base.acceptance, { probe: 'test', op: 'pass', target: true }],
      budget: { maxTokens: 50, maxUsd: 1, onExhaustion: 'stop' },
    })).toEqual([])
  })

  it('rejects removed acceptance criteria', () => {
    const v = checkContractChange(base, { ...base, acceptance: [] })
    expect(v.some((x) => x.includes('acceptance'))).toBe(true)
  })

  it('rejects raised budget limits and weakened exhaustion', () => {
    const raised = checkContractChange(base, {
      ...base, budget: { maxTokens: 1000, maxUsd: 1, onExhaustion: 'stop' },
    })
    expect(raised.some((x) => x.includes('maxTokens'))).toBe(true)
    const weakened = checkContractChange(base, {
      ...base, budget: { maxTokens: 100, maxUsd: 1, onExhaustion: 'pause' },
    })
    expect(weakened.some((x) => x.includes('onExhaustion'))).toBe(true)
  })

  it('rejects newly enabled grants and git.push', () => {
    const v = checkContractChange(base, {
      ...base,
      grants: { ...base.grants, 'git.push': { enabled: true } },
    })
    expect(v.some((x) => x.includes('grant enabled: git.push'))).toBe(true)
  })

  it('rejects raised ceilings and agent-enabled push', () => {
    const v = checkContractChange(base, { ...base, maxAutonomy: 'L4', push: true })
    expect(v.some((x) => x.includes('maxAutonomy'))).toBe(true)
    expect(v.some((x) => x.includes('push'))).toBe(true)
  })

  it('never grants git.push by default', () => {
    for (const level of ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'] as const) {
      expect(compileControlModel('cm', 'm', level).grants['git.push']?.enabled).not.toBe(true)
    }
  })
})
