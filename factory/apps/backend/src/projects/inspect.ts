import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { ProjectConfig, Suite } from '@factory/shared';
import { AppError } from '../errors';
import { isRepoRoot, remoteDefaultBranch, remoteUrl, repoRoot } from '../git/ops';

interface InspectedProject {
  language: string | null;
  packageManager: string | null;
  remoteUrl: string | null;
  defaultBranch: string;
  todoFiles: string[];
  detected: {
    suites: Suite[];
    opencode: boolean;
  };
}

const LOCKFILES: Array<[string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
  ['bun.lockb', 'bun'],
  ['uv.lock', 'uv'],
  ['poetry.lock', 'poetry'],
];

const TS_CONFIG_FILES = [
  'vitest.config.ts', 'vitest.config.js', 'jest.config.ts', 'jest.config.js',
  'playwright.config.ts', 'playwright.config.js', 'eslint.config.js', 'eslint.config.mjs',
  'tsconfig.json',
];

const PY_CONFIG_FILES = [
  'pytest.ini', 'conftest.py', 'ruff.toml', 'mypy.ini', 'pyproject.toml',
];

export function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function packageManager(repoPath: string): string | null {
  return LOCKFILES.find(([file]) => existsSync(resolve(repoPath, file)))?.[1] ?? null;
}

function hasDependency(pkg: Record<string, unknown> | null, name: string): boolean {
  if (!pkg) return false;
  for (const key of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const deps = pkg[key];
    if (deps && typeof deps === 'object' && name in deps) return true;
  }
  return false;
}

export function detectTypescriptSuites(pkg: Record<string, unknown> | null, pm: string | null): Suite[] {
  const runner = pm === 'pnpm' ? ['pnpm', 'exec'] : pm === 'yarn' ? ['yarn', 'exec'] : ['npm', 'exec'];
  const [command, ...prefix] = runner;
  const suites: Suite[] = [];
  const add = (name: string, tool: string, type: Suite['type'], args: string[], patterns: string[]) => {
    suites.push({
      name, tool, type, command: command!, args: [...prefix, ...args],
      filePatterns: patterns, timeoutMs: 600_000,
    });
  };

  if (hasDependency(pkg, 'vitest')) {
    add('unit', 'vitest', 'test', ['vitest', 'run'], ['vitest.config.*', '**/*.test.ts']);
  } else if (hasDependency(pkg, 'jest')) {
    add('unit', 'jest', 'test', ['jest', '--ci'], ['jest.config.*', '**/*.test.ts']);
  }
  if (hasDependency(pkg, '@playwright/test')) {
    add('e2e', 'playwright', 'test', ['playwright', 'test'], ['playwright.config.*', '**/*.spec.ts']);
  }
  if (hasDependency(pkg, 'typescript')) {
    add('typecheck', 'tsc', 'typecheck', ['tsc', '--noEmit'], ['tsconfig.json']);
  }
  if (hasDependency(pkg, 'eslint')) {
    add('lint', 'eslint', 'lint', ['eslint', '.'], ['eslint.config.*']);
  }
  const scripts = pkg?.scripts;
  if (scripts && typeof scripts === 'object' && 'build' in scripts) {
    // `run` is a package-manager script command, not a binary: going
    // through `exec` (`npm exec run build`) fails even when the build
    // itself passes. Invoke the script directly.
    suites.push({
      name: 'build', tool: 'script', type: 'build',
      command: command!, args: ['run', 'build'],
      filePatterns: ['package.json'], timeoutMs: 600_000,
    });
  }
  return suites;
}

export function detectPythonSuites(repoPath: string): Suite[] {
  const python = existsSync(resolve(repoPath, '.venv/bin/python'))
    ? resolve(repoPath, '.venv/bin/python')
    : 'python';
  const pyproject = resolve(repoPath, 'pyproject.toml');
  const hasPytest = existsSync(resolve(repoPath, 'pytest.ini'))
    || existsSync(resolve(repoPath, 'conftest.py'))
    || (existsSync(pyproject) && readFileSync(pyproject, 'utf8').includes('pytest'));
  const suites: Suite[] = [];
  if (hasPytest) {
    suites.push({
      name: 'pytest', tool: 'pytest', type: 'test',
      command: python, args: ['-m', 'pytest', '-q'],
      filePatterns: ['pytest.ini', 'conftest.py', 'pyproject.toml', '**/test_*.py'],
      timeoutMs: 600_000,
    });
  }
  if (existsSync(resolve(repoPath, 'ruff.toml'))) {
    suites.push({
      name: 'ruff', tool: 'ruff', type: 'lint',
      command: python, args: ['-m', 'ruff', 'check', '.'],
      filePatterns: ['ruff.toml'], timeoutMs: 600_000,
    });
  }
  return suites;
}

function todoFiles(repoPath: string, config: ProjectConfig): string[] {
  const directory = resolve(repoPath, config.todoDir);
  const relation = relative(repoPath, directory);
  if (relation.startsWith('..') || isAbsolute(relation)) {
    throw new AppError(400, 'todoDir must stay inside the repository', 'invalid_todo_dir');
  }
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^TODO.*\.md$/i.test(entry.name))
    .map((entry) => relative(repoPath, resolve(directory, entry.name)))
    .sort((left, right) => left.localeCompare(right));
}

export function inspectProject(repoPathInput: string, config: ProjectConfig): InspectedProject {
  if (!isAbsolute(repoPathInput)) {
    throw new AppError(400, 'repoPath must be absolute', 'invalid_repo_path');
  }
  const repoPath = resolve(repoPathInput);
  if (!existsSync(repoPath)) {
    throw new AppError(400, `repoPath does not exist: ${repoPathInput}`, 'repo_not_found');
  }
  if (!statSync(repoPath).isDirectory()) {
    throw new AppError(400, `repoPath is not a directory: ${repoPathInput}`, 'not_a_directory');
  }
  if (!isRepoRoot(repoPath)) {
    const root = repoRoot(repoPath);
    if (root) {
      throw new AppError(
        400,
        `repoPath is inside the repository rooted at ${root} — register the root instead`,
        'not_git_repository',
      );
    }
    throw new AppError(400, `repoPath is not a git repository: ${repoPathInput}`, 'not_git_repository');
  }

  const pkg = readJson(resolve(repoPath, 'package.json'));
  const python = existsSync(resolve(repoPath, 'pyproject.toml'))
    || existsSync(resolve(repoPath, 'requirements.txt'));
  const language = pkg && python ? 'mixed' : pkg ? 'typescript' : python ? 'python' : null;
  const pm = packageManager(repoPath);
  const suites = [
    ...(pkg ? detectTypescriptSuites(pkg, pm) : []),
    ...(python ? detectPythonSuites(repoPath) : []),
  ];
  const detectedFiles = [...TS_CONFIG_FILES, ...PY_CONFIG_FILES]
    .filter((file) => existsSync(resolve(repoPath, file)));
  for (const suite of suites) {
    suite.filePatterns = [...new Set([...suite.filePatterns, ...detectedFiles])];
  }

  return {
    language,
    packageManager: pm,
    remoteUrl: remoteUrl(repoPath),
    defaultBranch: remoteDefaultBranch(repoPath) ?? 'main',
    todoFiles: todoFiles(repoPath, config),
    detected: {
      suites,
      opencode: existsSync(resolve(repoPath, '.opencode'))
        || existsSync(resolve(repoPath, 'opencode.json')),
    },
  };
}
