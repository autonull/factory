import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { continuePlanLoop } from '../packages/core/src/planloop.js'
import { runFlow } from '../packages/core/src/flow.js'
import { builtinFlow } from '../packages/core/src/flows.js'

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
const root = fs.mkdtempSync(path.join(tmpdir(), 'af-m61-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function makeValidRepo(dir: string): string {
  const repo = path.join(dir, 'repo')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.writeFileSync(
    path.join(repo, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }),
    'utf8',
  )
  fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const x = 1\n', 'utf8')
  return repo
}

describe('M6.1 acceptance suite', () => {
  it('full continue-plan-loop: LM ticks the plan, verify passes, report written, objective achieved', async () => {
    const store = new FileStore(path.join(root, 'loop1'))
    const repo = makeValidRepo(path.join(root, 'loop1'))
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] implement the thing\n', 'utf8')

    const project = newProject('proj', 'Proj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Complete plan', 'Tick the plan', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--tick-plan', planPath],
      maxIterations: 5,
    })

    expect(result.status).toBe('achieved')
    expect(result.iterations).toBe(1)

    // the plan is now fully ticked
    const plan = fs.readFileSync(planPath, 'utf8')
    expect(plan).toBe('- [x] implement the thing\n')

    // report written
    expect(
      fs.existsSync(path.join(store.objectiveDir('proj', 'obj'), 'report.md')),
    ).toBe(true)

    const flowRun = store.readFlowRun('proj', 'obj', result.flowRunId)!
    expect(flowRun.status).toBe('completed')

    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('achieved')
  })

  it('no-LM verify flow still works (built-in flow, no model needed)', async () => {
    const store = new FileStore(path.join(root, 'loop2'))
    const repo = makeValidRepo(path.join(root, 'loop2'))
    const project = newProject('proj', 'Proj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Verify', 'tc')
    store.writeObjective('proj', objective)

    const flowDef = builtinFlow('verify', repo)
    const run = await runFlow(store, 'proj', 'obj', flowDef)
    expect(run.status).toBe('completed')

    expect(
      fs.existsSync(path.join(store.objectiveDir('proj', 'obj'), 'report.md')),
    ).toBe(true)
  })
})
