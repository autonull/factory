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

class GitError extends Error {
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
const GIT_TIMEOUT_MS = 30_000;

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
/** Probe returning trimmed stdout on success, null otherwise. */
function probeText(repoPath: string, args: string[], timeoutMs?: number): string | null {
  return probe<string | null>(null, () => {
    const result = runGit(repoPath, args, timeoutMs);
    return result.status === 0 && result.stdout ? result.stdout : null;
  });
}
/** stdout lines of a finished git call ([] on failure/empty). */
function resultLines(result: GitResult): string[] {
  return result.status === 0 && result.stdout ? result.stdout.split('\n').filter(Boolean) : [];
}

export function repoRoot(repoPath: string): string | null {
  const out = probeText(repoPath, ['rev-parse', '--show-toplevel']);
  return out ? canonicalPath(out) : null;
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
  return probeText(repoPath, ['rev-parse', 'HEAD']);
}

export function currentBranch(repoPath: string, timeoutMs?: number): string | null {
  const out = probeText(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'], timeoutMs);
  return out && out !== 'HEAD' ? out : null;
}

export function remoteDefaultBranch(repoPath: string): string | null {
  const out = probeText(repoPath, ['symbolic-ref', 'refs/remotes/origin/HEAD']);
  return out ? out.replace('refs/remotes/origin/', '') || null : null;
}

export function remoteUrl(repoPath: string): string | null {
  return probeText(repoPath, ['remote', 'get-url', 'origin']);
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

/** File paths from `git status --porcelain` (each line minus its 3-char XY prefix). */
export function porcelainFiles(repoPath: string, timeoutMs?: number): string[] {
  // -z: NUL-separated and never quoted, so paths with spaces or
  // newlines survive intact; rename/copy entries carry a second
  // NUL field (the source path), skipped below in favour of the
  // destination in the status field.
  const entries = runGit(repoPath, ['status', '--porcelain', '-z'], timeoutMs).stdout.split('\0');
  const files: string[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    if (!entry) continue;
    if (entry[0] === 'R' || entry[0] === 'C') i += 1;
    files.push(entry.slice(3));
  }
  return files;
}

export function untrackedFiles(repoPath: string): string[] {
  return resultLines(git(repoPath, ['ls-files', '--others', '--exclude-standard']));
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
        return [...new Set([...resultLines(result), ...untrackedFiles(repoPath)])];
      }
    }
    return porcelainFiles(repoPath);
  });
}

function revList(repoPath: string, baseSha: string, head: string): string[] {
  return probe<string[]>([], () => resultLines(git(repoPath, ['rev-list', `${baseSha}..${head}`])));
}

function logSince(repoPath: string, sinceIso: string): string[] {
  return probe<string[]>([], () => resultLines(git(repoPath, ['log', `--since=${sinceIso}`, '--format=%H'])));
}

export function recentCommits(repoPath: string, limit = 20): string[] {
  return probe<string[]>([], () => resultLines(git(repoPath, ['log', `-${limit}`, '--format=%h %s'])));
}

export function recentLog(repoPath: string, limit = 10): string {
  return probe('', () => git(repoPath, ['log', `-${limit}`, '--stat', '--format=%h %s']).stdout);
}

/** One-line commit subjects in `<sinceSha>..HEAD` (Continue-turn
 * delta, `.8` S2); falls back to the recent log when the base is
 * missing/unreachable (history rewritten, fresh clone state). */
export function logSinceSha(repoPath: string, sinceSha: string | null, limit = 20): string {
  if (sinceSha) {
    if (headSha(repoPath) === sinceSha) return '';
    const ranged = probe('', () => git(repoPath, [
      'log', `-${limit}`, '--format=%h %s', `${sinceSha}..HEAD`,
    ]).stdout);
    if (ranged.trim()) return ranged;
  }
  return probe('', () => git(repoPath, ['log', `-${limit}`, '--format=%h %s']).stdout);
}

interface HeadInfo {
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

/** Commits an execution produced: rev-list base..head when the base
 * is still an ancestor of head, else commits since the execution
 * started (covers no-base and rebased/rewritten worktrees). */
export function executionCommits(
  repoPath: string,
  baseSha: string | null,
  startedAtIso: string,
  head: string | null = headSha(repoPath),
): string[] {
  if (baseSha && head && baseSha !== head) {
    return isAncestor(repoPath, baseSha, head)
      ? revList(repoPath, baseSha, head)
      : logSince(repoPath, startedAtIso);
  }
  return baseSha ? [] : logSince(repoPath, startedAtIso);
}

function isAncestor(repoPath: string, ancestor: string, descendant: string): boolean {
  return probe(false, () => git(repoPath, ['merge-base', '--is-ancestor', ancestor, descendant]).status === 0);
}

export function commitAll(repoPath: string, message: string, paths?: string[]): string | null {
  // Scoped staging when the caller knows the task's paths: `git add -A`
  // would sweep in unrelated edits the user made mid-run.
  const addArgs = paths && paths.length > 0 ? ['add', '--', ...paths] : ['add', '-A'];
  const add = git(repoPath, addArgs);
  if (add.status !== 0) throw new GitError(add.stderr, addArgs);
  // Test the index, not the whole tree: scoped paths may be unchanged
  // while unrelated files are dirty — that is "nothing to commit", not
  // a failed commit.
  const staged = git(repoPath, ['diff', '--cached', '--quiet']);
  if (staged.status === 0) return headSha(repoPath);
  if (staged.status !== 1) {
    throw new GitError(staged.stderr || 'git diff --cached failed', ['diff', '--cached', '--quiet']);
  }
  const commit = git(repoPath, ['commit', '-m', message]);
  if (commit.status !== 0) throw new GitError(commit.stderr, ['commit', '-m', message]);
  return headSha(repoPath);
}
