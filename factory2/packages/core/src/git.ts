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

export function branchOf(repoPath: string): string | null {
  try {
    const branch = execFileSync('git', ['-C', repoPath, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return branch || null;
  } catch {
    return null;
  }
}

export function isRepo(path: string): boolean {
  if (!existsSync(path) || !statSync(path).isDirectory()) return false;
  try {
    execFileSync('git', ['-C', path, 'rev-parse', '--git-dir'], {
      encoding: 'utf8',
      timeout: 3_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
}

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