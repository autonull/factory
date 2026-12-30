/*
experiments.ts — isolated branch/worktree experiments with probe comparison.

Creates an isolated git worktree for a candidate change, runs probes on the
base and candidate trees, decides keep/discard from the comparison, and
records branch Decision evidence. Single-threaded and bounded; callers remove
the worktree after deciding.
*/

import * as cp from 'node:child_process'
import { type FileStore } from './store.js'
import { newDecision, type Decision } from './types.js'
import { loadProbes, PLAN_PROGRESS, runProbe } from './probes.js'

export interface ExperimentDecision {
  action: 'keep' | 'discard'
  reason: string
  basePassed: number
  candidatePassed: number
  total: number
}

export function compareExperimentProbes(
  base: Record<string, boolean>,
  candidate: Record<string, boolean>,
): ExperimentDecision {
  const keys = [...new Set([...Object.keys(base), ...Object.keys(candidate)])]
  const basePassed = keys.filter((k) => base[k]).length
  const candidatePassed = keys.filter((k) => candidate[k]).length
  const total = keys.length
  if (total === 0) {
    return { action: 'discard', reason: 'no probes compared', basePassed, candidatePassed, total }
  }
  if (candidatePassed === total && basePassed < total) {
    return { action: 'keep', reason: 'candidate passes all probes', basePassed, candidatePassed, total }
  }
  if (candidatePassed > basePassed) {
    return { action: 'keep', reason: `candidate improves probes (${basePassed} -> ${candidatePassed})`, basePassed, candidatePassed, total }
  }
  return {
    action: 'discard',
    reason: `candidate did not improve probes (${basePassed} -> ${candidatePassed})`,
    basePassed,
    candidatePassed,
    total,
  }
}

export function recordExperimentDecision(
  store: FileStore,
  pid: string,
  oid: string,
  flowRunId: string | undefined,
  decision: ExperimentDecision,
): Decision {
  const recorded = newDecision(
    flowRunId,
    'branch',
    `experiment ${decision.action}: ${decision.reason}`,
    'agent',
    {
      before: { basePassed: decision.basePassed, total: decision.total },
      after: { candidatePassed: decision.candidatePassed, total: decision.total },
    },
  )
  store.appendDecision(pid, oid, recorded)
  return recorded
}

export interface WorktreeResult {
  ok: boolean
  path: string
  branch: string
  error?: string
}

export function createExperimentWorktree(
  repoDir: string,
  worktreePath: string,
  branch: string,
): WorktreeResult {
  const result = cp.spawnSync(
    'git',
    ['worktree', 'add', '-b', branch, worktreePath, 'HEAD'],
    { cwd: repoDir, encoding: 'utf8' },
  )
  if (result.status !== 0) {
    return {
      ok: false,
      path: worktreePath,
      branch,
      error: (result.stderr || result.stdout || `exit ${result.status}`).trim(),
    }
  }
  return { ok: true, path: worktreePath, branch }
}

export function removeExperimentWorktree(repoDir: string, worktreePath: string): boolean {
  const result = cp.spawnSync(
    'git',
    ['worktree', 'remove', '--force', worktreePath],
    { cwd: repoDir, encoding: 'utf8' },
  )
  cp.spawnSync('git', ['worktree', 'prune'], { cwd: repoDir, encoding: 'utf8' })
  return result.status === 0
}

export function runExperimentProbes(
  probeNames: string[],
  repoDir: string,
): Record<string, boolean> {
  const registry = loadProbes(repoDir)
  const out: Record<string, boolean> = {}
  for (const name of probeNames) {
    const config = name === PLAN_PROGRESS ? undefined : registry[name]
    out[name] = runProbe(name, config, repoDir).passed
  }
  return out
}
