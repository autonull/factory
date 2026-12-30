import { describe, it, expect } from 'vitest'
import { newObservation, type Observation } from '../packages/core/src/types.js'
import { evaluateAcceptance, latestObservation, objectiveStatus } from '../packages/core/src/evaluation.js'

function obs(probe: string, at: string, output: Record<string, unknown>): Observation {
  return newObservation(undefined, probe, 'measured', `step:${probe}`, { output, at })
}

describe('latestObservation', () => {
  it('returns the latest observation for a probe by timestamp', () => {
    const obsList = [
      obs('verify', '2026-01-01T00:00:00Z', { exitCode: 1 }),
      obs('verify', '2026-01-02T00:00:00Z', { exitCode: 0 }),
      obs('lint', '2026-01-02T00:00:00Z', { exitCode: 0 }),
    ]
    expect(latestObservation(obsList, 'verify')?.output?.exitCode).toBe(0)
    expect(latestObservation(obsList, 'lint')?.output?.exitCode).toBe(0)
    expect(latestObservation(obsList, 'test')).toBeUndefined()
  })
})

describe('evaluateAcceptance', () => {
  it('== passes when scalar equals target', () => {
    const obsList = [obs('verify', '2026-01-01T00:00:00Z', { exitCode: 0 })]
    const e = evaluateAcceptance([{ probe: 'verify', op: '==', target: 0 }], obsList)
    expect(e.allPassed).toBe(true)
    expect(e.criteria[0].passed).toBe(true)
    expect(e.criteria[0].value).toBe(0)
  })

  it('== fails when scalar differs from target', () => {
    const obsList = [obs('verify', '2026-01-01T00:00:00Z', { exitCode: 1 })]
    const e = evaluateAcceptance([{ probe: 'verify', op: '==', target: 0 }], obsList)
    expect(e.allPassed).toBe(false)
    expect(e.criteria[0].passed).toBe(false)
  })

  it('pass op treats complete=true as passed', () => {
    const obsList = [obs('plan.progress', '2026-01-01T00:00:00Z', { complete: true })]
    const e = evaluateAcceptance([{ probe: 'plan.progress', op: 'pass', target: true }], obsList)
    expect(e.allPassed).toBe(true)
  })

  it('pass op treats complete=false as failed', () => {
    const obsList = [obs('plan.progress', '2026-01-01T00:00:00Z', { complete: false })]
    const e = evaluateAcceptance([{ probe: 'plan.progress', op: 'pass', target: true }], obsList)
    expect(e.allPassed).toBe(false)
  })

  it('missing observation => criterion fails', () => {
    const e = evaluateAcceptance([{ probe: 'verify', op: '==', target: 0 }], [])
    expect(e.allPassed).toBe(false)
    expect(e.criteria[0].value).toBeUndefined()
  })

  it('contains op', () => {
    const obsList = [obs('lint', '2026-01-01T00:00:00Z', { stdout: 'warning: unused var' })]
    const e = evaluateAcceptance([{ probe: 'lint', op: 'contains', target: 'unused' }], obsList)
    expect(e.allPassed).toBe(true)
  })

  it('pass op uses explicit passed=true for a command probe', () => {
    const obsList = [
      obs('verify', '2026-01-01T00:00:00Z', { passed: true, exitCode: 0 }),
    ]
    const e = evaluateAcceptance([{ probe: 'verify', op: 'pass', target: true }], obsList)
    expect(e.allPassed).toBe(true)
    expect(e.criteria[0].value).toBe(true)
  })

  it('pass op uses explicit passed=false for a failed command probe', () => {
    const obsList = [
      obs('verify', '2026-01-01T00:00:00Z', { passed: false, exitCode: 1 }),
    ]
    const e = evaluateAcceptance([{ probe: 'verify', op: 'pass', target: true }], obsList)
    expect(e.allPassed).toBe(false)
    expect(e.criteria[0].value).toBe(false)
  })

  it('pass op falls back to exitCode===0 when no passed/complete exists', () => {
    const obsList = [obs('verify', '2026-01-01T00:00:00Z', { exitCode: 0 })]
    const e = evaluateAcceptance([{ probe: 'verify', op: 'pass', target: true }], obsList)
    expect(e.allPassed).toBe(true)
  })

  it('== op uses exitCode scalar even when passed is present', () => {
    const obsList = [
      obs('verify', '2026-01-01T00:00:00Z', { passed: true, exitCode: 0 }),
    ]
    const e = evaluateAcceptance([{ probe: 'verify', op: '==', target: 0 }], obsList)
    expect(e.allPassed).toBe(true)
    expect(e.criteria[0].value).toBe(0)
  })

  it('failed probe satisfies neither pass nor ==', () => {
    const obsList = [
      obs('verify', '2026-01-01T00:00:00Z', { passed: false, exitCode: 1 }),
    ]
    const pass = evaluateAcceptance([{ probe: 'verify', op: 'pass', target: true }], obsList)
    const eq = evaluateAcceptance([{ probe: 'verify', op: '==', target: 0 }], obsList)
    expect(pass.allPassed).toBe(false)
    expect(eq.allPassed).toBe(false)
  })
})

describe('objectiveStatus', () => {
  it('achieved when all pass', () => {
    expect(objectiveStatus({ allPassed: true, criteria: [] })).toBe('achieved')
  })
  it('failed when any fails', () => {
    expect(objectiveStatus({ allPassed: false, criteria: [] })).toBe('failed')
  })
})
