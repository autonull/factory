import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { newFlowDef } from '../packages/core/src/types.js'
import { runFlow } from '../packages/core/src/flow.js'
import { type StepRun } from '../packages/core/src/types.js'

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')

type LmOut = {
  sessionID?: string
  tokens?: number
  output?: string
  logPath?: string
  error?: unknown
}
function lmOut(sr: StepRun): LmOut {
  return (sr.output ?? {}) as LmOut
}
const root = fs.mkdtempSync(path.join(tmpdir(), 'af-lm-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const store = new FileStore(root)
const repo = path.join(root, 'repo')
fs.mkdirSync(repo, { recursive: true })

const project = newProject('proj', 'Proj', repo)
store.writeProject(project)

const objective = newObjective('proj', 'obj', 'Obj', 'Do it')
store.writeObjective('proj', objective)

function lmStep(id: string, config: Record<string, unknown> = {}) {
  return { id, type: 'lm' as const, name: id, config: { prompt: 'say hi', ...config } }
}

const flowDef = (steps: unknown[]) =>
  newFlowDef('f', 'Flow', steps as never)

async function runLm(steps: unknown[]) {
  return runFlow(store, 'proj', 'obj', flowDef(steps))
}

describe('lm step handler', () => {
  it('runs the fake opencode binary and records output/session/tokens', async () => {
    const run = await runLm([lmStep('lm-1', { binary: FIXTURE, model: 'fake/m' })])
    expect(run.status).toBe('completed')

    const sr = store.readStepRun('proj', 'obj', run.id, 'lm-1')!
    expect(sr.status).toBe('completed')
    const o = lmOut(sr)
    expect(o.sessionID).toMatch(/^ses-fake-/)
    expect(typeof o.tokens).toBe('number')
    expect(o.tokens).toBeGreaterThan(0)
    expect(o.output).toContain('fake-opencode reply to: say hi')
    expect(o.logPath).toMatch(/output\/lm-1\.log$/)
    expect(fs.existsSync(o.logPath as string)).toBe(true)

    // session id persisted on the objective
    const obj = store.readObjective('proj', 'obj')!
    expect(obj.sessionId).toBe(o.sessionID)
  })

  it('continues the same session when sessionId is reused', async () => {
    const first = await runLm([lmStep('lm-a', { binary: FIXTURE, model: 'fake/m', sessionId: 'ses-shared-1' })])
    const sr1 = store.readStepRun('proj', 'obj', first.id, 'lm-a')!
    const second = await runLm([lmStep('lm-b', { binary: FIXTURE, model: 'fake/m', sessionId: 'ses-shared-1' })])
    const sr2 = store.readStepRun('proj', 'obj', second.id, 'lm-b')!
    expect(lmOut(sr2).sessionID).toBe('ses-shared-1')
    expect(lmOut(sr2).sessionID).toBe(lmOut(sr1).sessionID)
  })

  it('fork produces a different session id', async () => {
    const first = await runLm([lmStep('lm-x', { binary: FIXTURE, model: 'fake/m', sessionId: 'ses-base-1' })])
    const second = await runLm([lmStep('lm-y', { binary: FIXTURE, model: 'fake/m', sessionId: 'ses-base-1', fork: true })])
    const s1 = lmOut(store.readStepRun('proj', 'obj', first.id, 'lm-x')!).sessionID
    const s2 = lmOut(store.readStepRun('proj', 'obj', second.id, 'lm-y')!).sessionID
    expect(s2).not.toBe(s1)
  })

  it('fails the flow when no model is available', async () => {
    const saved = process.env.AUTOFACTORY_MODEL
    delete process.env.AUTOFACTORY_MODEL
    try {
      const run = await runLm([lmStep('lm-nomodel', { binary: FIXTURE })])
      expect(run.status).toBe('failed')
      const sr = store.readStepRun('proj', 'obj', run.id, 'lm-nomodel')!
      expect(sr.error).toContain('no model available')
    } finally {
      if (saved === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = saved
    }
  })

  it('falls back to the next enabled model when the requested model is disabled, recording a decision', async () => {
    const dir = path.join(root, 'flow-fallback')
    const cRepo = path.join(dir, 'repo')
    fs.mkdirSync(cRepo, { recursive: true })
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
    cStore.writeObjective('proj', newObjective('proj', 'obj', 'Obj', 'Do it'))
    const run = await runFlow(cStore, 'proj', 'obj', flowDef([
      lmStep('lm-1', { binary: FIXTURE, model: 'm1' }),
    ]))
    expect(run.status).toBe('completed')
    const sr = cStore.readStepRun('proj', 'obj', run.id, 'lm-1')!
    expect(sr.status).toBe('completed')
    const decisions = cStore.listDecisions('proj', 'obj')
    expect(decisions.some((d) => d.type === 'degrade' && d.reason.includes('m1') && d.reason.includes('m2'))).toBe(true)
  })

  it('records a provider error when the fake binary fails', async () => {
    const run = await runLm([lmStep('lm-fail', { binary: FIXTURE, model: 'fake/m', extraArgs: ['--fail'] })])
    expect(run.status).toBe('failed')
    const sr = store.readStepRun('proj', 'obj', run.id, 'lm-fail')!
    expect(sr.error).toContain('failed')
    expect(lmOut(sr).error).toBeDefined()
  })
})
