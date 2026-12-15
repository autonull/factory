import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

/** Resolve a repo-relative path against the repo root (absolute passes through). */
export function resolveInRepo(repoPath: string, path: string): string {
  return isAbsolute(path) ? path : resolve(repoPath, path);
}

// Bounded file reads for operator/agent-controlled files (TODOs, logs):
// reading a whole file that an agent may have grown to gigabytes would
// OOM the factory from a routine prompt build or completion check.

export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function readRange(path: string, fromEnd: boolean, maxBytes: number): Buffer | null {
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const size = fstatSync(fd).size;
    const length = Math.min(size, Math.max(0, maxBytes));
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, fromEnd ? size - length : 0);
    return buffer;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function readHead(path: string, maxBytes: number): string | null {
  return readRange(path, false, maxBytes)?.toString('utf8') ?? null;
}

export function readHeadBytes(path: string, maxBytes: number): Buffer | null {
  return readRange(path, false, maxBytes);
}

export function readTail(path: string, maxBytes: number): string | null {
  return readRange(path, true, maxBytes)?.toString('utf8') ?? null;
}
