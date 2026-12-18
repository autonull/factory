import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

export function sequenceNumberOf(name: string): number | null {
  const match = /^TODO(\d*)\.md$/i.exec(name);
  if (!match) return null;
  return match[1] ? Number(match[1]) : 1;
}

export function todoFilesOf(repoPath: string): string[] {
  try {
    return readdirSync(repoPath)
      .map((name) => ({ name, seq: sequenceNumberOf(name) }))
      .filter((item): item is { name: string; seq: number } => item.seq !== null)
      .sort((a, b) => a.seq - b.seq)
      .map((item) => item.name);
  } catch {
    return [];
  }
}

function gitOutput(repoPath: string, args: string[], timeout = 3_000): string | null {
  try {
    return execFileSync('git', ['-C', repoPath, ...args], {
      encoding: 'utf8',
      timeout,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function git(repoPath: string, args: string[], timeout = 3_000): string | null {
  return gitOutput(repoPath, args, timeout) || null;
}

function canonicalPath(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

export const branchOf = (repoPath: string) => git(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'], 5_000);

export function headSha(repoPath: string): string | null {
  return git(repoPath, ['rev-parse', 'HEAD'], 5_000);
}

/** One-line commit subjects plus stat for the most recent commits. */
export function recentLog(repoPath: string, limit = 10): string {
  return gitOutput(repoPath, ['log', `-${limit}`, '--stat', '--format=%h %s'], 5_000) ?? '';
}

export function logSinceSha(repoPath: string, sinceSha: string | null, limit = 20): string {
  if (sinceSha) {
    if (headSha(repoPath) === sinceSha) return '';
    const ranged = gitOutput(repoPath, ['log', `-${limit}`, '--format=%h %s', `${sinceSha}..HEAD`], 5_000);
    if (ranged?.trim()) return ranged;
  }
  return gitOutput(repoPath, ['log', `-${limit}`, '--format=%h %s'], 5_000) ?? '';
}

export function statusPorcelain(repoPath: string, timeout = 30_000): string | null {
  return gitOutput(repoPath, ['status', '--porcelain'], timeout);
}

export function untrackedFiles(repoPath: string): string[] {
  return (git(repoPath, ['ls-files', '--others', '--exclude-standard'], 30_000) ?? '')
    .split('\n').filter(Boolean);
}

export function changedFiles(repoPath: string, fromSha: string | null): string[] {
  if (fromSha) {
    const diff = git(repoPath, ['diff', '--name-only', fromSha], 30_000);
    if (diff !== null) {
      return [...new Set([...diff.split('\n').filter(Boolean), ...untrackedFiles(repoPath)])];
    }
  }
  const status = statusPorcelain(repoPath);
  if (!status) return [];
  return status.split('\n').filter(Boolean).map((line) => line.slice(3));
}

export function isRepoRoot(repoPath: string): boolean {
  const top = git(repoPath, ['rev-parse', '--show-toplevel'], 5_000);
  return top !== null && canonicalPath(top) === canonicalPath(repoPath);
}

export const isRepo = (path: string) =>
  existsSync(path) && statSync(path).isDirectory() && git(path, ['rev-parse', '--git-dir']) !== null;

export function validateRepoPath(raw: string): string {
  if (!raw || !isAbsolute(raw)) throw new Error('repoPath must be absolute');
  const repoPath = resolve(raw);
  if (!existsSync(repoPath) || !statSync(repoPath).isDirectory()) {
    throw new Error(`not a directory: ${repoPath}`);
  }
  if (!isRepo(repoPath)) {
    throw new Error(`not a git repository: ${repoPath}`);
  }
  return repoPath;
}