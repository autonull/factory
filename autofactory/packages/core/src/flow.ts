import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'

import { type FileStore } from './store.js'
import {
  type FlowDef,
  type FlowRun,
  type StepRun,
  newFlowRun,
  newStepRun,
  now,
} from './types.js'

export interface ProbeConfig {
  command: string[]
  cwd?: string
  expectExitCode?: number
  maxBufferBytes?: number
}

export interface CmdConfig {
  command: string[]
  cwd?: string
  expectExitCode?: number
  maxBufferBytes?: number
}

export interface CmdResult {
  exitCode: number | null
  signal: string | null
  stdout: string
  stderr: string
  durationMs: number
}

export interface GateConfig {
  stepIds: string[]
  mode?: 'all-completed' | 'all-passed'
}

export interface EmitConfig {
  path: string
  content: string
}

export interface ProbeResult {
  exitCode: number | null
  signal: string | null
  stdout: string
  stderr: string
  durationMs: number
}

export interface StepResult {
  output: Record<string, unknown>
  pass?: boolean
}

class FlowError extends Error {
  constructor(public stepId: string, message: string, public output?: Record<string, unknown>) {
    super(message)
    this.name = 'FlowError'
  }
}

function asProbeConfig(config: Record<string, unknown>): ProbeConfig {
  return {
    command: config.command as string[],
    cwd: (config.cwd as string) ?? undefined,
    expectExitCode: (config.expectExitCode as number) ?? 0,
    maxBufferBytes: (config.maxBufferBytes as number) ?? 10_000_000,
  }
}

function asCmdConfig(config: Record<string, unknown>): CmdConfig {
  return {
    command: config.command as string[],
    cwd: (config.cwd as string) ?? undefined,
    expectExitCode: (config.expectExitCode as number) ?? undefined,
    maxBufferBytes: (config.maxBufferBytes as number) ?? 10_000_000,
  }
}

function runCmd(config: CmdConfig): CmdResult {
  const start = Date.now()
  const [bin, ...args] = config.command
  const result = cp.spawnSync(bin, args, {
    cwd: config.cwd,
    encoding: 'utf8',
    maxBuffer: config.maxBufferBytes,
  })
  return {
    exitCode: result.status ?? null,
    signal: result.signal ?? null,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    durationMs: Date.now() - start,
  }
}

function asGateConfig(config: Record<string, unknown>): GateConfig {
  return {
    stepIds: (config.stepIds as string[]) ?? [],
    mode: ((config.mode as GateConfig['mode']) ?? 'all-completed') as GateConfig['mode'],
  }
}

function asEmitConfig(config: Record<string, unknown>): EmitConfig {
  return {
    path: config.path as string,
    content: (config.content as string) ?? '',
  }
}

function runProbe(config: ProbeConfig): ProbeResult {
  const start = Date.now()
  const [bin, ...args] = config.command
  const result = cp.spawnSync(bin, args, {
    cwd: config.cwd,
    encoding: 'utf8',
    maxBuffer: config.maxBufferBytes,
  })
  return {
    exitCode: result.status ?? null,
    signal: result.signal ?? null,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    durationMs: Date.now() - start,
  }
}

const handlers: Record<
  string,
  (ctx: {
    store: FileStore
    pid: string
    oid: string
    objectiveDir: string
    flowDef: FlowDef
    flowRun: FlowRun
    step: FlowDef['steps'][number]
    stepRun: StepRun
    stepRuns: StepRun[]
  }) => Promise<StepResult>
> = {
  probe: async ({ step, stepRun }) => {
    const config = asProbeConfig(step.config)
    stepRun.input = { command: config.command, cwd: config.cwd, expectExitCode: config.expectExitCode }
    const result = runProbe(config)
    const output: Record<string, unknown> = {
      exitCode: result.exitCode,
      signal: result.signal,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
    }
    if (result.exitCode !== config.expectExitCode) {
      throw new FlowError(step.id, `probe exited with ${result.exitCode}, expected ${config.expectExitCode}`, output)
    }
    return { output }
  },

  cmd: async ({ step, stepRun }) => {
    const config = asCmdConfig(step.config)
    stepRun.input = { command: config.command, cwd: config.cwd, expectExitCode: config.expectExitCode }
    const result = runCmd(config)
    const output: Record<string, unknown> = {
      exitCode: result.exitCode,
      signal: result.signal,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
    }
    if (config.expectExitCode !== undefined && result.exitCode !== config.expectExitCode) {
      throw new FlowError(step.id, `cmd exited with ${result.exitCode}, expected ${config.expectExitCode}`, output)
    }
    return { output }
  },

  gate: async ({ step, stepRuns }) => {
    const config = asGateConfig(step.config)
    const ids = config.stepIds
    const runs: StepRun[] = []
    for (const id of ids) {
      const found = stepRuns.find((s) => s.stepId === id)
      if (found) runs.push(found)
    }
    const allCompleted = runs.length === ids.length && runs.every((r) => r.status === 'completed')
    let pass = allCompleted
    if (pass && config.mode === 'all-passed') {
      pass = runs.every((r) => r.output?.pass !== false && !r.error)
    }
    const output: Record<string, unknown> = { pass, evaluated: ids }
    if (!pass) {
      throw new FlowError(step.id, `gate failed: ${ids.join(', ')}`, output)
    }
    return { output, pass: true }
  },

  emit: async ({ step, objectiveDir }) => {
    const config = asEmitConfig(step.config)
    const target = path.resolve(objectiveDir, config.path)
    if (!target.startsWith(objectiveDir + path.sep) && target !== objectiveDir) {
      throw new FlowError(step.id, `emit path escapes objective dir: ${config.path}`)
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, config.content, 'utf8')
    return { output: { path: target, bytes: Buffer.byteLength(config.content, 'utf8') } }
  },

  human: async () => {
    throw new FlowError('human', 'human step cannot run autonomously')
  },
}

export async function runFlow(
  store: FileStore,
  pid: string,
  oid: string,
  flowDef: FlowDef,
  runId?: string,
): Promise<FlowRun> {
  const stepRunsById = new Map<string, StepRun>()

  let run: FlowRun
  let startIdx = 0

  if (runId) {
    const existing = store.readFlowRun(pid, oid, runId)
    if (existing && existing.status !== 'completed' && existing.status !== 'failed') {
      run = existing
      const prior = store.listStepRuns(pid, oid, run.id)
      for (const sr of prior) stepRunsById.set(sr.stepId, sr)
      startIdx = flowDef.steps.findIndex((step: FlowDef['steps'][number]) => {
        const sr = stepRunsById.get(step.id)
        return !sr || sr.status !== 'completed'
      })
      if (startIdx === -1) {
        run.status = 'completed'
        run.completedAt = now()
        store.writeFlowRun(pid, oid, run)
        return run
      }
      run.cursor = flowDef.steps[startIdx].id
    } else if (existing) {
      return existing
    } else {
      run = { ...newFlowRun(oid, flowDef.id, runId), status: 'running', startedAt: now() }
      store.writeFlowRun(pid, oid, run)
    }
  } else {
    run = { ...newFlowRun(oid, flowDef.id), status: 'running', startedAt: now() }
    store.writeFlowRun(pid, oid, run)
  }

  run.status = 'running'
  store.writeFlowRun(pid, oid, run)

  const objectiveDir = store.objectiveDir(pid, oid)

  for (let i = startIdx; i < flowDef.steps.length; i++) {
    const step = flowDef.steps[i]
    const prior = stepRunsById.get(step.id)
    const stepRun = prior ?? { ...newStepRun(run.id, step.id, step.type), startedAt: now() }

    stepRun.status = 'running'
    stepRun.startedAt = now()
    delete stepRun.error
    store.writeStepRun(pid, oid, run.id, stepRun)

    run.cursor = step.id
    store.writeFlowRun(pid, oid, run)

    const allPrior = store.listStepRuns(pid, oid, run.id)
    try {
      const result = await handlers[step.type]?.({
        store,
        pid,
        oid,
        objectiveDir,
        flowDef,
        flowRun: run,
        step,
        stepRun,
        stepRuns: allPrior,
      })

      stepRun.status = 'completed'
      stepRun.output = result.output
      stepRun.completedAt = now()
      if (result.pass === false) {
        stepRun.error = `step ${step.id} did not pass`
        throw new FlowError(step.id, stepRun.error, result.output)
      }
    } catch (err) {
      stepRun.status = 'failed'
      stepRun.completedAt = now()
      stepRun.error = err instanceof Error ? err.message : String(err)
      if (err instanceof FlowError && err.output) {
        stepRun.output = { ...(stepRun.output ?? {}), ...err.output }
      }
      store.writeStepRun(pid, oid, run.id, stepRun)
      run.status = 'failed'
      store.writeFlowRun(pid, oid, run)
      store.appendEvent({
        kind: 'flow-run.failed',
        project: pid,
        objective: oid,
        flowRun: run.id,
        step: step.id,
        error: stepRun.error,
        at: now(),
      })
      return run
    }

    store.writeStepRun(pid, oid, run.id, stepRun)
    run.cursor = i + 1 < flowDef.steps.length ? flowDef.steps[i + 1].id : undefined
    store.writeFlowRun(pid, oid, run)
    store.appendEvent({
      kind: 'step.completed',
      project: pid,
      objective: oid,
      flowRun: run.id,
      step: step.id,
      at: now(),
    })
  }

  run.status = 'completed'
  run.completedAt = now()
  store.writeFlowRun(pid, oid, run)
  store.appendEvent({
    kind: 'flow-run.completed',
    project: pid,
    objective: oid,
    flowRun: run.id,
    at: now(),
  })
  return run
}
