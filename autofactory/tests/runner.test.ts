import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newFlowRun, newProject, newObjective } from '../packages/core/src/types.js'
import { Runner, sleep } from '../packages/core/src/runner.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-runner-'))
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

describe('Runner', () => {
  it('runs a verify-flow objective to completion (active -> achieved)', async () => {
    const store = new FileStore(path.join(root, 'runner1'))
    const repo = makeValidRepo(path.join(root, 'runner1'))
    const project = newProject('proj', 'Proj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Verify', 'Typecheck must pass')
    store.writeObjective('proj', objective)

    const runner = new Runner(store)
    const started = runner.start()
    runner.enqueue('proj', 'obj')
    await sleep(250)
    runner.stop()
    await started

    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('achieved')

    const runs = store.listFlowRuns('proj', 'obj')
    expect(runs.length).toBe(1)
    expect(runs[0].status).toBe('completed')
  })

  it('heals stale running flow runs to abandoned on start', async () => {
    const store = new FileStore(path.join(root, 'runner2'))
    const project = newProject('proj', 'Proj', path.join(root, 'runner2'))
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Obj', 'Do it')
    store.writeObjective('proj', objective)

    const run = { ...newFlowRun('obj', 'verify', 'run-stale'), status: 'running' as const, startedAt: new Date().toISOString() }
    store.writeFlowRun('proj', 'obj', run)

    const runner = new Runner(store)
    const healed = await runner.heal()
    expect(healed).toBe(1)

    const healedRun = store.readFlowRun('proj', 'obj', 'run-stale')!
    expect(healedRun.status).toBe('abandoned')
    expect(healedRun.completedAt).toBeDefined()
  })

  it('reports empty queue and not running initially', () => {
    const store = new FileStore(path.join(root, 'runner3'))
    const runner = new Runner(store)
    expect(runner.isRunning()).toBe(false)
    expect(runner.getQueue()).toEqual([])
    expect(runner.getCurrent()).toBeNull()
  })
})
