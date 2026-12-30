import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { continuePlanLoop } from '../packages/core/src/planloop.js'

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-planloop-probe-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

// A repo with a package.json `verify` script, a verify.mjs that exits 0 when
// a `verify-pass` marker exists and 1 otherwise, and a one-item TODO.md.
function makeRepo(name: string, passing: boolean): string {
  const repo = path.join(root, name)
  fs.mkdirSync(repo, { recursive: true })
  fs.writeFileSync(
    path.join(repo, 'package.json'),
    JSON.stringify({ scripts: { verify: 'node verify.mjs' } }),
    'utf8',
  )
  fs.writeFileSync(
    path.join(repo, 'verify.mjs'),
    "import * as fs from 'node:fs'\nprocess.exit(fs.existsSync('./verify-pass') ? 0 : 1)\n",
    'utf8',
  )
  fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] implement the thing\n', 'utf8')
  if (passing) fs.writeFileSync(path.join(repo, 'verify-pass'), '', 'utf8')
  return repo
}

function setup(store: FileStore, repo: string) {
  const project = newProject('proj', 'Proj', repo)
  store.writeProject(project)
  const planPath = path.join(repo, 'TODO.md')
  const objective = newObjective('proj', 'obj', 'Verify probe', 'Run verify', {
    planPath: 'TODO.md',
    acceptance: [{ probe: 'verify', op: 'pass' as const, target: true }],
  })
  store.writeObjective('proj', objective)
  return { planPath, objective }
}

describe('continuePlanLoop with a named verify probe', () => {
  it('achieves the objective when verify passes, with passed:true in the observation output and a report', async () => {
    const repo = makeRepo('passing-repo', true)
    const store = new FileStore(path.join(root, 'store-passing'))
    const { planPath, objective } = setup(store, repo)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'verify',
      binary: FIXTURE,
      extraArgs: ['--tick-plan', planPath],
      maxIterations: 5,
    })

    expect(result.status).toBe('achieved')

    // the probe observation output carries `passed: true`
    const obs = store.listObservations('proj', 'obj')
    const verifyObs = obs.find((o) => o.probe === 'verify')!
    expect(verifyObs.output?.passed).toBe(true)
    expect(verifyObs.output?.exitCode).toBe(0)

    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('achieved')
    expect(updated.sessionId).toBeDefined()

    expect(fs.existsSync(path.join(store.objectiveDir('proj', 'obj'), 'report.md'))).toBe(true)
  })

  it('fails the objective when verify fails', async () => {
    const repo = makeRepo('failing-repo', false)
    const store = new FileStore(path.join(root, 'store-failing'))
    const { planPath, objective } = setup(store, repo)

    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'verify',
      binary: FIXTURE,
      extraArgs: ['--tick-plan', planPath],
      maxIterations: 5,
    })

    expect(result.status).toBe('failed')

    const obs = store.listObservations('proj', 'obj')
    const verifyObs = obs.find((o) => o.probe === 'verify')!
    expect(verifyObs.output?.passed).toBe(false)
    expect(verifyObs.output?.exitCode).toBe(1)

    const updated = store.readObjective('proj', 'obj')!
    expect(updated.status).toBe('failed')

    expect(fs.existsSync(path.join(store.objectiveDir('proj', 'obj'), 'report.md'))).toBe(true)
  })
})
