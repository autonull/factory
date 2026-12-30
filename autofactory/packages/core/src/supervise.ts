/*
supervise.ts — progress/failure detectors and bounded supervision rules.

Pure detectors operate on per-iteration points; `decideSupervision` maps a
detected problem to a bounded action sequence
(retry -> replan -> backtrack -> degrade -> stop) using existing Decision
counts. `recordSupervisionDecision` persists the decision evidence.
*/

import { type FileStore } from './store.js'
import { newDecision, type Decision } from './types.js'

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
