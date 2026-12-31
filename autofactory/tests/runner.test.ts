import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newFlowDef, newFlowRun, newProject, newObjective } from '../packages/core/src/types.js'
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

  it('runs a prompt objective through the builtin prompt flow', async () => {
    const store = new FileStore(path.join(root, 'runner-prompt'))
    const repo = path.join(root, 'runner-prompt-repo')
    fs.mkdirSync(repo, { recursive: true })
    store.writeProject(newProject('proj', 'Proj', repo))
    const objective = newObjective('proj', 'prompt-obj', 'Prompt', 'Do prompt', {
      prompt: 'explain the repo',
    })
    store.writeObjective('proj', objective)
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store)
      const started = runner.start()
      runner.enqueue('proj', 'prompt-obj')
      await sleep(300)
      runner.stop()
      await started
      const updated = store.readObjective('proj', 'prompt-obj')!
      expect(updated.status).toBe('achieved')
      const runs = store.listFlowRuns('proj', 'prompt-obj')
      expect(runs).toHaveLength(1)
      expect(runs[0].flowDefId).toBe('prompt')
      expect(runs[0].status).toBe('completed')
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('pauses an awaiting gate objective and continues with the next queued objective', async () => {
    const store = new FileStore(path.join(root, 'runner-gate'))
    const repo = makeValidRepo(path.join(root, 'runner-gate'))
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'gate-obj', 'Gate', 'Wait for approval'))
    store.writeObjective('proj', newObjective('proj', 'verify-obj', 'Verify', 'Typecheck must pass'))

    const humanFlow = newFlowDef('human-flow', 'Human flow', [
      { id: 'approve', type: 'human', name: 'approve', config: { prompt: 'Approve?' } },
    ])
    const runner = new Runner(store, { flowDefs: { 'gate-obj': humanFlow } })
    const started = runner.start()
    runner.enqueue('proj', 'gate-obj')
    runner.enqueue('proj', 'verify-obj')
    await sleep(1200)
    runner.stop()
    await started

    expect(store.readObjective('proj', 'gate-obj')?.status).toBe('awaiting')
    expect(store.readObjective('proj', 'verify-obj')?.status).toBe('achieved')
    const proposals = store.listProposals('proj', 'gate-obj')
    expect(proposals).toHaveLength(1)
    expect(proposals[0].status).toBe('pending')
  })

  it('passes objective maxIterations bound to continue-plan-loop', async () => {
    const store = new FileStore(path.join(root, 'runner-bounds'))
    const repo = path.join(root, 'runner-bounds-repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] todo\n', 'utf8')
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'plan-obj', 'Plan', 'Do plan', {
      planPath: 'TODO.md',
      maxIterations: 2,
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store)
      const started = runner.start()
      runner.enqueue('proj', 'plan-obj')
      await sleep(1200)
      runner.stop()
      await started
      const updated = store.readObjective('proj', 'plan-obj')!
      expect(updated.status).toBe('failed')
      const runs = store.listFlowRuns('proj', 'plan-obj')
      const steps = store.listStepRuns('proj', 'plan-obj', runs[0].id).map((s) => s.stepId)
      expect(steps).toContain('lm-2')
      expect(steps).not.toContain('lm-3')
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('recovers draft/active objectives and skips awaiting/terminal states', () => {
    const store = new FileStore(path.join(root, 'runner-recover'))
    store.writeProject(newProject('proj', 'Proj', path.join(root, 'runner-recover')))
    store.writeObjective('proj', newObjective('proj', 'draft-obj', 'Draft', 'd', { status: 'draft' }))
    store.writeObjective('proj', newObjective('proj', 'active-obj', 'Active', 'a', { status: 'active' }))
    store.writeObjective('proj', newObjective('proj', 'awaiting-obj', 'Awaiting', 'w', { status: 'awaiting' }))
    store.writeObjective('proj', newObjective('proj', 'achieved-obj', 'Ach', 'x', { status: 'achieved' }))
    store.writeObjective('proj', newObjective('proj', 'abandoned-obj', 'Ab', 'y', { status: 'abandoned' }))
    store.writeObjective('proj', newObjective('proj', 'failed-obj', 'F', 'z', { status: 'failed' }))

    const runner = new Runner(store)
    expect(runner.recover()).toBe(2)
    expect(runner.getQueue().map((q) => q.oid).sort()).toEqual(['active-obj', 'draft-obj'])
    // idempotent with the in-memory queue
    expect(runner.recover()).toBe(0)
    expect(runner.getQueue()).toHaveLength(2)
  })

  it('resumes an active plan objective after restart and heals the stale flow run', async () => {
    const store = new FileStore(path.join(root, 'runner-restart'))
    const repo = path.join(root, 'runner-restart-repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [x] done\n', 'utf8')
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'resume-obj', 'Resume', 'Do plan', {
      planPath: 'TODO.md',
      status: 'active',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    store.writeFlowRun('proj', 'resume-obj', {
      ...newFlowRun('resume-obj', 'continue-plan-loop', 'run-stale'),
      status: 'running',
      startedAt: new Date().toISOString(),
    })
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store)
      const started = runner.start()
      await sleep(900)
      runner.stop()
      await started

      expect(store.readFlowRun('proj', 'resume-obj', 'run-stale')?.status).toBe('abandoned')
      expect(store.readObjective('proj', 'resume-obj')?.status).toBe('achieved')
      const runs = store.listFlowRuns('proj', 'resume-obj')
      expect(runs.some((r) => r.status === 'completed')).toBe(true)
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('graceful stop leaves the in-flight objective active and resumable', async () => {
    const store = new FileStore(path.join(root, 'runner-graceful'))
    const repo = path.join(root, 'runner-graceful-repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] todo\n', 'utf8')
    const hangBin = path.join(root, 'hang-opencode.sh')
    fs.writeFileSync(
      hangBin,
      `#!/bin/sh\nexec node "${path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')}" "$@" --hang-ms 5000\n`,
      'utf8',
    )
    fs.chmodSync(hangBin, 0o755)
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'slow-obj', 'Slow', 'Do plan', {
      planPath: 'TODO.md',
      status: 'active',
      maxIterations: 1,
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = hangBin
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store)
      const started = runner.start()
      await sleep(300)
      runner.stop()
      await started
      expect(store.readObjective('proj', 'slow-obj')?.status).toBe('active')
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('explicit cancel still abandons the objective', async () => {
    const store = new FileStore(path.join(root, 'runner-cancel'))
    const repo = path.join(root, 'runner-cancel-repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] todo\n', 'utf8')
    const hangBin = path.join(root, 'hang-opencode-cancel.sh')
    fs.writeFileSync(
      hangBin,
      `#!/bin/sh\nexec node "${path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')}" "$@" --hang-ms 5000\n`,
      'utf8',
    )
    fs.chmodSync(hangBin, 0o755)
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'cancel-obj', 'Cancel', 'Do plan', {
      planPath: 'TODO.md',
      status: 'active',
      maxIterations: 1,
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = hangBin
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store)
      const started = runner.start()
      await sleep(300)
      runner.cancel('proj', 'cancel-obj')
      await sleep(200)
      runner.stop()
      await started
      expect(store.readObjective('proj', 'cancel-obj')?.status).toBe('abandoned')
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('auto-retries a failed plan objective across attempts until achieved', async () => {
    const store = new FileStore(path.join(root, 'runner-autoretry'))
    const repo = path.join(root, 'runner-autoretry-repo')
    fs.mkdirSync(repo, { recursive: true })
    const planAbs = path.join(repo, 'TODO.md')
    fs.writeFileSync(planAbs, '- [ ] todo\n', 'utf8')
    const stateFile = path.join(root, 'runner-autoretry-state.json')
    const retryBin = path.join(root, 'retry-opencode.sh')
    fs.writeFileSync(
      retryBin,
      `#!/bin/sh\nexec node "${path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')}" "$@" --tick-plan "${planAbs}" --fail-count 1 --fail-state "${stateFile}"\n`,
      'utf8',
    )
    fs.chmodSync(retryBin, 0o755)
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'retry-obj', 'Retry', 'Do plan', {
      planPath: 'TODO.md',
      status: 'active',
      maxAttempts: 2,
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = retryBin
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store, { retryDelayMs: 10 })
      const started = runner.start()
      await sleep(1500)
      runner.stop()
      await started
      expect(store.readObjective('proj', 'retry-obj')?.status).toBe('achieved')
      const runs = store.listFlowRuns('proj', 'retry-obj')
        .filter((r) => r.flowDefId === 'continue-plan-loop')
      expect(runs.length).toBe(2)
      const decisions = store.listDecisions('proj', 'retry-obj')
      expect(decisions.some((d) => d.type === 'retry' && d.reason.includes('auto-retry queued'))).toBe(true)
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('stops auto-retrying when attempts are exhausted and records the failure', async () => {
    const store = new FileStore(path.join(root, 'runner-exhausted'))
    const repo = path.join(root, 'runner-exhausted-repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] todo\n', 'utf8')
    const failBin = path.join(root, 'fail-opencode.sh')
    fs.writeFileSync(
      failBin,
      `#!/bin/sh\nexec node "${path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')}" "$@" --fail\n`,
      'utf8',
    )
    fs.chmodSync(failBin, 0o755)
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'exhaust-obj', 'Exhaust', 'Do plan', {
      planPath: 'TODO.md',
      status: 'active',
      maxAttempts: 2,
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = failBin
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store, { retryDelayMs: 10 })
      const started = runner.start()
      await sleep(1500)
      runner.stop()
      await started
      expect(store.readObjective('proj', 'exhaust-obj')?.status).toBe('failed')
      const runs = store.listFlowRuns('proj', 'exhaust-obj')
        .filter((r) => r.flowDefId === 'continue-plan-loop')
      expect(runs.length).toBe(2)
      const decisions = store.listDecisions('proj', 'exhaust-obj')
      expect(decisions.some((d) => d.reason.includes('attempts exhausted'))).toBe(true)
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('user cancel stops a pending auto-retry', async () => {
    const store = new FileStore(path.join(root, 'runner-cancel-retry'))
    const repo = path.join(root, 'runner-cancel-retry-repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] todo\n', 'utf8')
    const failBin = path.join(root, 'fail-opencode-cancel.sh')
    fs.writeFileSync(
      failBin,
      `#!/bin/sh\nexec node "${path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')}" "$@" --fail\n`,
      'utf8',
    )
    fs.chmodSync(failBin, 0o755)
    store.writeProject(newProject('proj', 'Proj', repo))
    store.writeObjective('proj', newObjective('proj', 'cancel-retry', 'CancelRetry', 'Do plan', {
      planPath: 'TODO.md',
      status: 'active',
      maxAttempts: 5,
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    }))
    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    process.env.AUTOFACTORY_OPENCODE_BIN = failBin
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    try {
      const runner = new Runner(store, { retryDelayMs: 600 })
      const started = runner.start()
      await sleep(200)
      runner.cancel('proj', 'cancel-retry')
      await sleep(800)
      runner.stop()
      await started
      expect(store.readObjective('proj', 'cancel-retry')?.status).toBe('abandoned')
      const runs = store.listFlowRuns('proj', 'cancel-retry')
        .filter((r) => r.flowDefId === 'continue-plan-loop')
      expect(runs.length).toBe(1)
    } finally {
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
    }
  })

  it('reports empty queue and not running initially', () => {
    const store = new FileStore(path.join(root, 'runner3'))
    const runner = new Runner(store)
    expect(runner.isRunning()).toBe(false)
    expect(runner.getQueue()).toEqual([])
    expect(runner.getCurrent()).toBeNull()
  })
})
