import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newFlowRun, newObjective, newProject } from '../packages/core/src/types.js'
import { cleanupObjective, cleanupProject } from '../packages/core/src/retention.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-retention-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function setup(name: string, status: 'achieved' | 'active' = 'achieved') {
  const dir = path.join(root, name)
  const repo = path.join(dir, 'repo')
  fs.mkdirSync(repo, { recursive: true })
  const store = new FileStore(path.join(dir, 'data'))
  store.writeProject(newProject('proj', 'Proj', repo))
  store.writeObjective('proj', newObjective('proj', 'obj', 'Obj', 'obj', { status }))
  return { store, dir, repo }
}

describe('cleanupObjective', () => {
  it('keeps newest runs/logs, removes old scratch, preserves audits and report', () => {
    const { store } = setup('basic')
    for (let i = 1; i <= 5; i++) {
      const run = {
        ...newFlowRun('obj', 'verify', `run-${i}`),
        status: 'completed' as const,
        startedAt: `2026-01-0${i}T00:00:00.000Z`,
        completedAt: `2026-01-0${i}T00:00:01.000Z`,
      }
      store.writeFlowRun('proj', 'obj', run)
    }
    const objectiveDir = store.objectiveDir('proj', 'obj')
    fs.mkdirSync(path.join(objectiveDir, 'output'), { recursive: true })
    const now = Date.now()
    for (let i = 1; i <= 4; i++) {
      const file = path.join(objectiveDir, 'output', `log-${i}.log`)
      fs.writeFileSync(file, `log ${i}`, 'utf8')
      fs.utimesSync(file, new Date(now - (5 - i) * 1000), new Date(now - (5 - i) * 1000))
    }
    fs.mkdirSync(path.join(objectiveDir, 'scratch'), { recursive: true })
    const oldScratch = path.join(objectiveDir, 'scratch', 'old.txt')
    const newScratch = path.join(objectiveDir, 'scratch', 'new.txt')
    fs.writeFileSync(oldScratch, 'old', 'utf8')
    fs.writeFileSync(newScratch, 'new', 'utf8')
    fs.utimesSync(oldScratch, new Date(now - 3 * 86_400_000), new Date(now - 3 * 86_400_000))
    fs.writeFileSync(path.join(objectiveDir, 'report.md'), '# report\n', 'utf8')
    store.appendObservation('proj', 'obj', {
      id: 'obs-1', probe: 'verify', evidenceClass: 'measured', source: 'test',
      at: new Date().toISOString(), schemaVersion: 2,
    })

    const result = cleanupObjective(store, 'proj', 'obj', {
      keepRuns: 2, keepLogs: 2, keepScratchDays: 1, nowMs: now,
    })
    expect(result.skipped).toBe(false)
    expect(result.removedRuns.sort()).toEqual(['run-1', 'run-2', 'run-3'])
    expect(store.listFlowRuns('proj', 'obj').map((r) => r.id).sort()).toEqual(['run-4', 'run-5'])
    expect(result.removedLogs.sort()).toEqual(['log-1.log', 'log-2.log'])
    expect(fs.readdirSync(path.join(objectiveDir, 'output')).sort()).toEqual(['log-3.log', 'log-4.log'])
    expect(result.removedScratch).toEqual(['old.txt'])
    expect(fs.existsSync(newScratch)).toBe(true)
    expect(fs.existsSync(path.join(objectiveDir, 'report.md'))).toBe(true)
    expect(store.listObservations('proj', 'obj')).toHaveLength(1)
  })

  it('skips active objectives by default', () => {
    const { store } = setup('active', 'active')
    const run = { ...newFlowRun('obj', 'verify', 'run-active'), status: 'running' as const, startedAt: new Date().toISOString() }
    store.writeFlowRun('proj', 'obj', run)
    const result = cleanupObjective(store, 'proj', 'obj', { keepRuns: 0 })
    expect(result.skipped).toBe(true)
    expect(store.listFlowRuns('proj', 'obj')).toHaveLength(1)
  })

  it('cleanupProject aggregates across objectives', () => {
    const { store } = setup('project')
    store.writeObjective('proj', newObjective('proj', 'obj2', 'Obj2', 'obj2', { status: 'achieved' }))
    for (const oid of ['obj', 'obj2']) {
      for (let i = 1; i <= 2; i++) {
        store.writeFlowRun('proj', oid, {
          ...newFlowRun(oid, 'verify', `run-${i}`),
          status: 'completed' as const,
          startedAt: `2026-01-0${i}T00:00:00.000Z`,
        })
      }
    }
    const result = cleanupProject(store, 'proj', { keepRuns: 1 })
    expect(result.removedRuns).toBe(2)
    expect(result.objectives.obj.removedRuns).toEqual(['run-1'])
  })
})
