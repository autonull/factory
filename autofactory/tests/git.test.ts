import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import * as cp from 'node:child_process'
import { gitState, gitChangedFiles, type GitState } from '../packages/core/src/git.js'

function git(repoDir: string, ...args: string[]): void {
  const r = cp.spawnSync('git', args, { cwd: repoDir, encoding: 'utf8' })
  if (r.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`)
  }
}

function makeGitRepo(root: string): string {
  const repo = path.join(root, 'my-repo')
  fs.mkdirSync(repo, { recursive: true })
  fs.writeFileSync(path.join(repo, 'a.txt'), 'hello\n', 'utf8')
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'test@example.com')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'add', 'a.txt')
  git(repo, 'commit', '-q', '-m', 'initial')
  return repo
}

describe('gitState', () => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'af-git-'))
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

  it('reports branch, head and clean on a fresh commit', () => {
    const repo = makeGitRepo(path.join(root, 'repo-a'))
    const s = gitState(repo)
    expect(s.branch).toBe('main')
    expect(typeof s.head).toBe('string')
    expect(s.head!.length).toBeGreaterThan(0)
    expect(s.dirty).toBe(false)
  })

  it('reports dirty after an uncommitted change', () => {
    const repo = makeGitRepo(path.join(root, 'repo-b'))
    fs.writeFileSync(path.join(repo, 'b.txt'), 'world\n', 'utf8')
    const s = gitState(repo)
    expect(s.dirty).toBe(true)
  })

  it('lists tracked modifications and untracked files', () => {
    const repo = makeGitRepo(path.join(root, 'repo-c'))
    fs.writeFileSync(path.join(repo, 'a.txt'), 'changed\n', 'utf8')
    fs.writeFileSync(path.join(repo, 'untracked.txt'), 'new\n', 'utf8')
    const changed = gitChangedFiles(repo).sort()
    expect(changed).toEqual(['a.txt', 'untracked.txt'])
  })

  it('reports nothing for a non-git directory without throwing', () => {
    const notGit = path.join(root, 'not-a-repo')
    fs.mkdirSync(notGit, { recursive: true })
    const s = gitState(notGit)
    expect(s).toMatchObject<Partial<GitState>>({ branch: undefined, head: undefined, dirty: false })
  })
})
