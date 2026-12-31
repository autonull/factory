/*
planloop.ts — `continue-plan-loop` built-in procedure (TODO5 §7/M1.5).

No generic loop DSL: this is a straight TS procedure that repeats
  lm (continue-plan prompt) -> plan.progress probe
until the plan is complete or maxIterations is reached. Each iteration is
recorded as step runs `lm-1`, `probe-1`, ... on a single FlowRun, and an
Observation is appended for every probe. At the end, acceptance is evaluated
and the objective status is set to `achieved` / `failed`, then report.md is
written.
*/

import * as fs from 'node:fs'
import * as path from 'node:path'
import { FileStore } from './store.js'
import {
  type Objective,
  type FlowRun,
  type StepRun,
  newFlowRun,
  newStepRun,
  newObservation,
  newDecision,
  newUsage,
  now,
} from './types.js'
import {
  loadModels,
  resolveModel,
  nextModel,
  recordModelFailure,
  resolveUsableModel,
  selectModel,
  resolveRoutingMode,
  acquireModelSlot,
  releaseModelSlot,
  NoSlotAvailableError,
  earliestCooldownWaitMs,
} from './models.js'
import {
  compileControlModel,
  snapshotPolicy,
  requiredProbesForRigor,
} from './policy.js'
import { clampAutonomy } from './contracts.js'
import { runOpencode, textOf, type OpencodeResult } from './opencode.js'
import { runProbe, loadProbes, PLAN_PROGRESS } from './probes.js'
import { parsePlanProgress } from './plan.js'
import {
  continuePlanPrompt,
  CONTINUE_PLAN_DELTA,
  render,
  renderFeedbackContext,
} from './prompts.js'
import { evaluateAcceptance, objectiveStatus } from './evaluation.js'
import { writeReport, type PlanProgressSummary, type ProbeSummary } from './reports.js'
import { gitState, gitDiffStat } from './git.js'
import { captureGuardBaseline, checkGuard, type GuardBaseline } from './guards.js'

export interface ContinuePlanOptions {
  planPath: string
  probe?: string
  maxIterations?: number
  timeoutMs?: number
  signal?: AbortSignal
  binary?: string  // test override for the opencode binary
  extraArgs?: string[]  // test override (e.g. --fail-count/--fail-state)
  maxLmAttempts?: number  // per-iteration LM attempts (default 3)
  cooldownSec?: number  // model cooldown after failure (default 60)
  cooldownWaitMaxMs?: number  // bound on waiting for cooldown expiry
  firstOutputTimeoutMs?: number
  stallTimeoutMs?: number
}

export interface ContinuePlanResult {
  status: 'achieved' | 'failed'
  flowRunId: string
  iterations: number
  attempt: number  // total lm attempts across the final iteration (retries included)
}

const DEFAULT_MAX_ITERATIONS = 10
const DEFAULT_CONTEXT_THRESHOLD_PERCENT = 80
const DEFAULT_MAX_LM_ATTEMPTS = 3
const DEFAULT_COOLDOWN_SEC = 60
const DEFAULT_COOLDOWN_WAIT_MAX_MS = 65_000

function envNumber(name: string): number | undefined {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted)
  if (signal?.aborted) return Promise.resolve(false)
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve(false)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve(true)
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function continuePlanLoop(
  store: FileStore,
  pid: string,
  oid: string,
  objective: Objective,
  options: ContinuePlanOptions,
): Promise<ContinuePlanResult> {
  const {
    planPath,
    probe = PLAN_PROGRESS,
    maxIterations = DEFAULT_MAX_ITERATIONS,
    binary = process.env.AUTOFACTORY_OPENCODE_BIN,
  } = options
  const maxLmAttempts =
    options.maxLmAttempts ?? envNumber('AUTOFACTORY_LM_MAX_ATTEMPTS') ?? DEFAULT_MAX_LM_ATTEMPTS
  const cooldownSec =
    options.cooldownSec ?? envNumber('AUTOFACTORY_COOLDOWN_SEC') ?? DEFAULT_COOLDOWN_SEC
  const cooldownWaitMaxMs =
    options.cooldownWaitMaxMs ??
    envNumber('AUTOFACTORY_COOLDOWN_WAIT_MAX_MS') ??
    DEFAULT_COOLDOWN_WAIT_MAX_MS

  const project = store.readProject(pid)
  const repoDir = project?.repoPath ?? pid
  const planAbs = path.resolve(repoDir, planPath)

  const flowRunId = `run-${Date.now()}`
  const policy = snapshotPolicy(
    compileControlModel(
      `run-${flowRunId}`,
      'run-policy',
      clampAutonomy(objective.autonomy, project?.maxAutonomy),
      objective.autonomyPreset,
    ),
  )
  const flowRun = {
    ...newFlowRun(oid, 'continue-plan-loop', flowRunId),
    status: 'running' as FlowRun['status'],
    policy,
    startedAt: now(),
  }
  store.writeFlowRun(pid, oid, flowRun)

  // model resolution: explicit/env choice when usable, else the next enabled
  // non-cooling model; fall back (recording a decision) when the selected model
  // is disabled, cooling or missing; fail cleanly when nothing is usable.
  const envModel = process.env.AUTOFACTORY_MODEL
  const models = loadModels(store.root)
  const routingMode = resolveRoutingMode(policy, objective.routingMode)
  const routingOptions = {
    mode: routingMode,
    qualityFloor: objective.qualityFloor,
  }
  let model: string | undefined
  if (envModel && envModel.length > 0) {
    const resolved = resolveUsableModel(models, envModel)
    if (resolved) {
      model = resolved.modelId
      if (resolved.fallback) {
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRunId,
            'degrade',
            `model fallback: ${resolved.reason ?? 'unusable'}; using ${resolved.modelId}`,
            'agent',
          ),
        )
      }
    } else {
      throw new Error(
        `no usable model: AUTOFACTORY_MODEL=${envModel} is disabled, cooling or missing; set AUTOFACTORY_MODEL to an enabled profile or add/enable one in data/models.json`,
      )
    }
  } else {
    model = selectModel(models, routingOptions)?.id ?? resolveModel(models)
    if (!model) {
      throw new Error(
        'no usable model: no enabled, non-cooling profile in data/models.json; set AUTOFACTORY_MODEL or add/enable one',
      )
    }
  }

  // D3: capture guard baseline before the loop
  const baseline = captureGuardBaseline(repoDir, planAbs)
  let guardViolated = false

  let sessionId = objective.sessionId
  const initialDispatch = objective.sessionDispatch ?? 'continue'
  let firstCall = true
  let completed = false
  let iterations = 0
  let totalAttempts = 0
  let lastLmResult: OpencodeResult | undefined
  let lastProbeOutcome: ReturnType<typeof runProbe> | undefined
  let lastVerify: string | undefined
  let lmError: string | undefined
  let requiredProbeFailed = false

  for (let i = 1; i <= maxIterations && !completed; i++) {
    iterations = i

    // ---- read current plan (the LM may have edited it) ----
    let planText = ''
    try {
      planText = fs.readFileSync(planAbs, 'utf8')
    } catch {
      planText = ''
    }

    // ---- compute progress vars for the delta prompt ----
    let progress: { done: number; total: number; next?: string; complete: boolean }
    try {
      progress = parsePlanProgress(fs.readFileSync(planAbs, 'utf8'))
    } catch {
      progress = { done: 0, total: 0, next: undefined, complete: false }
    }
    const git = gitState(repoDir)
    const lastVerifyStr = lastVerify ?? 'none yet'

    const feedbackContext = renderFeedbackContext(store.listFeedback(pid, oid))

    // ---- choose prompt: full plan on iteration 1, delta after ----
    let prompt: string
    if (i === 1) {
      prompt = continuePlanPrompt(planText, planPath, feedbackContext)
    } else {
      prompt = render(CONTINUE_PLAN_DELTA, {
        planPath,
        next: progress.next ?? '(none)',
        done: String(progress.done),
        total: String(progress.total),
        branch: git.branch ?? 'unknown',
        dirty: git.dirty ? 'dirty' : 'clean',
        lastVerify: lastVerifyStr,
        feedback: feedbackContext,
      })
    }

    // ---- lm step (M2.2 retry: next model on failure, bounded attempts) ----
    const lmStepId = `lm-${i}`
    const lmStepRun = {
      ...newStepRun(flowRunId, lmStepId, 'lm'),
      status: 'running' as StepRun['status'],
      startedAt: now(),
    }
    store.writeStepRun(pid, oid, flowRunId, lmStepRun)

    const maxAttempts = maxLmAttempts
    let currentModel = model
    let result: OpencodeResult = {
      sessionID: '',
      output: '',
      tokens: 0,
      usd: undefined,
      durationMs: 0,
      exitCode: -1,
      signal: null,
      error: { type: 'unknown', message: 'not started' },
      lines: [],
      parseErrors: [],
      gaps: [],
      firstOutputMs: null,
      stallCount: 0,
    }
    let attempt = 0
    const retryNotes: string[] = []
    for (;;) {
      attempt++

      // Acquire slot for currentModel (concurrency only, no cooldown wait)
      // Retry on cooldown wait until we get a slot or exhaust bounds
      let slotModelId = currentModel
      let slotWaitMs = 0
      let slotAcquired = false
      while (!slotAcquired) {
        const slotAcquireStart = Date.now()
        const modelsForSlot = loadModels(store.root)
        try {
          slotModelId = await acquireModelSlot(store.root, currentModel, modelsForSlot, {
            signal: options.signal,
            maxWaitMs: cooldownWaitMaxMs,
            pid,
            oid,
            flowRunId,
          })
          slotAcquired = true
          slotWaitMs = Date.now() - slotAcquireStart
        } catch (err) {
          if (err instanceof NoSlotAvailableError) {
            // All non-cooling models have no free slots, or all models cooling
            const coolingWaitMs = err.coolingWaitMs
            if (coolingWaitMs !== undefined && coolingWaitMs > 0) {
              if (coolingWaitMs > cooldownWaitMaxMs) {
                store.appendDecision(
                  pid,
                  oid,
                  newDecision(
                    flowRunId,
                    'degrade',
                    `no ready model; cooldown wait ${coolingWaitMs}ms exceeds bound ${cooldownWaitMaxMs}ms`,
                    'agent',
                  ),
                )
                slotModelId = currentModel // for releaseSlotForModel
                slotWaitMs = Date.now() - slotAcquireStart
                slotAcquired = true // to exit while loop, then break outer
                break
              }
              store.appendDecision(
                pid,
                oid,
                newDecision(
                  flowRunId,
                  'retry',
                  `no ready model; waiting ${coolingWaitMs}ms for model cooldown`,
                  'agent',
                ),
              )
              retryNotes.push(`attempt ${attempt}: waiting ${coolingWaitMs}ms for model cooldown`)
              const waited = await sleepAbortable(coolingWaitMs + 10, options.signal)
              if (!waited) {
                lmError = 'cancelled'
                slotModelId = currentModel
                slotWaitMs = Date.now() - slotAcquireStart
                slotAcquired = true
                break
              }
              const reloaded = loadModels(store.root)
              const nxt = selectModel(reloaded, routingOptions) ?? nextModel(reloaded)
              if (!nxt) {
                store.appendDecision(
                  pid,
                  oid,
                  newDecision(
                    flowRunId,
                    'degrade',
                    'no ready model after cooldown wait',
                    'agent',
                  ),
                )
                slotModelId = currentModel
                slotWaitMs = Date.now() - slotAcquireStart
                slotAcquired = true
                break
              }
              currentModel = nxt.id
              // Retry slot acquisition for the new model (same attempt)
              continue
            } else {
              // No enabled models at all
              slotModelId = currentModel
              slotWaitMs = Date.now() - slotAcquireStart
              slotAcquired = true
              break
            }
          } else {
            // Slot acquisition failed (timeout or abort)
            lmError = err instanceof Error ? err.message : String(err)
            result = {
              sessionID: sessionId ?? '',
              output: '',
              tokens: 0,
              usd: undefined,
              durationMs: 0,
              exitCode: -1,
              signal: null,
              error: {
                type: 'timeout',
                message: lmError,
              },
              lines: [],
              parseErrors: [],
              gaps: [],
              firstOutputMs: null,
              stallCount: 0,
            }
            slotModelId = currentModel
            slotWaitMs = Date.now() - slotAcquireStart
            slotAcquired = true
            break
          }
        }
      }
      // If we broke out of while due to error, break outer loop too
      if (lmError === 'cancelled' || (result && result.error?.type === 'timeout')) {
        break
      }

      if (slotWaitMs > 100 && slotModelId !== currentModel) {
        // Record decision for saturation wait with fallback
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRunId,
            'retry',
            `model ${currentModel} saturated; waited ${slotWaitMs}ms, fell back to ${slotModelId}`,
            'agent',
          ),
        )
        currentModel = slotModelId
      } else if (slotWaitMs > 100) {
        // Record decision for saturation wait on same model
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRunId,
            'retry',
            `model ${currentModel} saturated; waited ${slotWaitMs}ms for slot`,
            'agent',
          ),
        )
      }

      // Release slot on exit (success, error, or abort)
      const releaseSlotForModel = (modelId: string, success: boolean) => {
        releaseModelSlot(store.root, modelId, {
          store,
          pid,
          oid,
          flowRunId,
          success,
          waitMs: slotWaitMs,
        })
      }

      try {
        result = await runOpencode({
          model: currentModel ?? 'none',
          prompt,
          cwd: repoDir,
          sessionId: initialDispatch === 'fresh' && firstCall ? undefined : sessionId,
          fork: initialDispatch === 'fork' && firstCall,
          binary,
          extraArgs: options.extraArgs,
          timeoutMs: options.timeoutMs,
          signal: options.signal,
          firstOutputTimeoutMs: options.firstOutputTimeoutMs,
          stallTimeoutMs: options.stallTimeoutMs,
          onEvent: (line) => {
            const text = textOf(line)
            store.appendEvent({
              kind: 'lm.delta',
              project: pid,
              objective: oid,
              flowRun: flowRunId,
              step: lmStepId,
              type: line.type,
              sessionID: line.sessionID,
              ...(text !== undefined ? { text } : {}),
              at: line.timestamp ? new Date(line.timestamp).toISOString() : now(),
            })
          },
        })
      } catch (err) {
        result = {
          sessionID: sessionId ?? '',
          output: '',
          tokens: 0,
          usd: undefined,
          durationMs: 0,
          exitCode: -1,
          signal: null,
          error: {
            type: 'unknown',
            message: err instanceof Error ? err.message : String(err),
          },
          lines: [],
          parseErrors: [],
          gaps: [],
          firstOutputMs: null,
          stallCount: 0,
        }
      }
      firstCall = false
      lastLmResult = result
      store.appendUsage(pid, oid, newUsage(flowRunId, currentModel ?? 'none', {
        tokens: result.tokens,
        usd: result.usd,
        seconds: result.durationMs,
      }))

      if (options.signal?.aborted) {
        lmError = 'cancelled'
        releaseSlotForModel(currentModel, false)
        break
      }
      if (!result.error) {
        // Success: adopt and persist the session ID
        sessionId = result.sessionID || sessionId
        if (result.sessionID) {
          try {
            store.writeObjective(pid, {
              ...objective,
              sessionId: result.sessionID,
              updated: now(),
            })
          } catch {
            // best effort
          }
        }
        releaseSlotForModel(currentModel, true)
        break // success
      }

      lmError = result.error.message

      // D2: context-limit recovery — fresh dispatch, retry once, don't cool model
      if (result.error.type === 'context') {
        sessionId = undefined // clear session for fresh dispatch on retry
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRunId,
            'degrade',
            `context-limit error on ${currentModel ?? 'unknown'}: ${lmError}`,
            'agent',
          ),
        )
        releaseSlotForModel(currentModel, false)
        if (attempt >= 2) break // only one retry for context errors
        continue // retry same model with fresh session
      }

      // Timeout: retry same model + session once (the LM may resume its work);
      // do not cool the model for a slow run. Adopt the session ID from the timeout
      // run so the retry can continue the same session.
      if (result.error.type === 'timeout') {
        sessionId = result.sessionID || sessionId
        if (result.sessionID) {
          try {
            store.writeObjective(pid, {
              ...objective,
              sessionId: result.sessionID,
              updated: now(),
            })
          } catch {
            // best effort
          }
        }
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRunId,
            'retry',
            `lm timeout on ${currentModel ?? 'unknown'}: ${lmError}`,
            'agent',
          ),
        )
        releaseSlotForModel(currentModel, false)
        if (attempt >= 2) break
        continue
      }

      // Provider/unknown/not-found/parse/killed failures: do NOT adopt the session ID
      // from the failed run. Keep the previous session and record the reason.
      // Still cool the model and try the next one.
      const failedErrorTypes = ['provider', 'unknown', 'not-found', 'parse', 'killed'] as const
      if (failedErrorTypes.includes(result.error.type as any)) {
        if (result.sessionID && result.sessionID !== sessionId) {
          store.appendDecision(
            pid,
            oid,
            newDecision(
              flowRunId,
              'retry',
              `rejected session ${result.sessionID} from failed run (${result.error.type}): ${lmError}`,
              'agent',
            ),
          )
        }
        // Keep previous sessionId; do not persist the failed run's session ID
      }
      // Cool the model and try next (for both failedErrorTypes and any other error type)
      if (currentModel) {
        recordModelFailure({
          store,
          pid,
          oid,
          flowRunId,
          modelId: currentModel,
          cooldownSec,
          tokens: result.tokens,
        })
        retryNotes.push(`attempt ${attempt}: model ${currentModel} cooled down`)
      }
      releaseSlotForModel(currentModel, false)
      if (attempt >= maxAttempts) break
      const allModels = loadModels(store.root)
      let nxt = selectModel(allModels, routingOptions) ?? nextModel(allModels)
      if (!nxt) {
        // No ready model: bounded, abortable wait for the earliest cooldown.
        const waitMs = earliestCooldownWaitMs(allModels)
        if (waitMs === undefined) break // no enabled models at all
        if (waitMs > cooldownWaitMaxMs) {
          store.appendDecision(
            pid,
            oid,
            newDecision(
              flowRunId,
              'degrade',
              `no ready model; cooldown wait ${waitMs}ms exceeds bound ${cooldownWaitMaxMs}ms`,
              'agent',
            ),
          )
          break
        }
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRunId,
            'retry',
            `no ready model after cooling ${currentModel ?? 'unknown'}; waiting ${waitMs}ms for cooldown`,
            'agent',
          ),
        )
        retryNotes.push(`attempt ${attempt}: waiting ${waitMs}ms for model cooldown`)
        const waited = await sleepAbortable(waitMs + 10, options.signal)
        if (!waited) {
          lmError = 'cancelled'
          break
        }
        const reloaded = loadModels(store.root)
        nxt = selectModel(reloaded, routingOptions) ?? nextModel(reloaded)
        if (!nxt) {
          store.appendDecision(
            pid,
            oid,
            newDecision(
              flowRunId,
              'degrade',
              'no ready model after cooldown wait',
              'agent',
            ),
          )
          break
        }
      }
      currentModel = nxt.id
    }

    totalAttempts = attempt

    const lmOutput = {
      sessionID: result.sessionID,
      tokens: result.tokens,
      durationMs: result.durationMs,
      exitCode: result.exitCode,
      signal: result.signal,
      output: result.output,
      logBytes: Buffer.byteLength(result.output, 'utf8'),
      attempt,
      retries: retryNotes,
    } as Record<string, unknown>
    if (result.error) lmOutput.error = result.error

    lmStepRun.status = (result.error ? 'failed' : 'completed') as StepRun['status']
    lmStepRun.output = lmOutput
    lmStepRun.completedAt = now()
    if (result.error) lmStepRun.error = result.error.message
    store.writeStepRun(pid, oid, flowRunId, lmStepRun)

    if (result.error) {
      lmError = result.error.message
      break
    }

    // D3: self-grading guard — check plan and test files after each LM step
    const violations = checkGuard(baseline, repoDir, planAbs)
    if (violations.length > 0) {
      guardViolated = true
      guardViolated = true
      lmStepRun.status = 'failed' as StepRun['status']
      lmStepRun.error = violations.map((v) => v.detail).join('; ')
      lmStepRun.completedAt = now()
      store.writeStepRun(pid, oid, flowRunId, lmStepRun)

      store.appendObservation(pid, oid, newObservation(
        flowRunId,
        'plan.progress',
        'measured',
        'guard:plan.progress',
        { output: { violations, lmOutput }, at: now() },
      ))

      store.appendDecision(pid, oid, newDecision(
        flowRunId,
        'escalate',
        `self-grading guard violation: ${violations.map((v) => v.detail).join('; ')}`,
        'agent',
      ))

      lmError = lmStepRun.error
      break
    }

    // ---- probe step ----
    const probeStepId = `probe-${i}`
    const probeStepRun = {
      ...newStepRun(flowRunId, probeStepId, 'probe'),
      status: 'running' as StepRun['status'],
      startedAt: now(),
    }
    store.writeStepRun(pid, oid, flowRunId, probeStepRun)

    const probeConfig = probe === PLAN_PROGRESS ? undefined : loadProbes(repoDir)[probe]
    const outcome = runProbe(probe, probeConfig, repoDir)
    lastProbeOutcome = outcome
    lastVerify = outcome.passed ? 'pass' : 'fail'

    const observation = newObservation(
      flowRunId,
      probe,
      'measured',
      `step:${probe}`,
      { output: outcome.observation.output, at: now() },
    )
    store.appendObservation(pid, oid, observation)

    probeStepRun.status = (outcome.passed ? 'completed' : 'failed') as StepRun['status']
    probeStepRun.output = outcome.result as unknown as Record<string, unknown>
    probeStepRun.completedAt = now()
    store.writeStepRun(pid, oid, flowRunId, probeStepRun)

    // ---- re-read plan progress (LM may have ticked boxes) ----
    try {
      progress = parsePlanProgress(fs.readFileSync(planAbs, 'utf8'))
    } catch {
      progress = { done: 0, total: 0, next: undefined, complete: false }
    }
    if (progress.complete) {
      const required = requiredProbesForRigor(policy.dials?.rigor?.value)
      const registry = loadProbes(repoDir)
      let allRequiredPassed = true
      for (const name of required) {
        const cfg = registry[name]
        if (!cfg) continue
        const reqOutcome = runProbe(name, cfg, repoDir)
        store.appendObservation(
          pid,
          oid,
          newObservation(flowRunId, name, 'measured', `step:required:${name}`, {
            output: reqOutcome.observation.output,
            at: now(),
          }),
        )
        store.appendEvent({
          kind: 'probe.required',
          project: pid,
          objective: oid,
          flowRun: flowRunId,
          step: name,
          passed: reqOutcome.passed,
          at: now(),
        })
        if (!reqOutcome.passed) {
          allRequiredPassed = false
          store.appendDecision(
            pid,
            oid,
            newDecision(flowRunId, 'retry', `required probe ${name} failed (rigor)`, 'agent'),
          )
        }
      }
      requiredProbeFailed = !allRequiredPassed
      completed = allRequiredPassed
    } else {
      requiredProbeFailed = false
    }

    // A4/T4: switch to a fresh session when a continuation exceeds context threshold.
    if (!completed && sessionId) {
      const profile = loadModels(store.root).find((m) => m.id === currentModel)
      const contextWindow = profile?.contextWindow
      const tokens = lastLmResult?.tokens ?? 0
      if (
        contextWindow !== undefined &&
        contextWindow > 0 &&
        tokens >= (contextWindow * DEFAULT_CONTEXT_THRESHOLD_PERCENT) / 100
      ) {
        store.appendDecision(
          pid,
          oid,
          newDecision(
            flowRunId,
            'degrade',
            `context threshold ${DEFAULT_CONTEXT_THRESHOLD_PERCENT}% reached on ${currentModel} (${tokens}/${contextWindow} tokens); next iteration fresh`,
            'agent',
          ),
        )
        sessionId = undefined
        const refreshed = store.readObjective(pid, oid)
        if (refreshed) {
          store.writeObjective(pid, {
            ...refreshed,
            sessionId: undefined,
            updated: now(),
          })
        }
      }
    }
  }

  flowRun.status = completed ? 'completed' : 'failed'
  flowRun.completedAt = now()
  store.writeFlowRun(pid, oid, flowRun)

  // ---- acceptance -> objective status ----
  const observations = store.listObservations(pid, oid)
  const evaluation = evaluateAcceptance(objective.acceptance, observations)
  const status =
    guardViolated || requiredProbeFailed ? 'failed' : objectiveStatus(evaluation)

  // write report
  const objectiveDir = store.objectiveDir(pid, oid)
  const planProgress: PlanProgressSummary | undefined = (() => {
    try {
      const p = parsePlanProgress(fs.readFileSync(planAbs, 'utf8'))
      return { done: p.done, total: p.total, next: p.next, complete: p.complete }
    } catch {
      return undefined
    }
  })()
  const sameProbeObservations = lastProbeOutcome
    ? observations.filter((o) => o.probe === lastProbeOutcome!.name)
    : []
  const probes: ProbeSummary[] = lastProbeOutcome
    ? [
        {
          probe: lastProbeOutcome.name,
          passed: lastProbeOutcome.passed,
          value: lastProbeOutcome.observation.output,
          ...(sameProbeObservations.length > 1
            ? { before: sameProbeObservations[0].output }
            : {}),
        },
      ]
    : []
  const usageEntries = store.listUsage(pid, oid)
  const usage = {
    tokens: usageEntries.reduce((sum, u) => sum + (u.tokens ?? 0), 0),
    seconds: usageEntries.reduce((sum, u) => sum + (u.seconds ?? 0), 0),
    usd: usageEntries.reduce((sum, u) => sum + (u.usd ?? 0), 0),
    ...(objective.budget.maxTokens !== undefined ? { maxTokens: objective.budget.maxTokens } : {}),
    ...(objective.budget.maxUsd !== undefined ? { maxUsd: objective.budget.maxUsd } : {}),
    ...(objective.budget.maxWallclockSec !== undefined
      ? { maxWallclockSec: objective.budget.maxWallclockSec }
      : {}),
  }
  const artifacts = store.listArtifacts(pid, oid).map((a) => ({
    kind: a.kind,
    path: a.path,
    durable: a.durable,
    keep: a.keep,
  }))
  writeReport(objectiveDir, {
    objectiveId: oid,
    status,
    model,
    session: sessionId,
    durationMs: flowRun.completedAt && flowRun.startedAt
      ? Date.parse(flowRun.completedAt) - Date.parse(flowRun.startedAt)
      : undefined,
    planProgress,
    probes,
    diffstat: gitDiffStat(repoDir),
    usage,
    artifacts,
  })

  // record a decision for the outcome
  store.appendDecision(pid, oid, {
    ...newDecision(
      flowRunId,
      status === 'achieved' ? 'replan' : 'retry',
      `continue-plan-loop finished ${status} after ${iterations} iteration(s)` +
        (lmError ? ` (lm error: ${lmError})` : ''),
      'agent',
    ),
  })

  store.writeObjective(pid, {
    ...objective,
    sessionId,
    status,
    updated: now(),
  })

  return { status, flowRunId, iterations, attempt: totalAttempts }
}
