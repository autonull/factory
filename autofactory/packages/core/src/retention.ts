/*
retention.ts — bounded cleanup of old flow runs, output logs and scratch files.

Never removes active objective state, durable artifacts under the repo, or
the JSONL audit logs (observations/decisions/proposals/etc.).
*/

import * as fs from 'node:fs'
import * as path from 'node:path'
import { type FileStore } from './store.js'

export interface CleanupOptions {
  keepRuns?: number
  keepLogs?: number
  keepScratchDays?: number
  nowMs?: number
  includeActive?: boolean
}

export interface CleanupResult {
  skipped: boolean
  reason?: string
  removedRuns: string[]
  removedLogs: string[]
  removedScratch: string[]
}

const emptyResult = (): CleanupResult => ({
  skipped: false,
  removedRuns: [],
  removedLogs: [],
  removedScratch: [],
})

export function cleanupObjective(
  store: FileStore,
  pid: string,
  oid: string,
  options: CleanupOptions = {},
): CleanupResult {
  const objective = store.readObjective(pid, oid)
  if (!objective) throw new Error(`objective ${oid} not found`)
  if (objective.status === 'active' && !options.includeActive) {
    return { ...emptyResult(), skipped: true, reason: 'objective is active' }
  }

  const result = emptyResult()
  const keepRuns = options.keepRuns ?? 5
  const keepLogs = options.keepLogs ?? 10
  const keepScratchDays = options.keepScratchDays ?? 7
  const nowMs = options.nowMs ?? Date.now()

  const runs = store
    .listFlowRuns(pid, oid)
    .slice()
    .sort((a, b) =>
      String(b.startedAt ?? b.id).localeCompare(String(a.startedAt ?? a.id)),
    )
  for (const run of runs.slice(keepRuns)) {
    if (run.status === 'running' || run.status === 'paused') continue
    const runDir = path.join(store.flowRunsDir(pid, oid), run.id)
    try {
      fs.rmSync(runDir, { recursive: true, force: true })
      result.removedRuns.push(run.id)
    } catch {
      // best effort
    }
  }

  const outputDir = path.join(store.objectiveDir(pid, oid), 'output')
  try {
    const logs = fs
      .readdirSync(outputDir)
      .filter((name) => name.endsWith('.log'))
      .map((name) => {
        const filePath = path.join(outputDir, name)
        return { name, filePath, mtimeMs: fs.statSync(filePath).mtimeMs }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
    for (const log of logs.slice(keepLogs)) {
      fs.rmSync(log.filePath, { force: true })
      result.removedLogs.push(log.name)
    }
  } catch {
    // no output dir
  }

  const scratchDir = path.join(store.objectiveDir(pid, oid), 'scratch')
  try {
    const maxAgeMs = keepScratchDays * 86_400_000
    for (const name of fs.readdirSync(scratchDir)) {
      const filePath = path.join(scratchDir, name)
      const stat = fs.statSync(filePath)
      if (!stat.isFile()) continue
      if (nowMs - stat.mtimeMs > maxAgeMs) {
        fs.rmSync(filePath, { force: true })
        result.removedScratch.push(name)
      }
    }
  } catch {
    // no scratch dir
  }

  return result
}

export function cleanupProject(
  store: FileStore,
  pid: string,
  options: CleanupOptions = {},
): { objectives: Record<string, CleanupResult>; removedRuns: number; removedLogs: number; removedScratch: number } {
  const objectives: Record<string, CleanupResult> = {}
  let removedRuns = 0
  let removedLogs = 0
  let removedScratch = 0
  for (const objective of store.listObjectives(pid)) {
    const result = cleanupObjective(store, pid, objective.id, options)
    objectives[objective.id] = result
    removedRuns += result.removedRuns.length
    removedLogs += result.removedLogs.length
    removedScratch += result.removedScratch.length
  }
  return { objectives, removedRuns, removedLogs, removedScratch }
}

export function cleanupAll(
  store: FileStore,
  options: CleanupOptions = {},
): { projects: Record<string, ReturnType<typeof cleanupProject>>; removedRuns: number; removedLogs: number; removedScratch: number } {
  const projects: Record<string, ReturnType<typeof cleanupProject>> = {}
  let removedRuns = 0
  let removedLogs = 0
  let removedScratch = 0
  for (const project of store.listProjects()) {
    const result = cleanupProject(store, project.id, options)
    projects[project.id] = result
    removedRuns += result.removedRuns
    removedLogs += result.removedLogs
    removedScratch += result.removedScratch
  }
  return { projects, removedRuns, removedLogs, removedScratch }
}
