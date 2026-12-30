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
const root = fs.mkdtempSync(path.join(tmpdir(), 'af-timeout-'))

describe('lm timeout handling', () => {
  it('classifies a hanging child as a timeout error', async () => {
    const result = await runOpencode({
      binary: FIXTURE,
      model: 'fake/m',
      prompt: 'test',
      cwd: process.cwd(),
      timeoutMs: 50,
      extraArgs: ['--hang-ms', '1000'],
    })
    expect(result.error).not.toBeNull()
    expect((result.error as OpencodeError).type).toBe('timeout')
    expect((result.error as OpencodeError).message).toContain('timed out')
  })

  it('planloop retries a timeout once, does not cool the model, records a decision', async () => {
    const dataRoot = path.join(root, 'data')
    const store = new FileStore(dataRoot)
    const repo = path.join(root, 'repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.mkdirSync(dataRoot, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] implement the thing\n', 'utf8')
    fs.writeFileSync(
      path.join(dataRoot, 'models.json'),
      JSON.stringify([
        { id: 'fake/m', provider: 'fake', quality: 90, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const project = newProject('proj', 'obj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Timeout test', 'Timeout retry', {
      planPath: 'TODO.md',
      autonomy: 'L3',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)
    const prev = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    try {
      const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
        planPath: 'TODO.md',
        probe: 'plan.progress',
        binary: FIXTURE,
        extraArgs: ['--hang-ms', '1000'],
        timeoutMs: 40,
        maxIterations: 3,
      })
      expect(result.status).toBe('failed')
    } finally {
      if (prev !== undefined) process.env.AUTOFACTORY_MODEL = prev
    }
    const models = loadModels(dataRoot)
    expect(models.find((m) => m.id === 'fake/m')?.cooldownUntil).toBeUndefined()
    const decisions = store.listDecisions('proj', 'obj')
    expect(decisions.some((d) => d.reason.includes('timeout'))).toBe(true)
  })
})
