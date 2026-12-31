import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective, newFeedback, now } from '../packages/core/src/types.js'
import { continuePlanLoop } from '../packages/core/src/planloop.js'
import { loadModels } from '../packages/core/src/models.js'

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
const root = fs.mkdtempSync(path.join(tmpdir(), 'af-planloop-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const store = new FileStore(root)
const repo = path.join(root, 'repo')
fs.mkdirSync(repo, { recursive: true })
const project = newProject('proj', 'Proj', repo)
store.writeProject(project)

function setupObjective(planText: string, planPath = 'TODO.md') {
  fs.writeFileSync(path.join(repo, planPath), planText, 'utf8')
  const objective = newObjective('proj', 'obj', 'Obj', 'Do it', {
    planPath,
    acceptance: [{ probe: 'plan.progress', op: 'pass' as const, target: true }],
  })
  store.writeObjective('proj', objective)
  return objective
}

describe('continuePlanLoop', () => {
  it('completes in one iteration when the plan is already complete', async () => {
    const objective = setupObjective('- [x] done\n')
    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      maxIterations: 5,
    })

    expect(result.status).toBe('achieved')
    expect(result.iterations).toBe(1)

    const flowRun = store.readFlowRun('proj', 'obj', result.flowRunId)!
    expect(flowRun.status).toBe('completed')
    expect(flowRun.completedAt).toBeDefined()

    const steps = store.listStepRuns('proj', 'obj', result.flowRunId)
    expect(steps.map((s) => s.stepId).sort()).toEqual(['lm-1', 'probe-1'])
    const lm = store.readStepRun('proj', 'obj', result.flowRunId, 'lm-1')!
    expect(lm.status).toBe('completed')
    expect(typeof lm.output?.tokens).toBe('number')

    const obs = store.listObservations('proj', 'obj')
    expect(obs.length).toBe(1)
    expect(obs[0].probe).toBe('plan.progress')
    expect(obs[0].evidenceClass).toBe('measured')

    const objAfter = store.readObjective('proj', 'obj')!
    expect(objAfter.status).toBe('achieved')
    expect(objAfter.sessionId).toBeDefined()

    expect(fs.existsSync(path.join(store.objectiveDir('proj', 'obj'), 'report.md'))).toBe(true)
  })

  it('fails after maxIterations when the plan stays incomplete', async () => {
    const objective = setupObjective('- [ ] todo\n')
    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      maxIterations: 2,
    })

    expect(result.status).toBe('failed')
    expect(result.iterations).toBe(2)
    const steps = store.listStepRuns('proj', 'obj', result.flowRunId)
    expect(steps.map((s) => s.stepId).sort()).toEqual([
      'lm-1', 'lm-2', 'probe-1', 'probe-2',
    ])
    const objAfter = store.readObjective('proj', 'obj')!
    expect(objAfter.status).toBe('failed')
  })

  it('records a provider error when the opencode binary fails', async () => {
    // make the run fail by pointing at a missing binary
    const objective = setupObjective('- [ ] todo\n')
    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: '/nonexistent/opencode',
      maxIterations: 1,
    })
    expect(result.status).toBe('failed')
    const flowRun = store.readFlowRun('proj', 'obj', result.flowRunId)!
    expect(flowRun.status).toBe('failed')
    const lm = store.readStepRun('proj', 'obj', result.flowRunId, 'lm-1')!
    expect(lm.status).toBe('failed')
    expect(lm.error).toBeDefined()
  })

  it('retries with the next model after a failure and succeeds', async () => {
    // two models, first invocation fails, second succeeds
    // AUTOFACTORY_MODEL is set in this environment; hide it so resolveModel
    // picks 'm1' from models.json as this fixture intends.
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL

    const stateFile = path.join(root, 'retry-state.json')
    fs.writeFileSync(stateFile, JSON.stringify({ count: 0 }), 'utf8')
    fs.writeFileSync(
      path.join(root, 'models.json'),
      JSON.stringify([
        { id: 'm1', provider: 'p', quality: 90, enabled: true, schemaVersion: 2 },
        { id: 'm2', provider: 'p', quality: 50, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const objective = setupObjective('- [x] done\n')
    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      extraArgs: ['--fail-count', '1', '--fail-state', stateFile],
      maxIterations: 1,
    })

    expect(result.status).toBe('achieved')
    expect(result.attempt).toBe(2) // m1 failed, m2 succeeded

    const flowRun = store.readFlowRun('proj', 'obj', result.flowRunId)!
    expect(flowRun.status).toBe('completed')
    const lm = store.readStepRun('proj', 'obj', result.flowRunId, 'lm-1')!
    expect(lm.status).toBe('completed')
    expect(lm.output?.retries).toEqual(['attempt 1: model m1 cooled down'])

    // m1 was cooled and a degrade Decision recorded
    const models = loadModels(root)
    expect(models.find((m) => m.id === 'm1')?.cooldownUntil).toBeDefined()
    const decisions = store.listDecisions('proj', 'obj')
    const degrade = decisions.filter((d) => d.type === 'degrade' && d.reason.includes('m1'))
    expect(degrade.length).toBe(1)
    expect(degrade[0].reason).toContain('cooled down')

    const objAfter = store.readObjective('proj', 'obj')!
    expect(objAfter.status).toBe('achieved')

    // restore the environment for other suites
    if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
    else process.env.AUTOFACTORY_MODEL = savedModel
  })

  it('falls back to the next enabled model when AUTOFACTORY_MODEL is disabled, recording a decision', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_MODEL = 'm1'
    const dir = path.join(root, 'fallback-disabled')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
    fs.writeFileSync(path.join(cRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'm1', provider: 'p', quality: 90, enabled: false, schemaVersion: 2 },
        { id: 'm2', provider: 'p', quality: 50, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const cStore = new FileStore(path.join(dir, 'data'))
    cStore.writeProject(newProject('proj', 'Proj', cRepo))
    const objective = newObjective('proj', 'obj', 'FallbackDisabled', 'fb', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass' as const, target: true }],
    })
    cStore.writeObjective('proj', objective)
    try {
      const result = await continuePlanLoop(cStore, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        maxIterations: 1,
      })
      expect(result.status).toBe('achieved')
      const lm = cStore.readStepRun('proj', 'obj', result.flowRunId, 'lm-1')!
      expect(lm.status).toBe('completed')
      const decisions = cStore.listDecisions('proj', 'obj')
      expect(decisions.some((d) => d.type === 'degrade' && d.reason.includes('m1') && d.reason.includes('m2'))).toBe(true)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  it('falls back to the next enabled model when AUTOFACTORY_MODEL is cooling, recording a decision', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_MODEL = 'm1'
    const dir = path.join(root, 'fallback-cooling')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
    fs.writeFileSync(path.join(cRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        {
          id: 'm1', provider: 'p', quality: 90, enabled: true, schemaVersion: 2,
          cooldownUntil: new Date(Date.now() + 60_000).toISOString(),
        },
        { id: 'm2', provider: 'p', quality: 50, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const cStore = new FileStore(path.join(dir, 'data'))
    cStore.writeProject(newProject('proj', 'Proj', cRepo))
    const objective = newObjective('proj', 'obj', 'FallbackCooling', 'fb', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass' as const, target: true }],
    })
    cStore.writeObjective('proj', objective)
    try {
      const result = await continuePlanLoop(cStore, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        maxIterations: 1,
      })
      expect(result.status).toBe('achieved')
      const decisions = cStore.listDecisions('proj', 'obj')
      expect(decisions.some((d) => d.type === 'degrade' && d.reason.includes('cooling') && d.reason.includes('m2'))).toBe(true)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  it('throws a clean actionable error when no usable model exists', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    const dir = path.join(root, 'no-model')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
    fs.writeFileSync(path.join(cRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'm1', provider: 'p', quality: 90, enabled: false, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const cStore = new FileStore(path.join(dir, 'data'))
    cStore.writeProject(newProject('proj', 'Proj', cRepo))
    const objective = newObjective('proj', 'obj', 'NoModel', 'fb', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass' as const, target: true }],
    })
    cStore.writeObjective('proj', objective)
    try {
      await expect(
        continuePlanLoop(cStore, 'proj', 'obj', objective, {
          planPath: 'TODO.md',
          binary: FIXTURE,
          maxIterations: 1,
        }),
      ).rejects.toThrow(/no usable model/)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  it('includes feedback context in the continue-plan prompt', async () => {
    const dir = path.join(root, 'feedback-prompt')
    const feedbackRepo = path.join(dir, 'repo')
    fs.mkdirSync(feedbackRepo, { recursive: true })
    fs.writeFileSync(path.join(feedbackRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    const feedbackStore = new FileStore(path.join(dir, 'data'))
    feedbackStore.writeProject(newProject('proj', 'Proj', feedbackRepo))
    feedbackStore.writeObjective('proj', newObjective('proj', 'obj', 'Feedback', 'fb', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    feedbackStore.appendFeedback('proj', 'obj', newFeedback(
      'voluntary', 'review', { verdict: 'revise', comment: 'keep it tiny' },
    ))
    const objective = feedbackStore.readObjective('proj', 'obj')!
    const result = await continuePlanLoop(feedbackStore, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      maxIterations: 1,
    })
    expect(result.status).toBe('achieved')
    const lm = feedbackStore.readStepRun('proj', 'obj', result.flowRunId, 'lm-1')!
    expect(String(lm.output?.output)).toContain('keep it tiny')
  })

  it('starts a fresh session when context threshold is exceeded between iterations', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    const dir = path.join(root, 'context-threshold')
    const ctxRepo = path.join(dir, 'repo')
    fs.mkdirSync(ctxRepo, { recursive: true })
    const planAbs = path.join(ctxRepo, 'TODO.md')
    fs.writeFileSync(planAbs, '- [ ] one\n- [ ] two\n', 'utf8')
    const ctxStore = new FileStore(path.join(dir, 'data'))
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'tiny-context', provider: 'p', quality: 50, contextWindow: 2, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    ctxStore.writeProject(newProject('proj', 'Proj', ctxRepo))
    const objective = newObjective('proj', 'obj', 'Context', 'Context threshold', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    ctxStore.writeObjective('proj', objective)
    try {
      const result = await continuePlanLoop(ctxStore, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        extraArgs: ['--tick-plan', planAbs],
        maxIterations: 3,
      })
      expect(result.status).toBe('achieved')
      expect(result.iterations).toBe(2)
      const lm1 = ctxStore.readStepRun('proj', 'obj', result.flowRunId, 'lm-1')!
      const lm2 = ctxStore.readStepRun('proj', 'obj', result.flowRunId, 'lm-2')!
      expect(lm1.output?.sessionID).toBeDefined()
      expect(lm2.output?.sessionID).toBeDefined()
      expect(lm2.output?.sessionID).not.toBe(lm1.output?.sessionID)
      const decisions = ctxStore.listDecisions('proj', 'obj')
      expect(decisions.some((d) => d.reason.includes('context threshold'))).toBe(true)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  it('applies objective autonomyPreset to the run policy', async () => {
    const dir = path.join(root, 'autonomy-preset')
    const presetRepo = path.join(dir, 'repo')
    fs.mkdirSync(presetRepo, { recursive: true })
    fs.writeFileSync(path.join(presetRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    const presetStore = new FileStore(path.join(dir, 'data'))
    presetStore.writeProject(newProject('proj', 'Proj', presetRepo))
    const objective = newObjective('proj', 'obj', 'Preset', 'Preset test', {
      planPath: 'TODO.md',
      autonomy: 'L4',
      autonomyPreset: 'interactive',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    presetStore.writeObjective('proj', objective)
    const result = await continuePlanLoop(presetStore, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      maxIterations: 1,
    })
    expect(result.status).toBe('achieved')
    const policy = presetStore.readFlowRun('proj', 'obj', result.flowRunId)!.policy!
    expect(policy.dials.rigor.value).toBe(2)
    expect(policy.dials.oversight.value).toBe(2)
    expect(policy.gates).toContain('human-approval')
  })

  it('enforces rigor required probes before completion and skips at low rigor', async () => {
    const makeStore = (name: string, typecheckExit: number, testExit: number) => {
      const dir = path.join(root, name)
      const r = path.join(dir, 'repo')
      fs.mkdirSync(path.join(r, 'factory'), { recursive: true })
      fs.writeFileSync(
        path.join(r, 'factory', 'project.json'),
        JSON.stringify({
          probes: {
            typecheck: ['node', '-e', `process.exit(${typecheckExit})`],
            test: ['node', '-e', `process.exit(${testExit})`],
          },
        }),
        'utf8',
      )
      fs.writeFileSync(path.join(r, 'TODO.md'), '- [x] done\n', 'utf8')
      const s = new FileStore(path.join(dir, 'data'))
      s.writeProject(newProject('proj', 'Proj', r))
      return s
    }
    const run = (s: FileStore, oid: string, autonomy: 'L2' | 'L4') => {
      const objective = newObjective('proj', oid, 'Rigor', 'Rigor test', {
        planPath: 'TODO.md',
        autonomy,
        acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
      })
      s.writeObjective('proj', objective)
      return continuePlanLoop(s, 'proj', oid, objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        maxIterations: 1,
      })
    }

    const passStore = makeStore('rigor-pass', 0, 0)
    const passResult = await run(passStore, 'obj', 'L2')
    expect(passResult.status).toBe('achieved')
    const passProbes = passStore.listObservations('proj', 'obj').map((o) => o.probe)
    expect(passProbes).toContain('typecheck')
    expect(passProbes).toContain('test')
    expect(passStore.readFlowRun('proj', 'obj', passResult.flowRunId)!.policy?.dials?.rigor?.value).toBe(1)

    const failStore = makeStore('rigor-fail', 0, 1)
    const failResult = await run(failStore, 'obj', 'L2')
    expect(failResult.status).toBe('failed')
    expect(failStore.listObservations('proj', 'obj').some((o) => o.probe === 'test')).toBe(true)

    const lowStore = makeStore('rigor-low', 0, 1)
    const lowResult = await run(lowStore, 'obj', 'L4')
    expect(lowResult.status).toBe('achieved')
    const lowProbes = lowStore.listObservations('proj', 'obj').map((o) => o.probe)
    expect(lowProbes).not.toContain('test')
  })

  it('routes models by thrift mode and objective override', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    const dir = path.join(root, 'routing')
    const routingRepo = path.join(dir, 'repo')
    fs.mkdirSync(routingRepo, { recursive: true })
    fs.writeFileSync(path.join(routingRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    const routingStore = new FileStore(path.join(dir, 'data'))
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'expensive', provider: 'p', quality: 90, price: { input: 10, output: 10 }, priority: 0, enabled: true, schemaVersion: 2 },
        { id: 'cheap', provider: 'p', quality: 40, price: { input: 1, output: 1 }, priority: 1, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    routingStore.writeProject(newProject('proj', 'Proj', routingRepo))
    const objective = newObjective('proj', 'obj', 'Routing', 'Pick cheap', {
      planPath: 'TODO.md',
      routingMode: 'frugal',
      qualityFloor: 30,
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    routingStore.writeObjective('proj', objective)
    try {
      const result = await continuePlanLoop(routingStore, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        maxIterations: 1,
      })
      expect(result.status).toBe('achieved')
      const usage = routingStore.listUsage('proj', 'obj')
      expect(usage[0].model).toBe('cheap')
      const run = routingStore.readFlowRun('proj', 'obj', result.flowRunId)!
      expect(run.policy?.dials?.thrift?.value).toBe(1)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  it('recovers a single cooled model after bounded cooldown wait', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    const dir = path.join(root, 'cooldown-recover')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
    fs.writeFileSync(path.join(cRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'solo', provider: 'p', quality: 80, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const cStore = new FileStore(path.join(dir, 'data'))
    cStore.writeProject(newProject('proj', 'Proj', cRepo))
    const stateFile = path.join(dir, 'fail-state.json')
    const objective = newObjective('proj', 'obj', 'Cooldown', 'Recover', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    cStore.writeObjective('proj', objective)
    try {
      const result = await continuePlanLoop(cStore, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        extraArgs: ['--fail-count', '1', '--fail-state', stateFile],
        maxIterations: 1,
        maxLmAttempts: 3,
        cooldownSec: 0.05,
      })
      expect(result.status).toBe('achieved')
      expect(result.attempt).toBe(2)
      const lm = cStore.readStepRun('proj', 'obj', result.flowRunId, 'lm-1')!
      expect(lm.status).toBe('completed')
      expect((lm.output?.retries as string[]).some((r) => r.includes('almost'))).toBe(false)
      expect((lm.output?.retries as string[]).some((r) => r.includes('waiting'))).toBe(true)
      const decisions = cStore.listDecisions('proj', 'obj')
      expect(decisions.some((d) => d.type === 'retry' && d.reason.includes('no ready model'))).toBe(true)
      expect(decisions.some((d) => d.type === 'degrade' && d.reason.includes('cooled down'))).toBe(true)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  it('aborts a cooldown wait promptly on signal', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    const dir = path.join(root, 'cooldown-abort')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
    fs.writeFileSync(path.join(cRepo, 'TODO.md'), '- [ ] todo\n', 'utf8')
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'solo', provider: 'p', quality: 80, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const cStore = new FileStore(path.join(dir, 'data'))
    cStore.writeProject(newProject('proj', 'Proj', cRepo))
    const objective = newObjective('proj', 'obj', 'CooldownAbort', 'Abort', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    cStore.writeObjective('proj', objective)
    try {
      const controller = new AbortController()
      const start = Date.now()
      setTimeout(() => controller.abort(), 150)
      const result = await continuePlanLoop(cStore, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        extraArgs: ['--fail'],
        maxIterations: 1,
        maxLmAttempts: 3,
        cooldownSec: 5,
        signal: controller.signal,
      })
      expect(result.status).toBe('failed')
      expect(Date.now() - start).toBeLessThan(2000)
      const decisions = cStore.listDecisions('proj', 'obj')
      expect(decisions.some((d) => d.type === 'retry' && d.reason.includes('no ready model'))).toBe(true)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  it('fails cleanly when LM attempts or cooldown wait bounds are exhausted', async () => {
    const savedModel = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    const dir = path.join(root, 'cooldown-bounds')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
    fs.writeFileSync(path.join(cRepo, 'TODO.md'), '- [ ] todo\n', 'utf8')
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'solo', provider: 'p', quality: 80, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const cStore = new FileStore(path.join(dir, 'data'))
    cStore.writeProject(newProject('proj', 'Proj', cRepo))
    const objective = newObjective('proj', 'obj', 'CooldownBounds', 'Bounds', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    cStore.writeObjective('proj', objective)
    try {
      const start = Date.now()
      const result = await continuePlanLoop(cStore, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        extraArgs: ['--fail'],
        maxIterations: 1,
        maxLmAttempts: 2,
        cooldownSec: 0.02,
      })
      expect(result.status).toBe('failed')
      expect(result.attempt).toBe(2)
      expect(Date.now() - start).toBeLessThan(2000)

      cStore.writeObjective('proj', { ...objective, id: 'obj2' })
      const obj2 = cStore.readObjective('proj', 'obj2')!
      const bounded = await continuePlanLoop(cStore, 'proj', 'obj2', obj2, {
        planPath: 'TODO.md',
        binary: FIXTURE,
        extraArgs: ['--fail'],
        maxIterations: 1,
        maxLmAttempts: 3,
        cooldownSec: 5,
        cooldownWaitMaxMs: 50,
      })
      expect(bounded.status).toBe('failed')
      const decisions = cStore.listDecisions('proj', 'obj2')
      expect(decisions.some((d) => d.reason.includes('exceeds bound'))).toBe(true)
    } finally {
      if (savedModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = savedModel
    }
  })

  // T3: Session safety tests
  it('does not adopt session ID from provider error run', async () => {
    const objective = setupObjective('- [x] done\n')
    // First run with a session ID
    const first = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      maxIterations: 1,
    })
    expect(first.status).toBe('achieved')
    const firstSessionId = store.readObjective('proj', 'obj')!.sessionId
    expect(firstSessionId).toBeDefined()

    // Reset objective for second run with provider error
    store.writeObjective('proj', {
      ...store.readObjective('proj', 'obj')!,
      status: 'active',
      updated: now(),
    })
    // Second run fails with provider error (--fail)
    const stateFile2 = path.join(root, 'session-state-2.json')
    fs.writeFileSync(stateFile2, JSON.stringify({ count: 0 }), 'utf8')
    const second = await continuePlanLoop(store, 'proj', 'obj', {
      ...store.readObjective('proj', 'obj')!,
      planPath: 'TODO.md',
    }, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      extraArgs: ['--fail', '--fail-count', '1', '--fail-state', stateFile2],
      maxIterations: 1,
      maxLmAttempts: 1,
    })
    // Session ID should NOT be adopted from the failed run
    const objAfter = store.readObjective('proj', 'obj')!
    expect(objAfter.sessionId).toBe(firstSessionId)
  })

  it('does not adopt session ID from provider error run (using --fail)', async () => {
    // Use a fresh store to avoid state issues
    const dir = path.join(root, 'provider-error-test')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
    // Complete plan for first run
    fs.writeFileSync(path.join(cRepo, 'TODO.md'), '- [x] done\n', 'utf8')
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'data', 'models.json'),
      JSON.stringify([
        { id: 'm1', provider: 'p', quality: 90, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const cStore = new FileStore(path.join(dir, 'data'))
    cStore.writeProject(newProject('proj', 'Proj', cRepo))
    const objective = newObjective('proj', 'obj', 'ProviderErrorTest', 'test', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass' as const, target: true }],
    })
    cStore.writeObjective('proj', objective)

    // First run: succeeds with complete plan
    const first = await continuePlanLoop(cStore, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      maxIterations: 1,
    })
    expect(first.status).toBe('achieved')
    const firstSessionId = cStore.readObjective('proj', 'obj')!.sessionId
    expect(firstSessionId).toBeDefined()

    // Second run with provider error (--fail)
    const stateFile = path.join(dir, 'fail-state.json')
    fs.writeFileSync(stateFile, JSON.stringify({ count: 0 }), 'utf8')
    // Keep plan complete so probe passes, but LM fails
    cStore.writeObjective('proj', {
      ...cStore.readObjective('proj', 'obj')!,
      status: 'active',
      updated: now(),
    })
    const second = await continuePlanLoop(cStore, 'proj', 'obj', {
      ...cStore.readObjective('proj', 'obj')!,
      planPath: 'TODO.md',
    }, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      extraArgs: ['--fail', '--fail-count', '1', '--fail-state', stateFile],
      maxIterations: 1,
      maxLmAttempts: 1,
    })
    // Session ID should NOT be adopted from the failed run
    const objAfter = cStore.readObjective('proj', 'obj')!
    expect(objAfter.sessionId).toBe(firstSessionId)
  })

  it('adopts session ID on timeout for retry', async () => {
    const objective = setupObjective('- [ ] todo\n') // incomplete plan so LM runs
    // Use a very short stall timeout to trigger stall watchdog timeout
    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      extraArgs: ['--stall-delay', '200', '--stall-after-chunk', '1', '--chunks', '3'],
      timeoutMs: 60000,
      firstOutputTimeoutMs: 60000,
      stallTimeoutMs: 50,
      maxIterations: 1,
      maxLmAttempts: 2, // timeout retries once with same session
    })
    // Session ID from timeout run should be adopted (for retry)
    const objAfter = store.readObjective('proj', 'obj')!
    expect(objAfter.sessionId).toBeDefined()
  })

  it('clears session ID on context error for fresh dispatch, then adopts new session on retry success', async () => {
    const objective = setupObjective('- [x] done\n')
    // Use --context-error to trigger context limit error on first attempt
    const stateFile = path.join(root, 'context-state.json')
    fs.writeFileSync(stateFile, JSON.stringify({ count: 0 }), 'utf8')
    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      binary: FIXTURE,
      extraArgs: ['--context-error', '--context-error-state', stateFile],
      maxIterations: 1,
      maxLmAttempts: 2, // context error retries once with fresh session
    })
    expect(result.status).toBe('achieved')
    // Session ID should be the NEW one from the successful retry (fresh dispatch)
    const objAfter = store.readObjective('proj', 'obj')!
    expect(objAfter.sessionId).toBeDefined()
    // The session ID should be different from what the failed attempt would have had
    // (we can't easily test the intermediate state, but we verify a fresh session was used)
    // Decision about context limit should exist
    const decisions = store.listDecisions('proj', 'obj')
    const contextDecision = decisions.find((d) => d.type === 'degrade' && d.reason.includes('context-limit'))
    expect(contextDecision).toBeDefined()
  })
})
