import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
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

function git(repoPath: string, args: string[], timeout = 3_000): string | null {
  try {
    return execFileSync('git', ['-C', repoPath, ...args], {
      encoding: 'utf8',
      timeout,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || null;
  } catch {
    return null;
  }
}

export const branchOf = (repoPath: string) => git(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'], 5_000);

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