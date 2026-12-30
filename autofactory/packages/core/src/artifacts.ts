/*
artifacts.ts — artifact registry, durable/scratch paths, curation and retention.

Durable artifacts live under the project's configured `artifacts.dir` (default
`artifacts/` in the repo); scratch artifacts stay under the objective's
`scratch/` data directory. Video recordings are never durable (never committed)
and retention uses the project's `artifacts.retentionDays`.
*/

import * as path from 'node:path'
import { type FileStore } from './store.js'
import { newArtifact, type Artifact, type Project } from './types.js'
import { isPathInside } from './preflight.js'

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'])

export function isVideoArtifact(kind: Artifact['kind'], filePath: string): boolean {
  if (kind === 'recording') return true
  return VIDEO_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

export function resolveArtifactPath(
  project: Project,
  store: FileStore,
  pid: string,
  oid: string,
  fileName: string,
  durable: boolean,
): string {
  if (path.isAbsolute(fileName)) return fileName
  if (durable) {
    return path.join(project.repoPath, project.artifacts?.dir ?? 'artifacts', fileName)
  }
  return path.join(store.objectiveDir(pid, oid), 'scratch', fileName)
}

export interface RegisterArtifactInput {
  kind: Artifact['kind']
  fileName: string
  durable?: boolean
  keep?: boolean
  flowRunId?: string
  mime?: string
  sizeBytes?: number
}

export interface RegisteredArtifact {
  artifact: Artifact
  absolutePath: string
}

export function registerArtifact(
  store: FileStore,
  pid: string,
  oid: string,
  input: RegisterArtifactInput,
): RegisteredArtifact {
  const project = store.readProject(pid)
  if (!project) throw new Error(`project ${pid} not found`)
  const durable = input.durable === true
  if (isVideoArtifact(input.kind, input.fileName) && durable) {
    throw new Error('video artifacts must stay scratch: durable=false (never committed)')
  }
  const absolutePath = resolveArtifactPath(
    project,
    store,
    pid,
    oid,
    input.fileName,
    durable,
  )
  const baseDir = durable
    ? path.join(project.repoPath, project.artifacts?.dir ?? 'artifacts')
    : path.join(store.objectiveDir(pid, oid), 'scratch')
  if (!isPathInside(baseDir, absolutePath)) {
    throw new Error(
      `artifact path escapes ${durable ? 'durable artifact dir' : 'objective scratch dir'}: ${input.fileName}`,
    )
  }
  const retentionDays = project.artifacts?.retentionDays
  const retentionUntil =
    retentionDays && retentionDays > 0
      ? new Date(Date.now() + retentionDays * 86_400_000).toISOString()
      : undefined
  const existingIds = new Set(store.listArtifacts(pid, oid).map((a) => a.id))
  let id = `art-${Date.now()}`
  let suffix = 1
  while (existingIds.has(id)) id = `art-${Date.now()}-${suffix++}`
  const artifact = newArtifact(input.flowRunId, input.kind, absolutePath, {
    id,
    durable,
    keep: input.keep !== false,
    ...(input.mime ? { mime: input.mime } : {}),
    ...(input.sizeBytes !== undefined ? { sizeBytes: input.sizeBytes } : {}),
    ...(retentionUntil ? { retentionUntil } : {}),
  })
  store.appendArtifact(pid, oid, artifact)
  return { artifact, absolutePath }
}

export function curateArtifact(
  store: FileStore,
  pid: string,
  oid: string,
  id: string,
  keep: boolean,
): Artifact | undefined {
  return store.updateArtifact(pid, oid, id, { keep })
}

export function pruneArtifacts(
  store: FileStore,
  pid: string,
  oid: string,
  nowMs = Date.now(),
): string[] {
  const artifacts = store.listArtifacts(pid, oid)
  const removed: string[] = []
  const kept: Artifact[] = []
  for (const artifact of artifacts) {
    const expired = artifact.retentionUntil
      ? Date.parse(artifact.retentionUntil) <= nowMs
      : false
    if (artifact.keep === false || expired) {
      removed.push(artifact.id)
    } else {
      kept.push(artifact)
    }
  }
  if (removed.length > 0) store.replaceArtifacts(pid, oid, kept)
  return removed
}
