import { describe, it, expect, afterAll, beforeEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
import { FileStore } from '../packages/core/src/store.js'
import {
  newFlowDef,
  newProject,
  newObjective,
  newFlowRun,
  newStepRun,
} from '../packages/core/src/types.js'
import { runFlow } from '../packages/core/src/flow.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-flow-'))
const store = new FileStore(root)

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

const pid = 'toy-proj'
const repo = path.join(root, 'toy-repo')

beforeEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.writeFileSync(
    path.join(repo, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'Node16', moduleResolution: 'Node16', strict: true },
      include: ['src'],
    }),
    'utf8',
  )
  const project = newProject(pid, 'Toy', repo)
  store.writeProject(project)
})

const tsc = path.join(path.dirname(require.resolve('typescript/package.json')), 'lib', 'tsc.js')

function verifyFlowDef(repoDir: string) {
  return newFlowDef('verify-flow', 'Verify toy repo', [
    {
      id: 'typecheck',
      type: 'probe',
      name: 'typecheck',
      config: { command: ['node', tsc, '--noEmit'], cwd: repoDir, expectExitCode: 0 },
    },
    { id: 'gate', type: 'gate', name: 'gate', config: { stepIds: ['typecheck'], mode: 'all-completed' } },
    {
      id: 'emit',
      type: 'emit',
      name: 'emit report',
      config: { path: 'report.md', content: '# Verification Report\n\ntypecheck: pass' },
    },
  ])
}

describe('flow engine (no LM)', () => {
  it('runs a 3-step no-LM flow to completion', async () => {
    fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const answer: number = 42\n', 'utf8')

    const objective = newObjective(pid, 'verify-repo', 'Verify repo', 'Typecheck must pass')
    store.writeObjective(pid, objective)

    const flowDef = verifyFlowDef(repo)
    const run = await runFlow(store, pid, 'verify-repo', flowDef)

    expect(run.status).toBe('completed')
    expect(run.completedAt).toBeDefined()

    const steps = store.listStepRuns(pid, 'verify-repo', run.id)
    expect(
      steps.map((s) => `${s.stepId}:${s.status}`).sort(),
    ).toEqual(['emit:completed', 'gate:completed', 'typecheck:completed'])
    const typecheckStep = steps.find((s) => s.stepId === 'typecheck')!
    expect((typecheckStep.output as Record<string, unknown>).exitCode).toBe(0)

    const report = fs.readFileSync(path.join(store.objectiveDir(pid, 'verify-repo'), 'report.md'), 'utf8')
    expect(report).toContain('typecheck: pass')

    const events = fs.readFileSync(store.eventsPath(), 'utf8').split('\n').filter(Boolean)
    expect(events.some((e) => JSON.parse(e).kind === 'flow-run.completed')).toBe(true)
  })

  it('fails when the probe fails and records the error', async () => {
    const badRepo = path.join(root, 'bad-repo')
    fs.mkdirSync(path.join(badRepo, 'src'), { recursive: true })
    fs.writeFileSync(
      path.join(badRepo, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }),
      'utf8',
    )
    fs.writeFileSync(path.join(badRepo, 'src', 'bad.ts'), 'const x: number = "not a number"\n', 'utf8')

    const objective = newObjective(pid, 'verify-bad', 'Verify bad repo', 'Typecheck must pass')
    store.writeObjective(pid, objective)

    const flowDef = verifyFlowDef(badRepo)
    const run = await runFlow(store, pid, 'verify-bad', flowDef, 'run-bad')

    expect(run.status).toBe('failed')
    const step = store.readStepRun(pid, 'verify-bad', 'run-bad', 'typecheck')
    expect(step?.status).toBe('failed')
    expect(step?.error).toBeDefined()
    expect((step?.output as Record<string, unknown>)?.exitCode).not.toBe(0)
  })

  it('resumes an in-progress run without re-running completed steps', async () => {
    const oid = 'verify-resume'
    const objective = newObjective(pid, oid, 'Resume me', 'Resume a paused flow')
    store.writeObjective(pid, objective)

    const run = newFlowRun(oid, 'verify-flow', 'run-resume')
    run.status = 'running'
    run.startedAt = new Date().toISOString()
    store.writeFlowRun(pid, oid, run)

    const typecheck = newStepRun('run-resume', 'typecheck', 'probe')
    typecheck.status = 'completed'
    typecheck.startedAt = run.startedAt!
    typecheck.completedAt = run.startedAt
    typecheck.output = { exitCode: 0 }
    store.writeStepRun(pid, oid, 'run-resume', typecheck)

    fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const answer: number = 42\n', 'utf8')

    const flowDef = verifyFlowDef(repo)
    const final = await runFlow(store, pid, oid, flowDef, 'run-resume')

    expect(final.status).toBe('completed')
    const typecheckRuns = store.listStepRuns(pid, oid, 'run-resume').filter((s) => s.stepId === 'typecheck')
    expect(typecheckRuns).toHaveLength(1) // not re-run
    expect(store.readStepRun(pid, oid, 'run-resume', 'gate')?.status).toBe('completed')
    expect(store.readStepRun(pid, oid, 'run-resume', 'emit')?.status).toBe('completed')
    expect(fs.existsSync(path.join(store.objectiveDir(pid, oid), 'report.md'))).toBe(true)
  })

  it('clamps the effective policy to the project maxAutonomy ceiling', async () => {
    const oid = 'ceiling'
    const project = store.readProject(pid)!
    store.writeProject({ ...project, maxAutonomy: 'L1' })
    const objective = newObjective(pid, oid, 'Ceiling', 'clamp', { autonomy: 'L4' })
    store.writeObjective(pid, objective)
    const flowDef = newFlowDef('emit-flow', 'Emit', [
      { id: 'emit', type: 'emit', name: 'emit', config: { path: 'ok.md', content: 'ok' } },
    ])
    const run = await runFlow(store, pid, oid, flowDef)
    expect(run.status).toBe('completed')
    expect(run.policy?.grants['repo.write']?.enabled).not.toBe(true)
  })

  it('pauses at a human gate and resumes after approval', async () => {
    const oid = 'human-gate'
    const objective = newObjective(pid, oid, 'Human gate', 'Wait for approval')
    store.writeObjective(pid, objective)
    const flowDef = newFlowDef('human-flow', 'Human flow', [
      { id: 'approve', type: 'human', name: 'approve', config: { prompt: 'Approve?' } },
      { id: 'emit', type: 'emit', name: 'emit', config: { path: 'gate.md', content: 'approved' } },
    ])

    const paused = await runFlow(store, pid, oid, flowDef)
    expect(paused.status).toBe('paused')
    expect(store.readObjective(pid, oid)?.status).toBe('awaiting')
    const proposals = store.listProposals(pid, oid)
    expect(proposals).toHaveLength(1)
    expect(proposals[0].status).toBe('pending')
    expect(proposals[0].kind).toBe('flow')
    expect(proposals[0].before?.gate).toBe(true)
    expect(proposals[0].before?.stepId).toBe('approve')

    const decidedAt = new Date().toISOString()
    store.updateProposal(pid, oid, proposals[0].id, {
      status: 'accepted',
      decidedBy: 'user',
      decidedAt,
      reason: 'ok',
    })
    store.writeObjective(pid, { ...store.readObjective(pid, oid)!, status: 'active' })
    const final = await runFlow(store, pid, oid, flowDef, paused.id)
    expect(final.status).toBe('completed')
    expect(store.readStepRun(pid, oid, paused.id, 'approve')?.status).toBe('completed')
    expect(store.readStepRun(pid, oid, paused.id, 'approve')?.output?.approved).toBe(true)
    expect(store.readStepRun(pid, oid, paused.id, 'emit')?.status).toBe('completed')
    expect(fs.existsSync(path.join(store.objectiveDir(pid, oid), 'gate.md'))).toBe(true)
  })
})
