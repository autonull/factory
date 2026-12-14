import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Suite } from '@factory/shared';
import { readHeadBytes } from '../files';
import { diff, untrackedFiles } from '../git/ops';

// Hash at most this many bytes per file: a multi-GB untracked file must
// not be loaded whole just to hash its first megabyte.
const MAX_FILE = 1_000_000;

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
    hash.update(readHeadBytes(join(repoPath, file), MAX_FILE) ?? Buffer.alloc(0));
  }

  for (const file of suiteFilePatterns(suites)) {
    const full = join(repoPath, file);
    hash.update(file);
    if (existsSync(full)) hash.update(readHeadBytes(full, MAX_FILE) ?? Buffer.alloc(0));
  }
  return hash.digest('hex');
}
