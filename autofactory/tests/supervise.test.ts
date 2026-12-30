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
  superviseObjective,
  type SupervisionPoint,
} from '../packages/core/src/supervise.js'
import { newObjective, newProject } from '../packages/core/src/types.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-supervise-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))
const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')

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

describe('superviseObjective', () => {
  function setup(name: string, planText: string, prompt?: string) {
    const dir = path.join(root, name)
    const repo = path.join(dir, 'repo')
    fs.mkdirSync(repo, { recursive: true })
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, planText, 'utf8')
    const store = new FileStore(path.join(dir, 'data'))
    store.writeProject(newProject('proj', 'Proj', repo))
    const objective = newObjective('proj', 'obj', 'Supervise', 'supervise', {
      planPath: 'TODO.md',
      ...(prompt ? { prompt } : {}),
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)
    return { store, repo, planPath, objective }
  }

  it('passes on the deterministic baseline without an LM replan', async () => {
    const { store, objective } = setup('baseline-pass', '- [x] done\n')
    const result = await superviseObjective(store, 'proj', 'obj', objective, {
      probes: ['plan.progress'],
    })
    expect(result.status).toBe('achieved')
    expect(result.baselinePassed).toBe(true)
    expect(result.replans).toBe(0)
    expect(result.summary.runs[0].flowDefId).toBe('supervise')
    expect(store.readObjective('proj', 'obj')?.status).toBe('achieved')
    expect(fs.existsSync(path.join(store.objectiveDir('proj', 'obj'), 'report.md'))).toBe(true)
  })

  it('fails the baseline without a replan prompt and records escalate evidence', async () => {
    const { store, objective } = setup('baseline-fail', '- [ ] todo\n')
    const result = await superviseObjective(store, 'proj', 'obj', objective, {
      probes: ['plan.progress'],
    })
    expect(result.status).toBe('failed')
    expect(result.baselinePassed).toBe(false)
    expect(result.replans).toBe(0)
    expect(store.listDecisions('proj', 'obj').some((d) => d.type === 'escalate')).toBe(true)
  })

  it('runs one contracted LM replan when the baseline fails and then passes', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    const { store, planPath, objective } = setup('replan', '- [ ] todo\n', 'tick the plan')
    fs.writeFileSync(
      path.join(root, 'replan', 'data', 'models.json'),
      JSON.stringify([
        { id: 'fake/m', provider: 'fake', quality: 50, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    try {
      const result = await superviseObjective(store, 'proj', 'obj', objective, {
        probes: ['plan.progress'],
        prompt: 'tick the plan',
        binary: FIXTURE,
        extraArgs: ['--tick-plan', planPath],
      })
      expect(result.status).toBe('achieved')
      expect(result.baselinePassed).toBe(false)
      expect(result.finalPassed).toBe(true)
      expect(result.replans).toBe(1)
      expect(store.listDecisions('proj', 'obj').some((d) => d.type === 'replan')).toBe(true)
      expect(store.listObservations('proj', 'obj').filter((o) => o.probe === 'plan.progress').length).toBeGreaterThanOrEqual(2)
      expect(fs.readFileSync(planPath, 'utf8')).toContain('[x]')
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })
})
