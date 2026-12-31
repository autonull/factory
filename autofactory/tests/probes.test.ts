import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import {
  detectProbes,
  loadProbeOverrides,
  loadProbes,
  runProbe,
  PLAN_PROGRESS,
} from '../packages/core/src/probes.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-probes-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('detectProbes', () => {
  it('returns {} for a dir without package.json', () => {
    const dir = fs.mkdtempSync(path.join(root, 'nopkg'))
    expect(detectProbes(dir)).toEqual({})
  })

  it('maps package.json scripts to pnpm commands for builtin names only', () => {
    const dir = path.join(root, 'pkg')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        scripts: {
          verify: 'tsc --noEmit',
          typecheck: 'tsc --noEmit',
          test: 'vitest run',
          lint: 'eslint .',
          deploy: 'echo deploy', // not a builtin -> ignored
        },
      }),
      'utf8',
    )
    const probes = detectProbes(dir)
    expect(Object.keys(probes).sort()).toEqual(['lint', 'test', 'typecheck', 'verify'])
    expect(probes.verify.command).toEqual(['pnpm', 'run', 'verify'])
    expect(probes.test.command).toEqual(['pnpm', 'run', 'test'])
    expect(probes.lint.cwd).toBe(dir)
    expect(probes.verify.expectExitCode).toBe(0)
  })
})

describe('loadProbeOverrides / loadProbes', () => {
  it('factory/project.json overrides detected probes', () => {
    const dir = path.join(root, 'factory')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { verify: 'tsc --noEmit' } }),
      'utf8',
    )
    fs.mkdirSync(path.join(dir, 'factory'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'factory', 'project.json'),
      JSON.stringify({
        probes: {
          verify: ['pnpm', 'custom-verify'],
          extra: ['echo', 'hi'],
        },
      }),
      'utf8',
    )
    const probes = loadProbes(dir)
    expect(probes.verify.command).toEqual(['pnpm', 'custom-verify'])
    expect(probes.extra.command).toEqual(['echo', 'hi'])
  })

  it('loadProbeOverrides returns {} without factory/project.json', () => {
    const dir = path.join(root, 'nofactory')
    fs.mkdirSync(dir, { recursive: true })
    expect(loadProbeOverrides(dir)).toEqual({})
  })
})

describe('runProbe', () => {
  it('runs a command and reports passed on exit 0', () => {
    const out = runProbe('typecheck', { command: ['node', '-e', 'process.exit(0)'] }, root)
    expect(out.passed).toBe(true)
    expect(out.result.exitCode).toBe(0)
    expect(out.observation.probe).toBe('typecheck')
    expect(out.observation.evidenceClass).toBe('measured')
    expect(out.observation.source).toBe('step:typecheck')
  })

  it('reports passed false on non-zero exit', () => {
    const out = runProbe('test', { command: ['node', '-e', 'process.exit(1)'] }, root)
    expect(out.passed).toBe(false)
    expect(out.result.exitCode).toBe(1)
  })

  it('command probe observation output includes passed', () => {
    const out = runProbe('typecheck', { command: ['node', '-e', 'process.exit(0)'] }, root)
    expect(out.passed).toBe(true)
    expect(out.result.exitCode).toBe(0)
    expect(out.observation.output.passed).toBe(true)
    expect(out.observation.output.exitCode).toBe(0)
  })

  it('command probe observation output includes passed false on failure', () => {
    const out = runProbe('test', { command: ['node', '-e', 'process.exit(1)'] }, root)
    expect(out.observation.output.passed).toBe(false)
    expect(out.observation.output.exitCode).toBe(1)
  })

  it('executes an auto-detected package.json script probe', () => {
    const dir = path.join(root, 'detected-run')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { verify: 'node -e "process.exit(0)"' } }),
      'utf8',
    )
    const out = runProbe('verify', loadProbes(dir).verify, dir)
    expect(out.passed).toBe(true)
    expect(out.result.exitCode).toBe(0)
  })

  it('reports passed false when no config exists', () => {
    const out = runProbe('missing', undefined, root)
    expect(out.passed).toBe(false)
    expect(out.result.exitCode).toBe(127)
    expect(out.observation.output.error).toContain("no probe configuration for 'missing'")
  })

  it(PLAN_PROGRESS + ' aggregates TODO*.md checkbox progress', () => {
    const dir = path.join(root, 'planrepo')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'TODO5.md'), '- [x] done\n- [ ] todo\n', 'utf8')
    fs.writeFileSync(path.join(dir, 'TODO1.md'), '- [x] a\n- [x] b\n', 'utf8')
    const out = runProbe(PLAN_PROGRESS, undefined, dir)
    expect(out.passed).toBe(false) // not complete (TODO5 has an unchecked item)
    expect(out.observation.evidenceClass).toBe('measured')
    expect(out.observation.output.done).toBe(3)
    expect(out.observation.output.total).toBe(4)
    expect(out.observation.output.next).toBe('todo')
    expect(out.observation.output.complete).toBe(false)
    expect((out.observation.output.plans as unknown[]).length).toBe(2)
  })

  it(PLAN_PROGRESS + ' reports complete when all checkboxes are checked', () => {
    const dir = path.join(root, 'plancomplete')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'TODO.md'), '- [x] only\n', 'utf8')
    const out = runProbe(PLAN_PROGRESS, undefined, dir)
    expect(out.passed).toBe(true)
    expect(out.observation.output.complete).toBe(true)
    expect(out.observation.output.done).toBe(1)
    expect(out.observation.output.total).toBe(1)
  })

  it(PLAN_PROGRESS + ' with no plans is not complete', () => {
    const dir = path.join(root, 'planempty')
    fs.mkdirSync(dir, { recursive: true })
    const out = runProbe(PLAN_PROGRESS, undefined, dir)
    expect(out.passed).toBe(false)
    expect(out.observation.output.total).toBe(0)
    expect(out.observation.output.complete).toBe(false)
  })

  it('strips AUTOFACTORY_MODEL from spawned probe environment', () => {
    // Set the env var in the parent process
    process.env.AUTOFACTORY_MODEL = 'test/some-model'
    const dir = path.join(root, 'env-strip')
    fs.mkdirSync(dir, { recursive: true })
    // Run a probe that prints the env var value
    const out = runProbe(
      'env-check',
      { command: ['node', '-e', 'console.log(process.env.AUTOFACTORY_MODEL || "NOT_SET")'] },
      dir,
    )
    // Clean up
    delete process.env.AUTOFACTORY_MODEL
    // The probe should NOT see AUTOFACTORY_MODEL
    expect(out.passed).toBe(true)
    expect(out.result.stdout.trim()).toBe('NOT_SET')
  })
})
