import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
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
})
