import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { runOpencode, type OpencodeError } from '../packages/core/src/opencode.js'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { continuePlanLoop } from '../packages/core/src/planloop.js'
import { loadModels } from '../packages/core/src/models.js'

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
const root = fs.mkdtempSync(path.join(tmpdir(), 'af-d2-'))

describe('D2 — context-limit recovery', () => {
  it('opencode.ts classifies context-limit errors as `context` type', async () => {
    const stateFile = path.join(root, 'ctx-state.json')
    fs.writeFileSync(stateFile, JSON.stringify({ count: 0 }), 'utf8')

    const result = await runOpencode({
      binary: FIXTURE,
      model: 'fake/m',
      prompt: 'test',
      cwd: process.cwd(),
      extraArgs: ['--context-error', '1', '--context-error-state', stateFile],
    })

    expect(result.error).not.toBeNull()
    expect((result.error as OpencodeError).type).toBe('context')
    expect((result.error as OpencodeError).message).toContain('context')
  })

  it('fake binary emits context error once then succeeds → loop completes fresh', async () => {
    const store = new FileStore(path.join(root, 'ctx1'))
    const repo = path.join(root, 'ctx1-repo')
    fs.mkdirSync(repo, { recursive: true })
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] implement the thing\n', 'utf8')

    const stateFile = path.join(root, 'ctx-state.json')
    fs.writeFileSync(stateFile, JSON.stringify({ count: 0 }), 'utf8')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Ctx test', 'Context recovery', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--context-error', '1', '--context-error-state', stateFile, '--tick-plan', planPath],
      maxIterations: 5,
    })

    expect(result.status).toBe('achieved')

    // Plan was ticked by the successful retry
    const plan = fs.readFileSync(planPath, 'utf8')
    expect(plan).toContain('[x]')

    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('achieved')
  })

  it('model remains enabled (not cooled) after context-limit recovery', async () => {
    const store = new FileStore(path.join(root, 'ctx2'))
    const repo = path.join(root, 'ctx2-repo')
    fs.mkdirSync(repo, { recursive: true })
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] implement the thing\n', 'utf8')

    const stateFile = path.join(root, 'ctx-state2.json')
    fs.writeFileSync(stateFile, JSON.stringify({ count: 0 }), 'utf8')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Ctx cool test', 'No cool on context', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    // Pre-seed models.json with a model
    fs.writeFileSync(
      path.join(root, 'models.json'),
      JSON.stringify([
        { id: 'fake/m', provider: 'fake', quality: 90, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--context-error', '1', '--context-error-state', stateFile, '--tick-plan', planPath],
      maxIterations: 5,
    })

    expect(result.status).toBe('achieved')

    // Model should NOT be cooled (cooldownUntil should be undefined)
    const models = loadModels(root)
    const m = models.find((mm) => mm.id === 'fake/m')
    expect(m?.cooldownUntil).toBeUndefined()

    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('achieved')
  })

  it('records a Decision (degrade) on context-limit error', async () => {
    const store = new FileStore(path.join(root, 'ctx3'))
    const repo = path.join(root, 'ctx3-repo')
    fs.mkdirSync(repo, { recursive: true })
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] implement the thing\n', 'utf8')

    const stateFile = path.join(root, 'ctx-state3.json')
    fs.writeFileSync(stateFile, JSON.stringify({ count: 0 }), 'utf8')

    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Ctx decision test', 'Record decision', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)

    await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--context-error', '1', '--context-error-state', stateFile, '--tick-plan', planPath],
      maxIterations: 5,
    })

    const decisions = store.listDecisions('proj', 'obj')
    const ctxDecisions = decisions.filter((d) => d.reason.includes('context-limit'))
    expect(ctxDecisions.length).toBeGreaterThan(0)
    expect(ctxDecisions[0].type).toBe('degrade')
  })
})
