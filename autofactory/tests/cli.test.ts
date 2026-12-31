import { describe, it, expect, afterAll } from 'vitest'
import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-cli-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const TSX = path.join(process.cwd(), 'node_modules', '.bin', 'tsx')
const MAIN = path.join(process.cwd(), 'apps', 'backend', 'src', 'main.ts')
const FAKE = path.join(process.cwd(), 'tests', 'fixtures', 'fake-opencode.mjs')

function runCli(args: string[], env: Record<string, string>): cp.SpawnSyncReturns<string> {
  return cp.spawnSync(TSX, [MAIN, ...args], {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    encoding: 'utf8',
  })
}

describe('CLI objective prompt', () => {
  it('rejects --plan combined with --prompt', () => {
    const dataDir = path.join(root, 'reject-data')
    const repo = path.join(root, 'reject-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    const res = runCli(
      ['objective', 'reject-repo', 'o1', 'Both', '--plan', 'TODO.md', '--prompt', 'hi'],
      env,
    )
    expect(res.status).toBe(2)
    expect(res.stderr).toContain('either --plan or --prompt')
  })

  it('renders --preset into the objective prompt and consumes --plan', () => {
    const dataDir = path.join(root, 'preset-data')
    const repo = path.join(root, 'preset-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    const res = runCli(
      ['objective', 'preset-repo', 'p1', 'Preset', '--plan', 'TODO8.md', '--preset', 'continue-plan'],
      env,
    )
    expect(res.status).toBe(0)
    const store = new FileStore(dataDir)
    const objective = store.readObjective('preset-repo', 'p1')
    expect(objective?.planPath).toBeUndefined()
    expect(objective?.prompt).toContain('TODO8.md')
    expect(objective?.prompt).not.toContain('{{plan}}')

    const missingPlan = runCli(
      ['objective', 'preset-repo', 'p2', 'Preset', '--preset', 'continue-plan'],
      env,
    )
    expect(missingPlan.status).toBe(2)
    expect(missingPlan.stderr).toContain('requires --plan')
  })

  it('persists --autonomy-preset and --routing-mode on the objective', () => {
    const dataDir = path.join(root, 'autonomy-data')
    const repo = path.join(root, 'autonomy-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    const res = runCli(
      ['objective', 'autonomy-repo', 'a1', 'Auto', '--plan', 'TODO.md',
        '--autonomy', 'L4', '--autonomy-preset', 'overnight', '--routing-mode', 'frugal', '--quality-floor', '70',
        '--max-iterations', '5', '--max-attempts', '2'],
      env,
    )
    expect(res.status).toBe(0)
    const objective = new FileStore(dataDir).readObjective('autonomy-repo', 'a1')
    expect(objective?.autonomy).toBe('L4')
    expect(objective?.autonomyPreset).toBe('overnight')
    expect(objective?.routingMode).toBe('frugal')
    expect(objective?.qualityFloor).toBe(70)
    expect(objective?.maxIterations).toBe(5)
    expect(objective?.maxAttempts).toBe(2)

    const badBounds = runCli(
      ['objective', 'autonomy-repo', 'a4', 'Bad', '--max-iterations', '0'],
      env,
    )
    expect(badBounds.status).toBe(2)
    expect(badBounds.stderr).toContain('invalid max-iterations')

    const bad = runCli(
      ['objective', 'autonomy-repo', 'a2', 'Bad', '--autonomy-preset', 'nope'],
      env,
    )
    expect(bad.status).toBe(2)
    expect(bad.stderr).toContain('unknown autonomy preset')

    const badLevel = runCli(
      ['objective', 'autonomy-repo', 'a3', 'Bad', '--autonomy', 'L9'],
      env,
    )
    expect(badLevel.status).toBe(2)
    expect(badLevel.stderr).toContain('unknown autonomy level')
  })

  it('runs preflight against a repo with a stub binary', () => {
    const dataDir = path.join(root, 'preflight-data')
    const repo = path.join(root, 'preflight-repo')
    fs.mkdirSync(repo, { recursive: true })
    cp.spawnSync('git', ['init'], { cwd: repo, encoding: 'utf8' })
    const stub = path.join(root, 'preflight-bin')
    fs.writeFileSync(stub, '#!/bin/sh\nexit 0\n', 'utf8')
    fs.chmodSync(stub, 0o755)
    const res = runCli(['preflight', repo], {
      AUTOFACTORY_DATA_DIR: dataDir,
      AUTOFACTORY_OPENCODE_BIN: stub,
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('ok\tgit')
    expect(res.stdout).toContain('ok\topencode')
  })

  it('creates and runs a prompt objective with the fake opencode binary', () => {
    const dataDir = path.join(root, 'run-data')
    const repo = path.join(root, 'run-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = {
      AUTOFACTORY_DATA_DIR: dataDir,
      AUTOFACTORY_MODEL: 'fake/m',
      AUTOFACTORY_OPENCODE_BIN: FAKE,
    }
    expect(runCli(['init', repo], env).status).toBe(0)
    const created = runCli(
      ['objective', 'run-repo', 'prompt-obj', 'Prompt', '--prompt', 'hello', '--probe', 'verify'],
      env,
    )
    expect(created.status).toBe(0)
    expect(created.stdout).toContain('prompt=yes')

    const ran = runCli(['run', 'run-repo', 'prompt-obj'], env)
    expect(ran.status).toBe(0)
    expect(ran.stdout).toContain('prompt flow')
    expect(ran.stdout).toContain('status=achieved')

    const store = new FileStore(dataDir)
    const objective = store.readObjective('run-repo', 'prompt-obj')
    expect(objective?.prompt).toBe('hello')
    expect(objective?.status).toBe('achieved')
  }, 30000)
})
