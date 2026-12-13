import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Suite } from '@factory/shared';
import { diff, untrackedFiles } from '../git/ops';

const MAX_DIFF = 5_000_000;
const MAX_FILE = 1_000_000;

function readSlice(path: string, limit: number): Buffer | null {
  try {
    return readFileSync(path).subarray(0, limit);
  } catch {
    return null;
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
): string {
  const hash = createHash('sha256');
  hash.update(baseSha ?? 'no-base');
  hash.update(diff(repoPath).slice(0, MAX_DIFF));
  hash.update(diff(repoPath, true).slice(0, MAX_DIFF));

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
