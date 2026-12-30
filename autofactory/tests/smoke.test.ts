import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { runFlow } from '../packages/core/src/flow.js'
import { builtinFlow } from '../packages/core/src/flows.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-smoke-'))
const store = new FileStore(root)

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('default-path smoke (zero config, zero models)', () => {
  it('fresh project -> objective -> built-in verify flow -> report', async () => {
    const repo = path.join(root, 'my-repo')
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
    fs.writeFileSync(
      path.join(repo, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }),
      'utf8',
    )
    fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const x = 1\n', 'utf8')

    // 1. init
    const project = newProject('my-repo', 'My Repo', repo)
    store.writeProject(project)

    // 2. create objective
    const objective = newObjective('my-repo', 'verify-repo', 'Verify repo', 'Typecheck must pass')
    store.writeObjective('my-repo', objective)

    // 3. run built-in verify flow
    store.writeObjective('my-repo', { ...objective, status: 'active' })
    const flowDef = builtinFlow('verify', repo)
    const run = await runFlow(store, 'my-repo', 'verify-repo', flowDef)

    expect(run.status).toBe('completed')
    expect(run.completedAt).toBeDefined()

    const report = fs.readFileSync(
      path.join(store.objectiveDir('my-repo', 'verify-repo'), 'report.md'),
      'utf8',
    )
    expect(report).toContain('typecheck: pass')

    const objectiveAfter = store.readObjective('my-repo', 'verify-repo')!
    expect(objectiveAfter.status).toBe('active')

    const steps = store.listStepRuns('my-repo', 'verify-repo', run.id)
    expect(
      steps.map((s) => `${s.stepId}:${s.status}`).sort(),
    ).toEqual(['gate:completed', 'report:completed', 'typecheck:completed'])
  })

  it('runs a built-in flow on a repo with no typecheck (fallback probe)', async () => {
    const repo = path.join(root, 'no-tsc')
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
    fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const x = 1\n', 'utf8')
    fs.writeFileSync(
      path.join(repo, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }),
      'utf8',
    )

    const project = newProject('no-tsc-proj', 'No TSC', repo)
    store.writeProject(project)
    const objective = newObjective('no-tsc-proj', 'verify-no-tsc', 'Verify', 'Run verify')
    store.writeObjective('no-tsc-proj', objective)

    const flowDef = builtinFlow('verify', repo)
    const run = await runFlow(store, 'no-tsc-proj', 'verify-no-tsc', flowDef)

    expect(run.status).toBe('completed')
    expect(fs.existsSync(path.join(store.objectiveDir('no-tsc-proj', 'verify-no-tsc'), 'report.md'))).toBe(true)
  })
})
