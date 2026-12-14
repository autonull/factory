import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

export function canonicalPath(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

export class GitError extends Error {
  constructor(message: string, readonly args: string[]) {
    super(message);
    this.name = 'GitError';
  }
}

interface GitResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function git(repoPath: string, args: string[]): GitResult {
  const result = spawnSync('git', ['-C', repoPath, ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout?.trim() ?? '',
    stderr: result.stderr?.trim() ?? '',
  };
}

export function isWorkTree(repoPath: string): boolean {
  const result = git(repoPath, ['rev-parse', '--is-inside-work-tree']);
  return result.status === 0 && result.stdout === 'true';
}

export function isRepoRoot(repoPath: string): boolean {
  const result = git(repoPath, ['rev-parse', '--show-toplevel']);
  return result.status === 0
    && !!result.stdout
    && canonicalPath(result.stdout) === canonicalPath(repoPath);
}

export function headSha(repoPath: string): string | null {
  const result = git(repoPath, ['rev-parse', 'HEAD']);
  return result.status === 0 && result.stdout ? result.stdout : null;
}

export function currentBranch(repoPath: string): string | null {
  const result = git(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return result.status === 0 && result.stdout && result.stdout !== 'HEAD' ? result.stdout : null;
}

export function remoteDefaultBranch(repoPath: string): string | null {
  const result = git(repoPath, ['symbolic-ref', 'refs/remotes/origin/HEAD']);
  if (result.status !== 0 || !result.stdout) return null;
  return result.stdout.replace('refs/remotes/origin/', '') || null;
}

export function remoteUrl(repoPath: string): string | null {
  const result = git(repoPath, ['remote', 'get-url', 'origin']);
  return result.status === 0 && result.stdout ? result.stdout : null;
}

export function statusPorcelain(repoPath: string): string {
  return git(repoPath, ['status', '--porcelain']).stdout;
}

export function diff(repoPath: string, cached = false): string {
  return git(repoPath, cached ? ['diff', '--cached'] : ['diff']).stdout;
}

export function untrackedFiles(repoPath: string): string[] {
  const result = git(repoPath, ['ls-files', '--others', '--exclude-standard']);
  return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
}

export function changedFiles(repoPath: string, fromSha: string | null): string[] {
  if (fromSha) {
    const result = git(repoPath, ['diff', '--name-only', fromSha]);
    if (result.status === 0) return result.stdout.split('\n').filter(Boolean);
  }
  return statusPorcelain(repoPath).split('\n').filter(Boolean)
    .map((line) => line.slice(3).trim())
    .filter(Boolean);
}

export function revList(repoPath: string, baseSha: string, head: string): string[] {
  const result = git(repoPath, ['rev-list', `${baseSha}..${head}`]);
  return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
}

export function logSince(repoPath: string, sinceIso: string): string[] {
  const result = git(repoPath, ['log', `--since=${sinceIso}`, '--format=%H']);
  return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
}

export function recentCommits(repoPath: string, limit = 20): string[] {
  const result = git(repoPath, ['log', `-${limit}`, '--format=%h %s']);
  return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
}

export function recentLog(repoPath: string, limit = 10): string {
  return git(repoPath, ['log', `-${limit}`, '--stat', '--format=%h %s']).stdout;
}

export interface HeadInfo {
  sha: string | null;
  shortSha: string | null;
  subject: string | null;
  committedAt: string | null;
}

export function headInfo(repoPath: string): HeadInfo {
  const result = git(repoPath, ['log', '-1', '--format=%H%x00%h%x00%s%x00%cI']);
  if (result.status !== 0 || !result.stdout) {
    return { sha: null, shortSha: null, subject: null, committedAt: null };
  }
  const [sha, shortSha, subject, committedAt] = result.stdout.split('\0');
  return {
    sha: sha || null,
    shortSha: shortSha || null,
    subject: subject || null,
    committedAt: committedAt || null,
  };
}

export function isAncestor(repoPath: string, ancestor: string, descendant: string): boolean {
  return git(repoPath, ['merge-base', '--is-ancestor', ancestor, descendant]).status === 0;
}

export function commitAll(repoPath: string, message: string): string | null {
  const add = git(repoPath, ['add', '-A']);
  if (add.status !== 0) throw new GitError(add.stderr, ['add', '-A']);
  const status = git(repoPath, ['status', '--porcelain']);
  if (!status.stdout) return headSha(repoPath);
  const commit = git(repoPath, ['commit', '-m', message]);
  if (commit.status !== 0) throw new GitError(commit.stderr, ['commit', '-m', message]);
  return headSha(repoPath);
}
