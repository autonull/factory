import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { continuePlanLoop } from '../packages/core/src/planloop.js'

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
const root = fs.mkdtempSync(path.join(tmpdir(), 'af-d3-'))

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

function makeTestRepo(dir: string): string {
  const repo = makeValidRepo(dir)
  const testDir = path.join(repo, 'tests')
  fs.mkdirSync(testDir, { recursive: true })
  fs.writeFileSync(
    path.join(testDir, 'example.test.ts'),
    `import { it, expect } from 'vitest'\n\nit('test one', () => {\n  expect(1).toBe(1)\n})\n\nit('test two', () => {\n  expect(2).toBe(2)\n})\n`,
    'utf8',
  )
  return repo
}

describe('D3 — self-grading guard', () => {
  it('unchecking a box fails the step and objective is not achieved', async () => {
    const store = new FileStore(path.join(root, 'guard1'))
    const repo = makeValidRepo(path.join(root, 'guard1'))
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [x] already done\n- [ ] next item\n', 'utf8')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Guard test', 'Uncheck box', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--untick-plan', planPath],
      maxIterations: 3,
    })

    expect(result.status).toBe('failed')
    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('failed')

    // A degrade/escalate decision should be recorded
    const decisions = store.listDecisions('proj', 'obj')
    const escalate = decisions.filter((d) => d.type === 'escalate')
    expect(escalate.length).toBeGreaterThan(0)
  })

  it('deleting an unchecked item fails the step', async () => {
    const store = new FileStore(path.join(root, 'guard2'))
    const repo = makeValidRepo(path.join(root, 'guard2'))
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] item to remove\n- [ ] another item\n', 'utf8')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Guard test', 'Remove item', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--remove-plan-item', planPath],
      maxIterations: 3,
    })

    expect(result.status).toBe('failed')
    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('failed')
  })

  it('deleting a test file fails the step', async () => {
    const store = new FileStore(path.join(root, 'guard3'))
    const repo = makeTestRepo(path.join(root, 'guard3'))
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] implement the thing\n', 'utf8')
    const testFile = path.join(repo, 'tests', 'example.test.ts')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Guard test', 'Delete test file', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--delete-file', testFile],
      maxIterations: 3,
    })

    expect(result.status).toBe('failed')
    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('failed')
  })

  it('shrinking test count fails the step', async () => {
    const store = new FileStore(path.join(root, 'guard4'))
    const repo = makeTestRepo(path.join(root, 'guard4'))
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] implement the thing\n', 'utf8')
    const testFile = path.join(repo, 'tests', 'example.test.ts')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Guard test', 'Shrink tests', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--remove-test-case', testFile],
      maxIterations: 3,
    })

    expect(result.status).toBe('failed')
    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('failed')
  })

  it('normal progress passes (tick all boxes)', async () => {
    const store = new FileStore(path.join(root, 'guard5'))
    const repo = makeValidRepo(path.join(root, 'guard5'))
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] item one\n- [ ] item two\n', 'utf8')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Guard test', 'Normal progress', {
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
    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('achieved')
  })
})
