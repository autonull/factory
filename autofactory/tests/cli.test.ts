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

describe('CLI models', () => {
  it('lists model profiles from data/models.json', () => {
    const dataDir = path.join(root, 'models-list-data')
    const repo = path.join(root, 'models-list-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, schemaVersion: 2 },
        { id: 'p/m2', provider: 'p', quality: 50, enabled: false, priority: 1, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models'], env)
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('id\tprovider\tenabled\tquality\tpriority')
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t0')
    expect(res.stdout).toContain('p/m2\tp\tfalse\t50\t1')
  })

  it('--sync imports missing models from opencode models and preserves existing', () => {
    const dataDir = path.join(root, 'models-sync-data')
    const repo = path.join(root, 'models-sync-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const binDir = path.join(root, 'models-sync-bin')
    fs.mkdirSync(binDir, { recursive: true })
    const stub = path.join(binDir, 'opencode')
    fs.writeFileSync(stub, '#!/bin/sh\nprintf "p/m1\\np/m2\\nq/m3\\n"\n', 'utf8')
    fs.chmodSync(stub, 0o755)
    const res = runCli(['models', '--sync'], { ...env, AUTOFACTORY_OPENCODE_BIN: stub })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t0')
    expect(res.stdout).toContain('p/m2\tp\ttrue\t80\t1')
    expect(res.stdout).toContain('q/m3\tq\ttrue\t80\t2')
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'models.json'), 'utf8'),
    ) as Array<{ id: string }>
    expect(onDisk.map((m) => m.id)).toEqual(['p/m1', 'p/m2', 'q/m3'])
  })

  it('--enable <id> enables a disabled model and persists', () => {
    const dataDir = path.join(root, 'models-enable-data')
    const repo = path.join(root, 'models-enable-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: false, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models', '--enable', 'p/m1'], env)
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t0')
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'models.json'), 'utf8'),
    ) as Array<{ enabled: boolean }>
    expect(onDisk[0].enabled).toBe(true)
  })

  it('--enable <id> errors for a missing model id', () => {
    const dataDir = path.join(root, 'models-enable-missing-data')
    const repo = path.join(root, 'models-enable-missing-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    const res = runCli(['models', '--enable', 'nope/m'], env)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('models: model not found: nope/m')
  })

  it('--order <id1>,<id2>,... reorders models by priority and persists', () => {
    const dataDir = path.join(root, 'models-order-data')
    const repo = path.join(root, 'models-order-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, schemaVersion: 2 },
        { id: 'p/m2', provider: 'p', quality: 80, enabled: true, priority: 1, schemaVersion: 2 },
        { id: 'q/m3', provider: 'q', quality: 70, enabled: true, priority: 2, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models', '--order', 'q/m3,p/m1'], env)
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('q/m3\tq\ttrue\t70\t0')
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t1')
    expect(res.stdout).toContain('p/m2\tp\ttrue\t80\t2')
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'models.json'), 'utf8'),
    ) as Array<{ id: string; priority: number }>
    expect(onDisk.map((m) => m.id)).toEqual(['q/m3', 'p/m1', 'p/m2'])
    expect(onDisk.find((m) => m.id === 'q/m3')?.priority).toBe(0)
    expect(onDisk.find((m) => m.id === 'p/m1')?.priority).toBe(1)
    expect(onDisk.find((m) => m.id === 'p/m2')?.priority).toBe(2)
  })

  it('--order combined with --sync and --enable works together', () => {
    const dataDir = path.join(root, 'models-combined-data')
    const repo = path.join(root, 'models-combined-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: false, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const binDir = path.join(root, 'models-combined-bin')
    fs.mkdirSync(binDir, { recursive: true })
    const stub = path.join(binDir, 'opencode')
    fs.writeFileSync(stub, '#!/bin/sh\nprintf "p/m1\\np/m2\\nq/m3\\n"\n', 'utf8')
    fs.chmodSync(stub, 0o755)
    const res = runCli(
      ['models', '--sync', '--enable', 'p/m1', '--order', 'q/m3,p/m2,p/m1'],
      { ...env, AUTOFACTORY_OPENCODE_BIN: stub },
    )
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('q/m3\tq\ttrue\t80\t0')
    expect(res.stdout).toContain('p/m2\tp\ttrue\t80\t1')
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t2')
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'models.json'), 'utf8'),
    ) as Array<{ id: string; enabled: boolean; priority: number }>
    expect(onDisk.map((m) => m.id)).toEqual(['q/m3', 'p/m2', 'p/m1'])
    expect(onDisk.find((m) => m.id === 'p/m1')?.enabled).toBe(true)
    expect(onDisk.find((m) => m.id === 'q/m3')?.priority).toBe(0)
    expect(onDisk.find((m) => m.id === 'p/m2')?.priority).toBe(1)
    expect(onDisk.find((m) => m.id === 'p/m1')?.priority).toBe(2)
  })

  it('lists contextWindow column in models output', () => {
    const dataDir = path.join(root, 'models-cw-list-data')
    const repo = path.join(root, 'models-cw-list-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, contextWindow: 128000, schemaVersion: 2 },
        { id: 'p/m2', provider: 'p', quality: 50, enabled: false, priority: 1, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models'], env)
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('id\tprovider\tenabled\tquality\tpriority\tmaxConcurrency\tcontextWindow')
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t0\t1\t128000')
    expect(res.stdout).toContain('p/m2\tp\tfalse\t50\t1\t1\t')
  })

  it('--context-window <id>:<n> sets contextWindow and persists', () => {
    const dataDir = path.join(root, 'models-cw-set-data')
    const repo = path.join(root, 'models-cw-set-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models', '--context-window', 'p/m1:200000'], env)
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t0\t1\t200000')
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'models.json'), 'utf8'),
    ) as Array<{ contextWindow?: number }>
    expect(onDisk[0].contextWindow).toBe(200000)
  })

  it('--context-window <id>:<n> errors for invalid format', () => {
    const dataDir = path.join(root, 'models-cw-invalid-data')
    const repo = path.join(root, 'models-cw-invalid-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models', '--context-window', 'invalid'], env)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('invalid --context-window format')
  })

  it('--context-window <id>:<n> errors for missing model', () => {
    const dataDir = path.join(root, 'models-cw-missing-data')
    const repo = path.join(root, 'models-cw-missing-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    const res = runCli(['models', '--context-window', 'nope/m:100000'], env)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('models: model not found: nope/m')
  })

  it('--context-window <id>:<n> errors for non-positive integer', () => {
    const dataDir = path.join(root, 'models-cw-badnum-data')
    const repo = path.join(root, 'models-cw-badnum-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models', '--context-window', 'p/m1:0'], env)
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('contextWindow must be a positive integer')
  })

  it('--context-window works combined with --max-concurrency', () => {
    const dataDir = path.join(root, 'models-cw-combined-data')
    const repo = path.join(root, 'models-cw-combined-repo')
    fs.mkdirSync(repo, { recursive: true })
    const env = { AUTOFACTORY_DATA_DIR: dataDir }
    expect(runCli(['init', repo], env).status).toBe(0)
    fs.writeFileSync(
      path.join(dataDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, priority: 0, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const res = runCli(['models', '--max-concurrency', 'p/m1:3', '--context-window', 'p/m1:256000'], env)
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('p/m1\tp\ttrue\t90\t0\t3\t256000')
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'models.json'), 'utf8'),
    ) as Array<{ maxConcurrency?: number; contextWindow?: number }>
    expect(onDisk[0].maxConcurrency).toBe(3)
    expect(onDisk[0].contextWindow).toBe(256000)
  })
})
