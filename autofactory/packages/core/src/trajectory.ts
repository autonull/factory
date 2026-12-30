/*
trajectory.ts — deterministic trajectory summary for an objective.

Aggregates flow runs, step runs, observations, decisions, usage, proposals,
artifacts and feedback so a human or supervisor can inspect what happened
without reading raw JSONL logs.
*/

import { type FileStore } from './store.js'
import { now } from './types.js'

export interface TrajectoryStepCounts {
  total: number
  completed: number
  failed: number
  pending: number
  running: number
}

export interface TrajectoryRunSummary {
  id: string
  flowDefId: string
  status: string
  startedAt?: string
  completedAt?: string
  durationMs?: number
  cursor?: string
  steps: TrajectoryStepCounts
}

export interface TrajectorySummary {
  projectId: string
  objectiveId: string
  status: string
  generatedAt: string
  attempts: number
  runs: TrajectoryRunSummary[]
  observations: {
    total: number
    byProbe: Record<string, number>
    latestByProbe: Record<string, unknown>
  }
  decisions: {
    total: number
    byType: Record<string, number>
    recent: Array<{ type: string; reason: string; actor: string; at: string }>
  }
  usage: {
    tokens: number
    seconds: number
    usd: number
  }
  proposals: {
    total: number
    pending: number
    accepted: number
    rejected: number
  }
  artifacts: {
    total: number
    durable: number
    scratch: number
  }
  feedback: {
    total: number
    voluntary: number
    implicit: number
  }
}

export function buildTrajectorySummary(
  store: FileStore,
  pid: string,
  oid: string,
): TrajectorySummary {
  const objective = store.readObjective(pid, oid)
  const runs = store.listFlowRuns(pid, oid)
  let attempts = 0
  const runSummaries: TrajectoryRunSummary[] = []

  for (const run of runs) {
    const steps = store.listStepRuns(pid, oid, run.id)
    const counts: TrajectoryStepCounts = {
      total: steps.length,
      completed: steps.filter((s) => s.status === 'completed').length,
      failed: steps.filter((s) => s.status === 'failed').length,
      pending: steps.filter((s) => s.status === 'pending').length,
      running: steps.filter((s) => s.status === 'running').length,
    }
    attempts += steps.filter((s) => s.type === 'lm').length
    runSummaries.push({
      id: run.id,
      flowDefId: run.flowDefId,
      status: run.status,
      ...(run.startedAt ? { startedAt: run.startedAt } : {}),
      ...(run.completedAt ? { completedAt: run.completedAt } : {}),
      ...(run.startedAt && run.completedAt
        ? { durationMs: Date.parse(run.completedAt) - Date.parse(run.startedAt) }
        : {}),
      ...(run.cursor ? { cursor: run.cursor } : {}),
      steps: counts,
    })
  }

  const observations = store.listObservations(pid, oid)
  const observationsByProbe: Record<string, number> = {}
  const latestByProbe: Record<string, unknown> = {}
  for (const obs of observations) {
    observationsByProbe[obs.probe] = (observationsByProbe[obs.probe] ?? 0) + 1
    latestByProbe[obs.probe] = obs.output
  }

  const decisions = store.listDecisions(pid, oid)
  const decisionsByType: Record<string, number> = {}
  for (const decision of decisions) {
    decisionsByType[decision.type] = (decisionsByType[decision.type] ?? 0) + 1
  }

  const usageEntries = store.listUsage(pid, oid)
  const usage = {
    tokens: usageEntries.reduce((sum, u) => sum + (u.tokens ?? 0), 0),
    seconds: usageEntries.reduce((sum, u) => sum + (u.seconds ?? 0), 0),
    usd: usageEntries.reduce((sum, u) => sum + (u.usd ?? 0), 0),
  }

  const proposals = store.listProposals(pid, oid)
  const artifacts = store.listArtifacts(pid, oid)
  const feedback = store.listFeedback(pid, oid)

  return {
    projectId: pid,
    objectiveId: oid,
    status: objective?.status ?? 'unknown',
    generatedAt: now(),
    attempts,
    runs: runSummaries,
    observations: {
      total: observations.length,
      byProbe: observationsByProbe,
      latestByProbe,
    },
    decisions: {
      total: decisions.length,
      byType: decisionsByType,
      recent: decisions.slice(-10).reverse().map((d) => ({
        type: d.type,
        reason: d.reason,
        actor: d.actor,
        at: d.at,
      })),
    },
    usage,
    proposals: {
      total: proposals.length,
      pending: proposals.filter((p) => p.status === 'pending').length,
      accepted: proposals.filter((p) => p.status === 'accepted').length,
      rejected: proposals.filter((p) => p.status === 'rejected').length,
    },
    artifacts: {
      total: artifacts.length,
      durable: artifacts.filter((a) => a.durable).length,
      scratch: artifacts.filter((a) => !a.durable).length,
    },
    feedback: {
      total: feedback.length,
      voluntary: feedback.filter((f) => f.kind === 'voluntary').length,
      implicit: feedback.filter((f) => f.kind === 'implicit').length,
    },
  }
}
