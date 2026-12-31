/*
preflight.ts — read-only environment checks before running the factory.

Checks git, optional repo git state, opencode binary, writable data dir,
free disk space, and artifact path guards (durable artifact dir must stay
inside the repo; video artifacts never durable).
*/

import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { isCooling, loadModels, nextModel } from './models.js'

export interface PreflightCheck {
  name: string
  ok: boolean
  detail: string
}

export interface PreflightOptions {
  repoPath?: string
  dataDir?: string
  artifactDir?: string
  binary?: string
  minFreeBytes?: number
}

export interface PreflightResult {
  ok: boolean
  checks: PreflightCheck[]
}

export function isPathInside(parent: string, candidate: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(candidate))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

export function isSafeArtifactPath(repoPath: string, artifactPath: string): boolean {
  return isPathInside(repoPath, path.resolve(repoPath, artifactPath))
}

export function runPreflight(options: PreflightOptions = {}): PreflightResult {
  const checks: PreflightCheck[] = []

  const gitVersion = cp.spawnSync('git', ['--version'], { encoding: 'utf8' })
  checks.push({
    name: 'git',
    ok: gitVersion.status === 0,
    detail:
      gitVersion.status === 0
        ? (gitVersion.stdout || '').trim()
        : (gitVersion.error?.message || gitVersion.stderr || 'git unavailable').trim(),
  })

  if (options.repoPath) {
    const repoCheck = cp.spawnSync(
      'git',
      ['-C', options.repoPath, 'rev-parse', '--is-inside-work-tree'],
      { encoding: 'utf8' },
    )
    checks.push({
      name: 'gitRepo',
      ok: repoCheck.status === 0 && (repoCheck.stdout || '').trim() === 'true',
      detail:
        repoCheck.status === 0
          ? options.repoPath
          : (repoCheck.error?.message || repoCheck.stderr || 'not a git repo').trim(),
    })
  }

  const binary =
    options.binary ?? process.env.AUTOFACTORY_OPENCODE_BIN ?? 'opencode'
  const binaryCheck = cp.spawnSync(binary, ['--version'], {
    encoding: 'utf8',
    timeout: 5000,
  })
  checks.push({
    name: 'opencode',
    ok: binaryCheck.status === 0,
    detail:
      binaryCheck.status === 0
        ? binary
        : (binaryCheck.error?.message ||
            binaryCheck.stderr ||
            `${binary} exited ${binaryCheck.status}`).trim(),
  })

  if (options.dataDir) {
    let writable = false
    let detail = options.dataDir
    try {
      fs.mkdirSync(options.dataDir, { recursive: true })
      const probe = path.join(
        options.dataDir,
        `.preflight-${process.pid}-${Date.now()}`,
      )
      fs.writeFileSync(probe, 'ok', 'utf8')
      fs.unlinkSync(probe)
      writable = true
    } catch (err) {
      detail = err instanceof Error ? err.message : String(err)
    }
    checks.push({ name: 'dataDirWritable', ok: writable, detail })

    let diskOk = false
    let diskDetail = 'disk space unavailable'
    try {
      const minFree = options.minFreeBytes ?? 1024 * 1024
      const stats = fs.statfsSync(options.dataDir)
      const freeBytes = Number(stats.bavail) * Number(stats.bsize)
      diskOk = freeBytes >= minFree
      diskDetail = `${freeBytes} bytes free (min ${minFree})`
    } catch (err) {
      diskDetail = err instanceof Error ? err.message : String(err)
    }
    checks.push({ name: 'diskSpace', ok: diskOk, detail: diskDetail })
    const models = loadModels(options.dataDir)
    const enabledCount = models.filter((m) => m.enabled !== false).length
    const coolingCount = models.filter((m) => isCooling(m)).length
    const nonCoolingEnabled = models.filter((m) => m.enabled !== false && !isCooling(m)).length
    const nextAvailable = nextModel(models)?.id ?? 'none'
    const modelReadinessOk = true
    let modelReadinessDetail = `models: ${models.length} configured, ${enabledCount} enabled, ${coolingCount} cooling, next available: ${nextAvailable}`
    if (nonCoolingEnabled < 2) {
      modelReadinessDetail += ` ⚠️ only ${nonCoolingEnabled} enabled non-cooling model(s); no fallback available`
    }
    // Check for missing contextWindow on enabled models (fresh-switch inert)
    const missingContextWindow = models.filter((m) => m.enabled !== false && !m.contextWindow)
    if (missingContextWindow.length > 0) {
      const names = missingContextWindow.map((m) => m.id).join(', ')
      modelReadinessDetail += ` ⚠️ ${missingContextWindow.length} enabled model(s) lack contextWindow (fresh-switch inert): ${names}`
    }
    checks.push({
      name: 'modelReadiness',
      ok: modelReadinessOk,
      detail: modelReadinessDetail,
    })
  }

  if (options.artifactDir && options.repoPath) {
    const safe = isSafeArtifactPath(options.repoPath, options.artifactDir)
    checks.push({
      name: 'artifactPathGuard',
      ok: safe,
      detail: safe
        ? path.resolve(options.repoPath, options.artifactDir)
        : `artifact dir escapes repo: ${options.artifactDir}`,
    })
  }

  return { ok: checks.every((c) => c.ok), checks }
}
