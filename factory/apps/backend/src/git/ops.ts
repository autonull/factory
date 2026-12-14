import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

export function expandHome(path: string): string {
  if (path === '~') return homedir();
  if (path.startsWith('~/')) return resolve(homedir(), path.slice(2));
  return path;
}

export function canonicalPath(path: string): string {
  const absolute = resolve(expandHome(path));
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

// Every git call is synchronous (better-sqlite3 style), so an unbounded call
// freezes the whole control plane: reconciler, WS heartbeats, every lane.
// A hung git (stale lock, slow filesystem, huge worktree scan) must fail
// loudly instead. Integrity-critical readers (statusPorcelain/diff/
// untrackedFiles) propagate the error; probes degrade to their empty value.
export const GIT_TIMEOUT_MS = 30_000;

export function runGit(repoPath: string, args: string[], timeoutMs = GIT_TIMEOUT_MS): GitResult {
  const result = spawnSync('git', ['-C', repoPath, ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: timeoutMs,
  });
  if (result.error) {
    const code = (result.error as NodeJS.ErrnoException).code;
    if (code === 'ETIMEDOUT') {
      throw new GitError(`git ${args[0] ?? ''} timed out after ${timeoutMs}ms`, args);
    }
    throw new GitError(`git ${args[0] ?? ''} failed to run: ${result.error.message}`, args);
  }
  return {
    status: result.status,
    stdout: result.stdout?.trim() ?? '',
    stderr: result.stderr?.trim() ?? '',
  };
}

function git(repoPath: string, args: string[]): GitResult {
  return runGit(repoPath, args);
}

function probe<T>(fallback: T, run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof GitError) return fallback;
    throw error;
  }
}

export function isWorkTree(repoPath: string): boolean {
  return probe(false, () => {
    const result = git(repoPath, ['rev-parse', '--is-inside-work-tree']);
    return result.status === 0 && result.stdout === 'true';
  });
}

export function repoRoot(repoPath: string): string | null {
  return probe<string | null>(null, () => {
    const result = git(repoPath, ['rev-parse', '--show-toplevel']);
    return result.status === 0 && result.stdout ? canonicalPath(result.stdout) : null;
  });
}

export function isRepoRoot(repoPath: string): boolean {
  return probe(false, () => {
    const result = git(repoPath, ['rev-parse', '--show-toplevel']);
    return result.status === 0
      && !!result.stdout
      && canonicalPath(result.stdout) === canonicalPath(repoPath);
  });
}

export function headSha(repoPath: string): string | null {
  return probe<string | null>(null, () => {
    const result = git(repoPath, ['rev-parse', 'HEAD']);
    return result.status === 0 && result.stdout ? result.stdout : null;
  });
}

export function currentBranch(repoPath: string, timeoutMs?: number): string | null {
  return probe<string | null>(null, () => {
    const result = runGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'], timeoutMs);
    return result.status === 0 && result.stdout && result.stdout !== 'HEAD' ? result.stdout : null;
  });
}

export function remoteDefaultBranch(repoPath: string): string | null {
  return probe<string | null>(null, () => {
    const result = git(repoPath, ['symbolic-ref', 'refs/remotes/origin/HEAD']);
    if (result.status !== 0 || !result.stdout) return null;
    return result.stdout.replace('refs/remotes/origin/', '') || null;
  });
}

export function remoteUrl(repoPath: string): string | null {
  return probe<string | null>(null, () => {
    const result = git(repoPath, ['remote', 'get-url', 'origin']);
    return result.status === 0 && result.stdout ? result.stdout : null;
  });
}

// Integrity-critical: callers (clean-tree gate, verification input hash)
// must never mistake a timed-out git for a clean/unchanged tree.
export function statusPorcelain(repoPath: string, timeoutMs?: number): string {
  return runGit(repoPath, ['status', '--porcelain'], timeoutMs).stdout;
}

export function diff(repoPath: string, cached = false): string {
  // --binary: without it every binary change hashes as the same
  // "Binary files differ" placeholder, so a reverted/changed asset
  // would reuse a stale verification result.
  return git(repoPath, cached ? ['diff', '--cached', '--binary'] : ['diff', '--binary']).stdout;
}

export function untrackedFiles(repoPath: string): string[] {
  const result = git(repoPath, ['ls-files', '--others', '--exclude-standard']);
  return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
}

export function changedFiles(repoPath: string, fromSha: string | null): string[] {
  // Best-effort stale hints only (verification summary): never fail a
  // prompt build because the hint query timed out.
  return probe<string[]>([], () => {
    if (fromSha) {
      const result = git(repoPath, ['diff', '--name-only', fromSha]);
      if (result.status === 0) {
        // `git diff <sha>` misses untracked files (new source files the
        // agent just created) — union them in for stale hints and for
        // scoping factory-managed commits.
        const tracked = result.stdout.split('\n').filter(Boolean);
        return [...new Set([...tracked, ...untrackedFiles(repoPath)])];
      }
    }
    return statusPorcelain(repoPath).split('\n').filter(Boolean)
      .map((line) => line.slice(3).trim())
      .filter(Boolean);
  });
}

export function revList(repoPath: string, baseSha: string, head: string): string[] {
  return probe<string[]>([], () => {
    const result = git(repoPath, ['rev-list', `${baseSha}..${head}`]);
    return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
  });
}

export function logSince(repoPath: string, sinceIso: string): string[] {
  return probe<string[]>([], () => {
    const result = git(repoPath, ['log', `--since=${sinceIso}`, '--format=%H']);
    return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
  });
}

export function recentCommits(repoPath: string, limit = 20): string[] {
  return probe<string[]>([], () => {
    const result = git(repoPath, ['log', `-${limit}`, '--format=%h %s']);
    return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
  });
}

export function recentLog(repoPath: string, limit = 10): string {
  return probe('', () => git(repoPath, ['log', `-${limit}`, '--stat', '--format=%h %s']).stdout);
}

export interface HeadInfo {
  sha: string | null;
  shortSha: string | null;
  subject: string | null;
  committedAt: string | null;
}

export function headInfo(repoPath: string, timeoutMs?: number): HeadInfo {
  return probe<HeadInfo>({ sha: null, shortSha: null, subject: null, committedAt: null }, () => {
    const result = runGit(repoPath, ['log', '-1', '--format=%H%x00%h%x00%s%x00%cI'], timeoutMs);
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
  });
}

export function isAncestor(repoPath: string, ancestor: string, descendant: string): boolean {
  return probe(false, () => git(repoPath, ['merge-base', '--is-ancestor', ancestor, descendant]).status === 0);
}

export function commitAll(repoPath: string, message: string, paths?: string[]): string | null {
  // Scoped staging when the caller knows the task's paths: `git add -A`
  // would sweep in unrelated edits the user made mid-run.
  const add = paths && paths.length > 0
    ? git(repoPath, ['add', '--', ...paths])
    : git(repoPath, ['add', '-A']);
  if (add.status !== 0) throw new GitError(add.stderr, ['add', '-A']);
  const status = git(repoPath, ['status', '--porcelain']);
  if (!status.stdout) return headSha(repoPath);
  const commit = git(repoPath, ['commit', '-m', message]);
  if (commit.status !== 0) throw new GitError(commit.stderr, ['commit', '-m', message]);
  return headSha(repoPath);
}
