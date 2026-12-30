/*
supervise.ts — progress/failure detectors and bounded supervision rules.

Pure detectors operate on per-iteration points; `decideSupervision` maps a
detected problem to a bounded action sequence
(retry -> replan -> backtrack -> degrade -> stop) using existing Decision
counts. `recordSupervisionDecision` persists the decision evidence.
*/

import { type FileStore } from './store.js'
import {
  type Decision,
  type FlowRun,
  type Objective,
  newDecision,
  newObservation,
  newFlowRun,
  now,
} from './types.js'
import { runFlow } from './flow.js'
import { builtinPromptFlow } from './flows.js'
import { loadProbes, PLAN_PROGRESS, runProbe } from './probes.js'
import { writeReport, type ProbeSummary } from './reports.js'
import { gitDiffStat } from './git.js'
import { compileControlModel, snapshotPolicy } from './policy.js'
import { clampAutonomy } from './contracts.js'
import { buildTrajectorySummary, type TrajectorySummary } from './trajectory.js'

export type SupervisionAction =
  | 'continue'
  | 'retry'
  | 'replan'
  | 'backtrack'
  | 'degrade'
  | 'stop'

export interface SupervisionPoint {
  iteration: number
  planDone: number
  planTotal: number
  probePassed?: boolean
  failureKey?: string
}

export interface SupervisionBounds {
  maxRetries: number
  maxReplans: number
  maxBacktracks: number
  maxDegrades: number
  repeatFailureThreshold: number
  noProgressWindow: number
}

export const DEFAULT_SUPERVISION_BOUNDS: SupervisionBounds = {
  maxRetries: 1,
  maxReplans: 1,
  maxBacktracks: 1,
  maxDegrades: 1,
  repeatFailureThreshold: 3,
  noProgressWindow: 2,
}

export interface SupervisionInput {
  points: SupervisionPoint[]
  decisions: Array<{ type: string }>
  bounds?: Partial<SupervisionBounds>
}

export interface SupervisionCounts {
  retries: number
  replans: number
  backtracks: number
  degrades: number
}

export interface SupervisionDecision {
  action: SupervisionAction
  reason: string
  counts: SupervisionCounts
  noProgress: boolean
  repeatFailure: boolean
}

export function detectNoProgress(
  points: SupervisionPoint[],
  window = DEFAULT_SUPERVISION_BOUNDS.noProgressWindow,
): boolean {
  if (points.length < window || window < 2) return false
  const tail = points.slice(-window)
  const first = tail[0]
  return tail.every(
    (p) =>
      p.planDone === first.planDone &&
      p.planTotal === first.planTotal &&
      p.probePassed === first.probePassed,
  )
}

export function detectRepeatFailure(
  points: SupervisionPoint[],
  threshold = DEFAULT_SUPERVISION_BOUNDS.repeatFailureThreshold,
): { repeated: boolean; key?: string; count: number } {
  const counts = new Map<string, number>()
  for (const point of points) {
    if (!point.failureKey) continue
    counts.set(point.failureKey, (counts.get(point.failureKey) ?? 0) + 1)
  }
  let topKey: string | undefined
  let topCount = 0
  for (const [key, count] of counts) {
    if (count > topCount) {
      topKey = key
      topCount = count
    }
  }
  return {
    repeated: topCount >= threshold,
    ...(topKey ? { key: topKey } : {}),
    count: topCount,
  }
}

function countDecisions(decisions: Array<{ type: string }>): SupervisionCounts {
  return {
    retries: decisions.filter((d) => d.type === 'retry').length,
    replans: decisions.filter((d) => d.type === 'replan').length,
    backtracks: decisions.filter((d) => d.type === 'backtrack').length,
    degrades: decisions.filter((d) => d.type === 'degrade').length,
  }
}

export function decideSupervision(input: SupervisionInput): SupervisionDecision {
  const bounds: SupervisionBounds = {
    ...DEFAULT_SUPERVISION_BOUNDS,
    ...input.bounds,
  }
  const counts = countDecisions(input.decisions)
  const noProgress = detectNoProgress(input.points, bounds.noProgressWindow)
  const repeat = detectRepeatFailure(input.points, bounds.repeatFailureThreshold)
  const base = { counts, noProgress, repeatFailure: repeat.repeated }

  if (!noProgress && !repeat.repeated) {
    return { ...base, action: 'continue', reason: 'progress healthy' }
  }

  const trigger = repeat.repeated
    ? `repeat failure ${repeat.key} x${repeat.count}`
    : `no progress in last ${bounds.noProgressWindow} point(s)`

  if (counts.retries < bounds.maxRetries) {
    return { ...base, action: 'retry', reason: `${trigger}; retry (${counts.retries + 1}/${bounds.maxRetries})` }
  }
  if (counts.replans < bounds.maxReplans) {
    return { ...base, action: 'replan', reason: `${trigger}; replan (${counts.replans + 1}/${bounds.maxReplans})` }
  }
  if (counts.backtracks < bounds.maxBacktracks) {
    return { ...base, action: 'backtrack', reason: `${trigger}; backtrack (${counts.backtracks + 1}/${bounds.maxBacktracks})` }
  }
  if (counts.degrades < bounds.maxDegrades) {
    return { ...base, action: 'degrade', reason: `${trigger}; degrade (${counts.degrades + 1}/${bounds.maxDegrades})` }
  }
  return { ...base, action: 'stop', reason: `${trigger}; supervision bounds exhausted` }
}

export function decisionTypeForAction(
  action: SupervisionAction,
): Decision['type'] | undefined {
  switch (action) {
    case 'retry':
    case 'replan':
    case 'backtrack':
    case 'degrade':
      return action
    case 'stop':
      return 'escalate'
    default:
      return undefined
  }
}

export function recordSupervisionDecision(
  store: FileStore,
  pid: string,
  oid: string,
  flowRunId: string | undefined,
  decision: SupervisionDecision,
): Decision | undefined {
  const type = decisionTypeForAction(decision.action)
  if (!type) return undefined
  const recorded = newDecision(
    flowRunId,
    type,
    `supervision ${decision.action}: ${decision.reason}`,
    'agent',
    { before: { action: decision.action }, after: { counts: decision.counts } },
  )
  store.appendDecision(pid, oid, recorded)
  return recorded
}

export interface SuperviseOptions {
  probes?: string[]
  prompt?: string
  maxReplans?: number
  binary?: string
  extraArgs?: string[]
  timeoutMs?: number
  signal?: AbortSignal
}

export interface SuperviseResult {
  status: 'achieved' | 'failed'
  flowRunId: string
  baselinePassed: boolean
  finalPassed: boolean
  replans: number
  summary: TrajectorySummary
}

export async function superviseObjective(
  store: FileStore,
  pid: string,
  oid: string,
  objective: Objective,
  options: SuperviseOptions = {},
): Promise<SuperviseResult> {
  const project = store.readProject(pid)
  const repoDir = project?.repoPath ?? pid
  const flowRunId = `supervise-${Date.now()}`
  const policy = snapshotPolicy(
    compileControlModel(
      `run-${flowRunId}`,
      'run-policy',
      clampAutonomy(objective.autonomy, project?.maxAutonomy),
      objective.autonomyPreset,
    ),
  )
  const flowRun: FlowRun = {
    ...newFlowRun(oid, 'supervise', flowRunId),
    status: 'running',
    policy,
    startedAt: now(),
  }
  store.writeFlowRun(pid, oid, flowRun)

  const probeNames =
    options.probes && options.probes.length > 0
      ? options.probes
      : objective.acceptance.length > 0
        ? objective.acceptance.map((a) => a.probe)
        : [PLAN_PROGRESS]
  const registry = loadProbes(repoDir)
  let lastResults: ProbeSummary[] = []

  const evaluateBaseline = (): boolean => {
    let allPassed = true
    const results: ProbeSummary[] = []
    for (const name of probeNames) {
      const config = name === PLAN_PROGRESS ? undefined : registry[name]
      const outcome = runProbe(name, config, repoDir)
      store.appendObservation(
        pid,
        oid,
        newObservation(flowRunId, name, 'measured', `supervise:${name}`, {
          output: outcome.observation.output,
          at: now(),
        }),
      )
      results.push({ probe: name, passed: outcome.passed, value: outcome.observation.output })
      if (!outcome.passed) allPassed = false
    }
    lastResults = results
    return allPassed
  }

  const baselinePassed = evaluateBaseline()
  let finalPassed = baselinePassed
  let replans = 0
  const prompt = options.prompt ?? objective.prompt
  const maxReplans = options.maxReplans ?? 1

  if (!baselinePassed && prompt && maxReplans > 0) {
    store.appendDecision(
      pid,
      oid,
      newDecision(
        flowRunId,
        'replan',
        'supervise baseline failed; running contracted LM replan',
        'agent',
        { before: { baselinePassed: false }, after: { prompt } },
      ),
    )
    const lmFlow = builtinPromptFlow(prompt)
    if (options.binary) lmFlow.steps[0].config.binary = options.binary
    if (options.extraArgs) lmFlow.steps[0].config.extraArgs = options.extraArgs
    if (options.timeoutMs) lmFlow.steps[0].config.timeoutMs = options.timeoutMs
    await runFlow(store, pid, oid, lmFlow)
    replans++
    finalPassed = evaluateBaseline()
  }

  if (!finalPassed) {
    store.appendDecision(
      pid,
      oid,
      newDecision(
        flowRunId,
        'escalate',
        replans > 0
          ? 'supervise baseline still failing after replan'
          : 'supervise baseline failed (no replan prompt)',
        'agent',
      ),
    )
  }

  const status = finalPassed ? 'achieved' : 'failed'
  flowRun.status = finalPassed ? 'completed' : 'failed'
  flowRun.completedAt = now()
  store.writeFlowRun(pid, oid, flowRun)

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
  writeReport(store.objectiveDir(pid, oid), {
    objectiveId: oid,
    status,
    probes: lastResults,
    diffstat: gitDiffStat(repoDir),
    usage,
    artifacts,
  })

  store.writeObjective(pid, { ...objective, status, updated: now() })

  return {
    status,
    flowRunId,
    baselinePassed,
    finalPassed,
    replans,
    summary: buildTrajectorySummary(store, pid, oid),
  }
}
