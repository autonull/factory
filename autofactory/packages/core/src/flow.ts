import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'

import { type FileStore } from './store.js'
import {
  type FlowDef,
  type FlowRun,
  type StepRun,
  type Usage,
  newFlowRun,
  newStepRun,
  newUsage,
  newProposal,
  newDecision,
  now,
} from './types.js'
import {
  compileControlModel,
  snapshotPolicy,
  authorize,
} from './policy.js'
import { runOpencode, textOf, type OpencodeResult } from './opencode.js'
import { loadModels, resolveUsableModel, acquireModelSlot, releaseModelSlot } from './models.js'
import { clampAutonomy } from './contracts.js'
import { gitChangedFiles } from './git.js'

const MAX_TAIL_LINES = 200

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

export function usageSoFar(store: FileStore, pid: string, oid: string): { tokens: number; seconds: number } {
  let tokens = 0
  let seconds = 0
  for (const u of store.listUsage(pid, oid)) {
    if (typeof u.tokens === 'number') tokens += u.tokens
    if (typeof u.seconds === 'number') seconds += u.seconds
  }
  return { tokens, seconds }
}

/** Returns an exhaustion message if the budget is already spent, else undefined. */
export function budgetMessage(
  budget: { maxUsd?: number; maxTokens?: number; maxWallclockSec?: number; onExhaustion?: string } | undefined,
  used: { tokens: number; seconds: number },
): string | undefined {
  if (!budget) return undefined
  if (budget.maxTokens !== undefined && used.tokens >= budget.maxTokens)
    return `token budget exhausted (${used.tokens} >= ${budget.maxTokens})`
  if (budget.maxWallclockSec !== undefined && used.seconds >= budget.maxWallclockSec)
    return `wallclock budget exhausted (${used.seconds}s >= ${budget.maxWallclockSec}s)`
  return undefined
}

// Files changed in the working tree (unstaged + untracked), relative to cwd.
function changedFiles(cwd: string): string[] {
  try {
    return gitChangedFiles(cwd)
  } catch {
    return []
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

  cmd: async ({ step, stepRun, flowRun }) => {
    const config = asCmdConfig(step.config)
    stepRun.input = { command: config.command, cwd: config.cwd, expectExitCode: config.expectExitCode }

    // M5.1: enforce cmd.exec allowlist before running.
    const cmdGrant = flowRun.policy?.grants?.['cmd.exec']
    const decision = authorize(cmdGrant, 'exec', config.command.join(' '))
    if (!decision.allowed) {
      throw new FlowError(
        step.id,
        `cmd blocked: ${decision.reason}`,
        { blocked: true, reason: decision.reason },
      )
    }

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

  human: async ({ store, pid, oid, step, flowRun }) => {
    const config = (step.config ?? {}) as { prompt?: string; title?: string }
    const proposals = store.listProposals(pid, oid).filter(
      (p) => p.flowRunId === flowRun.id && p.kind === 'flow' && p.before?.stepId === step.id,
    )
    const accepted = proposals.find((p) => p.status === 'accepted')
    if (accepted) {
      return {
        output: { approved: true, proposalId: accepted.id, reason: accepted.reason },
      }
    }
    let pending = proposals.find((p) => p.status === 'pending')
    if (!pending) {
      pending = newProposal(flowRun.id, 'flow', 'agent', {
        status: 'pending',
        before: {
          gate: true,
          stepId: step.id,
          stepName: step.name ?? step.id,
          prompt: typeof config.prompt === 'string' ? config.prompt : '',
          title: typeof config.title === 'string' ? config.title : undefined,
        },
        after: { action: 'approve-human-step' },
      })
      store.appendProposal(pid, oid, pending)
    }
    const objective = store.readObjective(pid, oid)
    if (objective) {
      store.writeObjective(pid, {
        ...objective,
        status: 'awaiting',
        updated: now(),
      })
    }
    flowRun.status = 'paused'
    flowRun.completedAt = now()
    store.writeFlowRun(pid, oid, flowRun)
    throw new FlowError(step.id, `human gate awaiting: ${pending.id}`, {
      awaiting: true,
      proposalId: pending.id,
    })
  },

  lm: async ({ store, pid, oid, objectiveDir, step, stepRun, flowRun }) => {
    const config = step.config as {
      prompt?: string
      model?: string
      sessionId?: string
      fork?: boolean
      cwd?: string
      binary?: string
      extraArgs?: string[]
      timeoutMs?: number
    } ?? {}

    const prompt = typeof config.prompt === 'string' ? config.prompt : ''
    if (prompt.length === 0) {
      throw new FlowError(step.id, `lm step ${step.id} has no prompt`)
    }

    // repo dir: step override, else the registered project repoPath
    let cwd = config.cwd
    if (!cwd) {
      const project = store.readProject(pid)
      cwd = project?.repoPath ?? pid
    }

    // model resolution: explicit > AUTOFACTORY_MODEL > first enabled non-cooling;
    // fall back (recording a decision) when the selected model is disabled,
    // cooling or missing; fail cleanly when nothing is usable.
    const envModel = process.env.AUTOFACTORY_MODEL
    const models = loadModels(store.root)
    const preferred = config.model ?? envModel
    const resolved = resolveUsableModel(models, preferred)
    let model: string | undefined
    if (resolved) {
      model = resolved.modelId
      if (resolved.fallback) {
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRun.id,
            'degrade',
            `model fallback: ${resolved.reason ?? 'unusable'}; using ${resolved.modelId}`,
            'agent',
          ),
        )
      }
    } else {
      throw new FlowError(
        step.id,
        `lm step ${step.id}: no model available (set AUTOFACTORY_MODEL or add/enable an enabled, non-cooling profile in data/models.json)`,
      )
    }

    // session dispatch: config > objective.sessionId > fresh; --fork creates new
    let sessionId = config.sessionId
    const objective = store.readObjective(pid, oid)!
    if (!sessionId && objective) sessionId = objective.sessionId
    const fork = !!config.fork

    // M5.2: budget check before spending LM tokens/time.
    const used = usageSoFar(store, pid, oid)
    const exhausted = budgetMessage(objective?.budget, used)
    if (exhausted) {
      const onEx = objective?.budget?.onExhaustion ?? 'pause'
      if (onEx === 'pause') {
        flowRun.status = 'paused'
        flowRun.completedAt = now()
        store.writeFlowRun(pid, oid, flowRun)
        try {
          store.writeObjective(pid, { ...objective, status: 'blocked', updated: now() })
        } catch {
          // best effort
        }
        throw new FlowError(step.id, `lm paused: ${exhausted}`, { paused: true, reason: exhausted })
      }
      throw new FlowError(step.id, `lm blocked: ${exhausted}`, { blocked: true, reason: exhausted })
    }

    const logDir = path.join(objectiveDir, 'output')
    fs.mkdirSync(logDir, { recursive: true })
    const logPath = path.join(logDir, `${step.id}.log`)

    // Acquire model slot (with fallback and fair waiting)
    const slotAcquireStart = Date.now()
    const modelsForSlot = loadModels(store.root)
    let slotModelId: string
    try {
      slotModelId = await acquireModelSlot(store.root, model, modelsForSlot, {
        pid,
        oid,
        flowRunId: stepRun.flowRunId,
      })
    } catch (err) {
      throw new FlowError(
        step.id,
        `lm step ${step.id}: failed to acquire model slot: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
    const slotWaitMs = Date.now() - slotAcquireStart
    if (slotWaitMs > 100 && slotModelId !== model) {
      store.appendDecision(
        pid,
        oid,
        newDecision(
          stepRun.flowRunId,
          'retry',
          `model ${model} saturated; waited ${slotWaitMs}ms, fell back to ${slotModelId}`,
          'agent',
        ),
      )
      model = slotModelId
    } else if (slotWaitMs > 100) {
      store.appendDecision(
        pid,
        oid,
        newDecision(
          stepRun.flowRunId,
          'retry',
          `model ${model} saturated; waited ${slotWaitMs}ms for slot`,
          'agent',
        ),
      )
    }

    const releaseSlot = (success: boolean) => {
      releaseModelSlot(store.root, model, {
        store,
        pid,
        oid,
        flowRunId: stepRun.flowRunId,
        success,
        waitMs: slotWaitMs,
      })
    }

    let result: OpencodeResult
    try {
      result = await runOpencode({
        model,
        prompt,
        cwd,
        sessionId,
        fork,
        binary: config.binary ?? process.env.AUTOFACTORY_OPENCODE_BIN,
        extraArgs: config.extraArgs,
        timeoutMs: config.timeoutMs,
        onEvent: (line) => {
          const text = textOf(line)
          store.appendEvent({
            kind: 'lm.delta',
            project: pid,
            objective: oid,
            flowRun: stepRun.flowRunId,
            step: step.id,
            type: line.type,
            sessionID: line.sessionID,
            ...(text !== undefined ? { text } : {}),
            at: line.timestamp ? new Date(line.timestamp).toISOString() : now(),
          })
        },
      })
      sessionId = result.sessionID || sessionId
      // M5.2: record usage from part.tokens and wallclock duration.
      store.appendUsage(pid, oid, newUsage(flowRun.id, model, {
        tokens: result.tokens,
        usd: result.usd,
        seconds: result.durationMs,
      }))
      releaseSlot(true)
    } catch (err) {
      releaseSlot(false)
      throw new FlowError(
        step.id,
        `lm step ${step.id} crashed: ${err instanceof Error ? err.message : String(err)}`,
      )
    }

    // bounded output: full text to the log file, tail in the step record
    fs.writeFileSync(logPath, result.output, 'utf8')
    const tail = result.output
      .split(/\r?\n/)
      .slice(-MAX_TAIL_LINES)
      .join('\n')

    const output: Record<string, unknown> = {
      sessionID: result.sessionID,
      tokens: result.tokens,
      durationMs: result.durationMs,
      exitCode: result.exitCode,
      signal: result.signal,
      output: tail,
      logPath,
      logBytes: Buffer.byteLength(result.output, 'utf8'),
    }
    if (result.error) output.error = result.error
    if (result.parseErrors.length > 0)
      output.parseErrors = result.parseErrors.slice(0, 10)

    // M5.1: post-run git diff must stay within repo.write scope.
    const writeGrant = flowRun.policy?.grants?.['repo.write']
    if (writeGrant && !result.error && result.exitCode === 0) {
      const cwdAbs = path.resolve(cwd)
      for (const file of changedFiles(cwd)) {
        const decision = authorize(writeGrant, 'write', path.resolve(cwdAbs, file))
        if (!decision.allowed) {
          output.blocked = true
          output.blockReason = decision.reason
          throw new FlowError(
            step.id,
            `lm wrote outside repo.write scope: ${file} (${decision.reason})`,
            output,
          )
        }
      }
    }

    // persist the session id on the objective so continue/fork carry across runs
    if (result.sessionID) {
      const updated = objective
        ? { ...objective, sessionId: result.sessionID, updated: now() }
        : undefined
      if (updated) {
        try {
          store.writeObjective(pid, updated)
        } catch {
          // best-effort session persistence
        }
      }
    }

    stepRun.output = output
    if (result.error) {
      throw new FlowError(
        step.id,
        `lm step ${step.id} failed: ${result.error.message}`,
        output,
      )
    }
    return { output }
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
      run.flowDef = flowDef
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
      run = {
        ...newFlowRun(oid, flowDef.id, runId),
        status: 'running',
        startedAt: now(),
        flowDef,
      }
      store.writeFlowRun(pid, oid, run)
    }
  } else {
    run = {
      ...newFlowRun(oid, flowDef.id),
      status: 'running',
      startedAt: now(),
      flowDef,
    }
    store.writeFlowRun(pid, oid, run)
  }

  run.status = 'running'
  store.writeFlowRun(pid, oid, run)

  // M5.1: snapshot the effective policy onto the run.
  const objective = store.readObjective(pid, oid)
  const project = store.readProject(pid)
  const autonomy = clampAutonomy(
    objective?.autonomy ?? 'L2',
    project?.maxAutonomy,
  )
  run.policy = snapshotPolicy(
    compileControlModel(`run-${run.id}`, 'run-policy', autonomy, objective?.autonomyPreset),
  )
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
      if (err instanceof FlowError && (err.output?.paused || err.output?.awaiting)) {
        // run.status was already set to 'paused' by the step (budget/human gate)
        store.writeFlowRun(pid, oid, run)
        store.appendEvent({
          kind: err.output?.awaiting ? 'flow-run.awaiting' : 'flow-run.paused',
          project: pid,
          objective: oid,
          flowRun: run.id,
          step: step.id,
          error: stepRun.error,
          at: now(),
        })
        return run
      }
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
