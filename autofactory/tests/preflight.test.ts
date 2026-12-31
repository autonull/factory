import { describe, it, expect, afterAll } from 'vitest'
import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import {
  runPreflight,
  isPathInside,
  isSafeArtifactPath,
} from '../packages/core/src/preflight.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-preflight-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function makeRepo(name: string): string {
  const repo = path.join(root, name)
  fs.mkdirSync(repo, { recursive: true })
  cp.spawnSync('git', ['init'], { cwd: repo, encoding: 'utf8' })
  return repo
}

function makeStub(name: string, exitCode = 0): string {
  const stub = path.join(root, name)
  fs.writeFileSync(stub, `#!/bin/sh\nexit ${exitCode}\n`, 'utf8')
  fs.chmodSync(stub, 0o755)
  return stub
}

describe('artifact path guards', () => {
  it('allows paths inside the repo and rejects escapes', () => {
    expect(isPathInside('/repo', '/repo/artifacts/a.png')).toBe(true)
    expect(isPathInside('/repo', '/repo')).toBe(true)
    expect(isPathInside('/repo', '/other/a.png')).toBe(false)
    expect(isPathInside('/repo', '/repo/../escape.png')).toBe(false)
    expect(isSafeArtifactPath('/repo', 'artifacts/out')).toBe(true)
    expect(isSafeArtifactPath('/repo', '../outside')).toBe(false)
  })
})

describe('runPreflight', () => {
  it('passes with git repo, stub binary, writable data dir and safe artifacts', () => {
    const repo = makeRepo('good-repo')
    const stub = makeStub('good-opencode')
    const result = runPreflight({
      repoPath: repo,
      dataDir: path.join(root, 'good-data'),
      binary: stub,
      artifactDir: 'artifacts',
    })
    expect(result.checks.map((c) => c.name)).toEqual([
      'git', 'gitRepo', 'opencode', 'dataDirWritable', 'diskSpace', 'modelReadiness', 'artifactPathGuard',
    ])
    expect(result.ok).toBe(true)
  })

  it('reports model readiness: configured, enabled, cooling and next available model', () => {
    const repo = makeRepo('health-repo')
    const dataDir = path.join(root, 'health-data')
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      { id: 'a/m1', provider: 'a', quality: 90, enabled: true, schemaVersion: 2 },
      { id: 'a/m2', provider: 'a', quality: 50, enabled: false, schemaVersion: 2 },
      {
        id: 'cold',
        provider: 'c',
        quality: 90,
        enabled: true,
        cooldownUntil: new Date(Date.now() + 60_000).toISOString(),
        schemaVersion: 2,
      },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('3 configured')
    expect(modelCheck.detail).toContain('2 enabled')
    expect(modelCheck.detail).toContain('1 cooling')
    expect(modelCheck.detail).toContain('next available: a/m1')
  })

  it('reports no next available model when all models are disabled or cooling', () => {
    const repo = makeRepo('health-repo-2')
    const dataDir = path.join(root, 'health-data-2')
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      {
        id: 'cold',
        provider: 'c',
        quality: 90,
        enabled: true,
        cooldownUntil: new Date(Date.now() + 60_000).toISOString(),
        schemaVersion: 2,
      },
    ]), 'utf8')
    const result = runPreflight({ repoPath: repo, dataDir, binary: makeStub('ok-bin') })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('1 configured')
    expect(modelCheck.detail).toContain('1 enabled')
    expect(modelCheck.detail).toContain('1 cooling')
    expect(modelCheck.detail).toContain('next available: none')
  })

  it('fails for a missing opencode binary', () => {
    const result = runPreflight({
      dataDir: path.join(root, 'missing-bin-data'),
      binary: '/nonexistent/opencode',
    })
    expect(result.ok).toBe(false)
    expect(result.checks.find((c) => c.name === 'opencode')?.ok).toBe(false)
  })

  it('fails when the data dir is not writable', () => {
    const filePath = path.join(root, 'not-a-dir')
    fs.writeFileSync(filePath, 'x', 'utf8')
    const result = runPreflight({ dataDir: filePath, binary: makeStub('ok-bin') })
    expect(result.checks.find((c) => c.name === 'dataDirWritable')?.ok).toBe(false)
  })

  it('fails when artifact dir escapes the repo', () => {
    const repo = makeRepo('escape-repo')
    const result = runPreflight({
      repoPath: repo,
      dataDir: path.join(root, 'escape-data'),
      binary: makeStub('escape-bin'),
      artifactDir: '../outside',
    })
    expect(result.checks.find((c) => c.name === 'artifactPathGuard')?.ok).toBe(false)
    expect(result.ok).toBe(false)
  })

  it('warns when fewer than 2 enabled non-cooling models exist (fallback warning)', () => {
    const repo = makeRepo('fallback-repo')
    const dataDir = path.join(root, 'fallback-data')
    fs.mkdirSync(dataDir, { recursive: true })
    // Only 1 enabled non-cooling model
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      { id: 'a/m1', provider: 'a', quality: 90, enabled: true, schemaVersion: 2 },
      { id: 'a/m2', provider: 'a', quality: 50, enabled: false, schemaVersion: 2 },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('2 configured')
    expect(modelCheck.detail).toContain('1 enabled')
    expect(modelCheck.detail).toContain('⚠️ only 1 enabled non-cooling model(s); no fallback available')
  })

  it('does not warn when 2 or more enabled non-cooling models exist', () => {
    const repo = makeRepo('fallback-repo-2')
    const dataDir = path.join(root, 'fallback-data-2')
    fs.mkdirSync(dataDir, { recursive: true })
    // 2 enabled non-cooling models, both with contextWindow
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      { id: 'a/m1', provider: 'a', quality: 90, enabled: true, contextWindow: 128000, schemaVersion: 2 },
      { id: 'a/m2', provider: 'a', quality: 50, enabled: true, contextWindow: 200000, schemaVersion: 2 },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('2 configured')
    expect(modelCheck.detail).toContain('2 enabled')
    expect(modelCheck.detail).not.toContain('⚠️')
    expect(modelCheck.detail).not.toContain('no fallback')
  })

  it('warns when 1 enabled but cooling model exists', () => {
    const repo = makeRepo('fallback-repo-3')
    const dataDir = path.join(root, 'fallback-data-3')
    fs.mkdirSync(dataDir, { recursive: true })
    // 1 enabled but cooling, so 0 non-cooling enabled
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      {
        id: 'a/m1', provider: 'a', quality: 90, enabled: true,
        cooldownUntil: new Date(Date.now() + 60_000).toISOString(),
        schemaVersion: 2,
      },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('1 configured')
    expect(modelCheck.detail).toContain('1 enabled')
    expect(modelCheck.detail).toContain('1 cooling')
    expect(modelCheck.detail).toContain('⚠️ only 0 enabled non-cooling model(s); no fallback available')
  })

  it('warns when enabled models lack contextWindow (fresh-switch inert)', () => {
    const repo = makeRepo('context-window-repo')
    const dataDir = path.join(root, 'context-window-data')
    fs.mkdirSync(dataDir, { recursive: true })
    // 2 enabled models, one missing contextWindow
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      { id: 'a/m1', provider: 'a', quality: 90, enabled: true, contextWindow: 128000, schemaVersion: 2 },
      { id: 'a/m2', provider: 'a', quality: 50, enabled: true, schemaVersion: 2 },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('2 configured')
    expect(modelCheck.detail).toContain('2 enabled')
    expect(modelCheck.detail).toContain('⚠️ 1 enabled model(s) lack contextWindow (fresh-switch inert)')
    expect(modelCheck.detail).toContain('a/m2')
  })

  it('warns when multiple enabled models lack contextWindow', () => {
    const repo = makeRepo('context-window-repo-2')
    const dataDir = path.join(root, 'context-window-data-2')
    fs.mkdirSync(dataDir, { recursive: true })
    // 3 enabled models, all missing contextWindow
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      { id: 'a/m1', provider: 'a', quality: 90, enabled: true, schemaVersion: 2 },
      { id: 'a/m2', provider: 'a', quality: 50, enabled: true, schemaVersion: 2 },
      { id: 'a/m3', provider: 'a', quality: 70, enabled: true, schemaVersion: 2 },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('3 configured')
    expect(modelCheck.detail).toContain('3 enabled')
    expect(modelCheck.detail).toContain('⚠️ 3 enabled model(s) lack contextWindow (fresh-switch inert)')
    expect(modelCheck.detail).toContain('a/m1')
    expect(modelCheck.detail).toContain('a/m2')
    expect(modelCheck.detail).toContain('a/m3')
  })

  it('does not warn when all enabled models have contextWindow', () => {
    const repo = makeRepo('context-window-repo-3')
    const dataDir = path.join(root, 'context-window-data-3')
    fs.mkdirSync(dataDir, { recursive: true })
    // 2 enabled models, both with contextWindow
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      { id: 'a/m1', provider: 'a', quality: 90, enabled: true, contextWindow: 128000, schemaVersion: 2 },
      { id: 'a/m2', provider: 'a', quality: 50, enabled: true, contextWindow: 200000, schemaVersion: 2 },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('2 configured')
    expect(modelCheck.detail).toContain('2 enabled')
    expect(modelCheck.detail).not.toContain('⚠️')
    expect(modelCheck.detail).not.toContain('fresh-switch')
  })

  it('does not warn for disabled models lacking contextWindow', () => {
    const repo = makeRepo('context-window-repo-4')
    const dataDir = path.join(root, 'context-window-data-4')
    fs.mkdirSync(dataDir, { recursive: true })
    // 1 enabled with contextWindow, 1 disabled without
    fs.writeFileSync(path.join(dataDir, 'models.json'), JSON.stringify([
      { id: 'a/m1', provider: 'a', quality: 90, enabled: true, contextWindow: 128000, schemaVersion: 2 },
      { id: 'a/m2', provider: 'a', quality: 50, enabled: false, schemaVersion: 2 },
    ]), 'utf8')
    const result = runPreflight({
      repoPath: repo,
      dataDir,
      binary: makeStub('ok-bin'),
      artifactDir: 'artifacts',
    })
    const modelCheck = result.checks.find((c) => c.name === 'modelReadiness')!
    expect(modelCheck.ok).toBe(true)
    expect(modelCheck.detail).toContain('2 configured')
    expect(modelCheck.detail).toContain('1 enabled')
    expect(modelCheck.detail).not.toContain('fresh-switch')
  })
})
