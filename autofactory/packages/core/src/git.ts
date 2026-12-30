/*
git.ts — repo state detection for project info (TODO5 §7/M1.2).

Reads git branch, HEAD and dirty status from a repo directory. Never throws:
if the directory is not a git repo (or git is missing) the fields that can't
be determined are `undefined` / `false`, so project info stays usable anywhere.
*/

import * as cp from 'node:child_process'

export interface GitState {
  branch: string | undefined
  head: string | undefined
  dirty: boolean
}

function git(repoDir: string, args: string[]): string | undefined {
  try {
    const result = cp.spawnSync('git', args, {
      cwd: repoDir,
      encoding: 'utf8',
      maxBuffer: 1_000_000,
    })
    if (result.status !== 0) return undefined
    return (result.stdout ?? '').trim() || undefined
  } catch {
    return undefined
  }
}

export function gitDiffStat(repoDir: string): string | undefined {
  return git(repoDir, ['diff', '--stat'])
}

/** Changed files in the working tree: tracked diffs plus untracked files. */
export function gitChangedFiles(repoDir: string): string[] {
  const out = new Set<string>()
  for (const args of [
    ['diff', '--name-only'],
    ['ls-files', '--others', '--exclude-standard'],
  ]) {
    const result = cp.spawnSync('git', args, { cwd: repoDir, encoding: 'utf8' })
    if (result.status !== 0) continue
    for (const line of (result.stdout ?? '').split(/\r?\n/)) {
      const file = line.trim()
      if (file) out.add(file)
    }
  }
  return [...out]
}

export function gitState(repoDir: string): GitState {
  const branch = git(repoDir, ['symbolic-ref', '--short', 'HEAD'])
  const head = git(repoDir, ['rev-parse', '--short', 'HEAD'])
  const porcelain = git(repoDir, ['status', '--porcelain'])
  const dirty = porcelain !== undefined && porcelain.length > 0
  return { branch, head, dirty }
}
