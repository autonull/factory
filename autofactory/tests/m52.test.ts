import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective, newUsage } from '../packages/core/src/types.js'
import { runFlow } from '../packages/core/src/flow.js'
import { usageSoFar, budgetMessage } from '../packages/core/src/flow.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-m52-'))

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

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')

describe('budgetMessage', () => {
  const budget = { maxTokens: 100, maxWallclockSec: 3600, onExhaustion: 'pause' as const }

  it('is undefined within budget', () => {
    expect(budgetMessage(budget, { tokens: 10, seconds: 100 })).toBeUndefined()
  })

  it('reports token exhaustion', () => {
    expect(budgetMessage(budget, { tokens: 100, seconds: 10 })).toContain('token budget exhausted')
  })

  it('reports wallclock exhaustion', () => {
    expect(budgetMessage(budget, { tokens: 1, seconds: 3600 })).toContain('wallclock budget exhausted')
  })

  it('is undefined when no budget is set', () => {
    expect(budgetMessage(undefined, { tokens: 999999, seconds: 999999 })).toBeUndefined()
  })
})

describe('usageSoFar', () => {
  it('sums tokens and seconds across usage entries', () => {
    const store = new FileStore(path.join(root, 'usage1'))
    const pid = 'p', oid = 'o'
    store.appendUsage(pid, oid, newUsage(undefined, 'm', { tokens: 10, seconds: 5 }))
    store.appendUsage(pid, oid, newUsage(undefined, 'm', { tokens: 7, seconds: 3 }))
    expect(usageSoFar(store, pid, oid)).toEqual({ tokens: 17, seconds: 8 })
  })
})

describe('lm budget pause', () => {
  it('pauses the run when the token budget is already exhausted', async () => {
    const store = new FileStore(path.join(root, 'pause1'))
    const repo = makeValidRepo(path.join(root, 'pause1'))
    const project = newProject('proj', 'Proj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Verify', 'tc', {
      autonomy: 'L2',
      budget: { maxTokens: 5, onExhaustion: 'pause' },
    })
    store.writeObjective('proj', objective)
    // already spent well over the token budget
    store.appendUsage('proj', 'obj', newUsage(undefined, 'm1', { tokens: 100, seconds: 1 }))

    const flowDef = {
      id: 'f', name: 'F', steps: [
        { id: 'lm-1', type: 'lm' as const, name: 'lm-1', config: { prompt: 'hi', model: 'fake/m', binary: FIXTURE } },
      ],
    }
    const run = await runFlow(store, 'proj', 'obj', flowDef)

    expect(run.status).toBe('paused')
    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('blocked')
  })

  it('appends usage from part.tokens after a successful lm step', async () => {
    const store = new FileStore(path.join(root, 'usage2'))
    const repo = makeValidRepo(path.join(root, 'usage2'))
    const project = newProject('proj', 'Proj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Verify', 'tc')
    store.writeObjective('proj', objective)

    const flowDef = {
      id: 'f', name: 'F', steps: [
        { id: 'lm-1', type: 'lm' as const, name: 'lm-1', config: { prompt: 'hi', model: 'fake/m', binary: FIXTURE } },
      ],
    }
    const run = await runFlow(store, 'proj', 'obj', flowDef)
    expect(run.status).toBe('completed')

    const usage = store.listUsage('proj', 'obj')
    expect(usage.length).toBe(1)
    expect(usage[0].model).toBe('fake/m')
    expect(typeof usage[0].tokens).toBe('number')
    expect(usage[0].tokens!).toBeGreaterThan(0)
  })
})
