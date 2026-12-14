import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { paths } from '../config';

const shimDir = resolve(paths.root, 'data/bin');
const shimPath = resolve(shimDir, 'git');

const BLOCKED: Array<[string, string[]]> = [
  ['push', []],
  ['filter-branch', []],
  ['filter-repo', []],
  ['rebase', []],
  ['update-ref', []],
  ['gc', ['--prune']],
];

export function isBlockedGitArgs(args: string[]): boolean {
  let index = 0;
  while (index < args.length) {
    const value = args[index]!;
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix'].includes(value)) {
      index += 2;
      continue;
    }
    if (value.startsWith('-')) {
      index += 1;
      continue;
    }
    break;
  }

  const command = args[index];
  const rest = args.slice(index + 1);
  if (!command) return false;
  if (command === 'clean' || command === 'reset' && rest.includes('--hard')) return true;
  if (command === 'remote' && rest[0] === 'set-url') return true;
  if (command === 'branch' && rest.some((value) => value === '-D' || value === '-d')) return true;
  return BLOCKED.some(([name, required]) => (
    command === name && required.every((value) => rest.includes(value))
  ));
}

export function ensureGitShim(): string | null {
  try {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    if (!real || real === shimPath) return null;
    mkdirSync(shimDir, { recursive: true });
    const script = `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2);
let i = 0;
while (i < args.length) {
  const value = args[i];
  if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix'].includes(value)) { i += 2; continue; }
  if (value.startsWith('-')) { i += 1; continue; }
  break;
}
const command = args[i];
const rest = args.slice(i + 1);
const blocked =
  command === 'clean' ||
  (command === 'reset' && rest.includes('--hard')) ||
  (command === 'remote' && rest[0] === 'set-url') ||
  (command === 'branch' && rest.some((value) => value === '-D' || value === '-d')) ||
  (command === 'gc' && rest.includes('--prune')) ||
  ['push', 'filter-branch', 'filter-repo', 'rebase', 'update-ref'].includes(command);
if (blocked) {
  console.error('factory: blocked destructive git command: ' + [command, ...rest].join(' '));
  process.exit(1);
}
const result = spawnSync(${JSON.stringify(real)}, args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
`;
    if (!existsSync(shimPath) || readFileSync(shimPath, 'utf8') !== script) {
      writeFileSync(shimPath, script, { mode: 0o755 });
      chmodSync(shimPath, 0o755);
    }
    return shimDir;
  } catch {
    return null;
  }
}
