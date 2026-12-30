import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import {
  detectNoProgress,
  detectRepeatFailure,
  decideSupervision,
  decisionTypeForAction,
  recordSupervisionDecision,
  type SupervisionPoint,
} from '../packages/core/src/supervise.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-supervise-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const pt = (
  iteration: number,
  planDone: number,
  planTotal = 2,
  extra: Partial<SupervisionPoint> = {},
): SupervisionPoint => ({ iteration, planDone, planTotal, ...extra })

describe('detectors', () => {
  it('detectNoProgress fires when the recent window has no change', () => {
    expect(detectNoProgress([pt(1, 1), pt(2, 1)], 2)).toBe(true)
    expect(detectNoProgress([pt(1, 1), pt(2, 2)], 2)).toBe(false)
    expect(detectNoProgress([pt(1, 1)], 2)).toBe(false)
    expect(
      detectNoProgress([pt(1, 1, 2, { probePassed: false }), pt(2, 1, 2, { probePassed: true })], 2),
    ).toBe(false)
  })

  it('detectRepeatFailure counts repeated failure keys', () => {
    const points = [
      pt(1, 0, 2, { failureKey: 'verify' }),
      pt(2, 0, 2, { failureKey: 'verify' }),
      pt(3, 0, 2, { failureKey: 'verify' }),
    ]
    expect(detectRepeatFailure(points, 3)).toEqual({ repeated: true, key: 'verify', count: 3 })
    expect(detectRepeatFailure(points, 4).repeated).toBe(false)
    expect(detectRepeatFailure([pt(1, 0), pt(2, 0)], 2).repeated).toBe(false)
  })
})

describe('decideSupervision', () => {
  const stuck = [pt(1, 1), pt(2, 1)]
  const repeated = [
    pt(1, 0, 2, { failureKey: 'verify' }),
    pt(2, 0, 2, { failureKey: 'verify' }),
    pt(3, 0, 2, { failureKey: 'verify' }),
  ]

  it('returns continue when healthy', () => {
    const d = decideSupervision({ points: [pt(1, 0), pt(2, 1)], decisions: [] })
    expect(d.action).toBe('continue')
    expect(d.noProgress).toBe(false)
    expect(d.repeatFailure).toBe(false)
  })

  it('escalates bounded actions retry -> replan -> backtrack -> degrade -> stop', () => {
    expect(decideSupervision({ points: stuck, decisions: [] }).action).toBe('retry')
    expect(decideSupervision({ points: stuck, decisions: [{ type: 'retry' }] }).action).toBe('replan')
    expect(decideSupervision({
      points: stuck, decisions: [{ type: 'retry' }, { type: 'replan' }],
    }).action).toBe('backtrack')
    expect(decideSupervision({
      points: stuck,
      decisions: [{ type: 'retry' }, { type: 'replan' }, { type: 'backtrack' }],
    }).action).toBe('degrade')
    expect(decideSupervision({
      points: stuck,
      decisions: [{ type: 'retry' }, { type: 'replan' }, { type: 'backtrack' }, { type: 'degrade' }],
    }).action).toBe('stop')
  })

  it('uses repeat failures and custom bounds', () => {
    const d = decideSupervision({
      points: repeated,
      decisions: [],
      bounds: { maxRetries: 0, repeatFailureThreshold: 3 },
    })
    expect(d.repeatFailure).toBe(true)
    expect(d.action).toBe('replan')
    expect(d.reason).toContain('repeat failure verify')
  })

  it('maps actions to decision types and records evidence', () => {
    expect(decisionTypeForAction('continue')).toBeUndefined()
    expect(decisionTypeForAction('stop')).toBe('escalate')
    expect(decisionTypeForAction('backtrack')).toBe('backtrack')
    const store = new FileStore(path.join(root, 'data'))
    const decision = decideSupervision({ points: stuck, decisions: [] })
    const recorded = recordSupervisionDecision(store, 'proj', 'obj', 'run-1', decision)
    expect(recorded?.type).toBe('retry')
    expect(recorded?.reason).toContain('supervision retry')
    expect(store.listDecisions('proj', 'obj')).toHaveLength(1)
    const none = recordSupervisionDecision(store, 'proj', 'obj', 'run-1', {
      ...decision, action: 'continue',
    })
    expect(none).toBeUndefined()
  })
})
