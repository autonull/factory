import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import type { Suite } from '@factory/shared';
import { diff, untrackedFiles } from '../git/ops';

const MAX_FILE = 1_000_000;

function readSlice(path: string, limit: number): Buffer | null {
  // Read at most `limit` bytes: a multi-GB untracked file must not be
  // loaded whole just to hash its first megabyte.
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const buffer = Buffer.alloc(limit);
    const bytes = readSync(fd, buffer, 0, limit, 0);
    return buffer.subarray(0, bytes);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function suiteFilePatterns(suites: Suite[]): string[] {
  return [...new Set(suites.flatMap((suite) => suite.filePatterns))]
    .filter((pattern) => !pattern.includes('*'))
    .sort();
}

export function inputHash(
  repoPath: string,
  suites: Suite[],
  baseSha: string | null,
  extra = '',
): string {
  const hash = createHash('sha256');
  hash.update(baseSha ?? 'no-base');
  hash.update(extra);
  for (const suite of suites) {
    hash.update(`${suite.name}:${suite.command} ${suite.args.join(' ')}`);
  }
  // Hash the full diff (already bounded by the git maxBuffer): slicing
  // a prefix would make edits past the slice invisible to reuse.
  hash.update(diff(repoPath));
  hash.update(diff(repoPath, true));

  for (const file of untrackedFiles(repoPath).sort()) {
    hash.update(file);
    hash.update(readSlice(join(repoPath, file), MAX_FILE) ?? Buffer.alloc(0));
  }

  for (const file of suiteFilePatterns(suites)) {
    const full = join(repoPath, file);
    hash.update(file);
    if (existsSync(full)) hash.update(readSlice(full, MAX_FILE) ?? Buffer.alloc(0));
  }
  return hash.digest('hex');
}
