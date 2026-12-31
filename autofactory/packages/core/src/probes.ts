/*
probes.ts — probe registry: run a named check → `Observation`.

Built-ins (TODO5 §7/M1.3): verify, typecheck, test, build, lint (+ plan.progress).
Detected from a repo's package.json scripts as `pnpm <script>`. Overrides and
extra probes come from `factory/project.json` (`{ "probes": { ... } }`).

Running a probe returns a `ProbeOutcome` whose `observation` carries
`evidenceClass: "measured"` (the probe output is direct, verifiable evidence)
and a `source` pointer (`step:<name>` for flow steps, `log:<path>` when run
standalone). The caller (flow engine / M1.5) wraps it in a full `Observation`
via `newObservation` and stores it.
*/

import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { type ProbeConfig, type ProbeResult } from './flow.js'
import { findTodoPlans, parsePlanProgress } from './plan.js'

export const BUILTIN_PROBE_NAMES = [
  'verify',
  'typecheck',
  'test',
  'build',
  'lint',
] as const
export type BuiltinProbeName = (typeof BUILTIN_PROBE_NAMES)[number]

export const PLAN_PROGRESS = 'plan.progress'

const FACTORY_CONFIG = 'factory/project.json'

export interface ProbeOutcome {
  name: string
  result: ProbeResult
  observation: {
    probe: string
    evidenceClass: 'measured'
    source: string
    output: Record<string, unknown>
  }
  passed: boolean
}

function spawnProbe(config: ProbeConfig, cwd: string): ProbeResult {
  const [bin, ...args] = config.command
  const start = Date.now()
  // Strip AUTOFACTORY_MODEL so probes cannot pass only because the runner
  // selected a model; probes must run in a clean environment.
  const env = { ...process.env }
  delete env.AUTOFACTORY_MODEL
  const result = cp.spawnSync(bin, args, {
    cwd: config.cwd ?? cwd,
    encoding: 'utf8',
    maxBuffer: config.maxBufferBytes ?? 10_000_000,
    env,
  })
  return {
    exitCode: result.status ?? null,
    signal: result.signal ?? null,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    durationMs: Date.now() - start,
  }
}

/* ---------- detection from package.json ---------- */

export function detectProbes(repoDir: string): Record<string, ProbeConfig> {
  const out: Record<string, ProbeConfig> = {}
  let pkg: { scripts?: Record<string, string> }
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(repoDir, 'package.json'), 'utf8'))
  } catch {
    return out
  }
  const scripts = pkg.scripts ?? {}
  for (const name of BUILTIN_PROBE_NAMES) {
    const script = scripts[name]
    if (typeof script === 'string' && script.length > 0) {
      out[name] = { command: ['pnpm', 'run', name], cwd: repoDir, expectExitCode: 0 }
    }
  }
  return out
}

/* ---------- factory/project.json override ---------- */

function asCommand(raw: unknown): string[] | undefined {
  if (Array.isArray(raw) && raw.every((x) => typeof x === 'string')) {
    return raw as string[]
  }
  if (typeof raw === 'string') {
    return ['sh', '-c', raw]
  }
  return undefined
}

export function loadProbeOverrides(
  repoDir: string,
): Record<string, Partial<ProbeConfig>> {
  const out: Record<string, Partial<ProbeConfig>> = {}
  try {
    const factory = JSON.parse(
      fs.readFileSync(path.join(repoDir, FACTORY_CONFIG), 'utf8'),
    )
    const probes = factory && typeof factory === 'object' ? (factory as { probes?: unknown }).probes : undefined
    if (probes && typeof probes === 'object' && !Array.isArray(probes)) {
      for (const [name, raw] of Object.entries(probes as Record<string, unknown>)) {
        const cmd = asCommand(raw)
        if (cmd) out[name] = { command: cmd }
      }
    }
  } catch {
    // no factory/project.json: no overrides
  }
  return out
}

/* ---------- registry ---------- */

/**
 * Resolve the full probe registry for a repo: detected package.json scripts,
 * then factory/project.json overrides (override wins). plan.progress is always
 * available as a built-in (it needs no package.json script).
 */
export function loadProbes(repoDir: string): Record<string, ProbeConfig> {
  const detected = detectProbes(repoDir)
  const overrides = loadProbeOverrides(repoDir)
  const merged: Record<string, ProbeConfig> = { ...detected }
  for (const [name, ov] of Object.entries(overrides)) {
    // overrides only ever carry entries with a `command`, so the merge is a
    // complete ProbeConfig.
    merged[name] = { ...detected[name], ...ov } as ProbeConfig
  }
  return merged
}

/* ---------- execution ---------- */

/**
 * Run a single named probe. For `plan.progress` the result is the aggregated
 * TODO*.md checkbox progress of the repo. Anything else is spawned as a
 * command; non-zero exit => `passed: false`.
 */
export function runProbe(
  name: string,
  config: ProbeConfig | undefined,
  cwd: string,
): ProbeOutcome {
  if (name === PLAN_PROGRESS) {
    const plans = findTodoPlans(cwd)
    const entries = plans.map((p) => ({ path: p, ...parsePlanProgress(fs.readFileSync(p, 'utf8')) }))
    const total = entries.reduce((s, e) => s + e.total, 0)
    const done = entries.reduce((s, e) => s + e.done, 0)
    const next = entries.find((e) => e.next !== undefined)?.next
    const complete = entries.length > 0 && entries.every((e) => e.complete)
    const output: Record<string, unknown> = {
      plans,
      done,
      total,
      next,
      complete,
    }
    return {
      name,
      result: {
        exitCode: complete ? 0 : 1,
        signal: null,
        stdout: JSON.stringify(output),
        stderr: '',
        durationMs: 0,
      },
      observation: {
        probe: name,
        evidenceClass: 'measured',
        source: `step:${name}`,
        output,
      },
      passed: complete,
    }
  }

  if (!config) {
    const output: Record<string, unknown> = {
      error: `no probe configuration for '${name}'`,
    }
    return {
      name,
      result: { exitCode: 127, signal: null, stdout: '', stderr: '', durationMs: 0 },
      observation: {
        probe: name,
        evidenceClass: 'measured',
        source: `step:${name}`,
        output,
      },
      passed: false,
    }
  }

  const result = spawnProbe(config, cwd)
  const expectExitCode = config.expectExitCode ?? 0
  const passed = result.exitCode === expectExitCode
  const output: Record<string, unknown> = {
    exitCode: result.exitCode,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    durationMs: result.durationMs,
    passed,
  }
  return {
    name,
    result,
    observation: {
      probe: name,
      evidenceClass: 'measured',
      source: `step:${name}`,
      output,
    },
    passed,
  }
}
