import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { continuePlanLoop } from '../packages/core/src/planloop.js'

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
})
