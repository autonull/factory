import { describe, it, expect, afterAll } from 'vitest'
import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import {
  compareExperimentProbes,
  createExperimentWorktree,
  recordExperimentDecision,
  removeExperimentWorktree,
  runExperimentProbes,
} from '../packages/core/src/experiments.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-experiments-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function git(cwd: string, args: string[]): void {
  const res = cp.spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${res.stderr}`)
}

function makeRepo(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  git(dir, ['init'])
  git(dir, ['config', 'user.email', 'test@example.com'])
  git(dir, ['config', 'user.name', 'Test'])
  fs.writeFileSync(path.join(dir, 'TODO.md'), '- [ ] todo\n', 'utf8')
  git(dir, ['add', '.'])
  git(dir, ['commit', '-m', 'initial'])
  return dir
}

describe('experiment probe comparison', () => {
  it('keeps candidates that pass all probes or improve the pass count', () => {
    expect(compareExperimentProbes(
      { validate: false, test: false },
      { validate: true, test: true },
    ).action).toBe('keep')
    const improved = compareExperimentProbes(
      { validate: false, test: false },
      { validate: true, test: false },
    )
    expect(improved.action).toBe('keep')
    expect(improved.reason).toContain('0 -> 1')
    expect(compareExperimentProbes({ validate: true }, { validate: true }).action).toBe('discard')
    expect(compareExperimentProbes({}, {}).action).toBe('discard')
  })

  it('records branch Decision evidence', () => {
    const store = new FileStore(path.join(root, 'data'))
    const decision = compareExperimentProbes({ verify: false }, { verify: true })
    const recorded = recordExperimentDecision(store, 'proj', 'obj', 'run-1', decision)
    expect(recorded.type).toBe('branch')
    expect(recorded.reason).toContain('experiment keep')
    expect(recorded.after?.candidatePassed).toBe(1)
    expect(store.listDecisions('proj', 'obj')).toHaveLength(1)
  })

  it('isolates a worktree, compares probes and cleans up', () => {
    const repo = makeRepo(path.join(root, 'repo'))
    const worktree = path.join(root, 'worktree')
    const created = createExperimentWorktree(repo, worktree, 'experiment-1')
    expect(created.ok).toBe(true)
    try {
      const base = runExperimentProbes(['plan.progress'], repo)
      expect(base['plan.progress']).toBe(false)
      fs.writeFileSync(path.join(worktree, 'TODO.md'), '- [x] todo\n', 'utf8')
      const candidate = runExperimentProbes(['plan.progress'], worktree)
      expect(candidate['plan.progress']).toBe(true)
      const decision = compareExperimentProbes(base, candidate)
      expect(decision.action).toBe('keep')
    } finally {
      expect(removeExperimentWorktree(repo, worktree)).toBe(true)
    }
    expect(fs.existsSync(worktree)).toBe(false)
  })
})
