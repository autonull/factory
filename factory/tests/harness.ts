import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AdapterRunOptions, AdapterRunResult, IOpenCodeAdapter,
} from '../apps/backend/src/executions/adapter';

export function testDbPath() {
  return join(mkdtempSync(join(tmpdir(), 'factory-db-')), 'factory.db');
}

export async function loadModules() {
  const { db } = await import('../apps/backend/src/db/client');
  const schema = await import('../apps/backend/src/db/schema');
  const { runMigrations } = await import('../apps/backend/src/db/migrate');
  const handlers = await import('../apps/backend/src/orchestration/handlers/index');
  const { recover } = await import('../apps/backend/src/system/recovery');
  const { setAdapter } = await import('../apps/backend/src/executions/service');
  const { eventLog, setBroadcaster } = await import('../apps/backend/src/events/log');
  const projects = await import('../apps/backend/src/projects/service');
  const methods = await import('../apps/backend/src/ws/methods');
  const { selector } = await import('../apps/backend/src/models/selector');
  const { buildServer } = await import('../apps/backend/src/main');

  runMigrations();
  recover();

  return {
    db, schema, handlers, recover, setAdapter, eventLog, setBroadcaster,
    selector, buildServer, projects, methods,
  };
}

export function enqueue(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
  paths: string[],
) {
  for (const path of paths) {
    harness.methods.callMethod('task.create', { projectId, path });
  }
}

export function createRepo(files: Record<string, string>) {
  const repo = mkdtempSync(join(tmpdir(), 'factory-repo-'));
  execFileSync('git', ['init', '--quiet', repo]);
  execFileSync('git', ['-C', repo, 'config', 'user.email', 'factory@test']);
  execFileSync('git', ['-C', repo, 'config', 'user.name', 'Factory Test']);
  for (const [name, content] of Object.entries(files)) {
    const path = join(repo, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, content);
  }
  execFileSync('git', ['-C', repo, 'add', '-A']);
  execFileSync('git', ['-C', repo, 'commit', '--quiet', '-m', 'initial']);
  execFileSync('git', ['-C', repo, 'checkout', '--quiet', '-b', 'factory-test']);
  return repo;
}

/** Register a fresh scratch repo with the given files (and optional
 * project config) — the inline-createRepo registration most tests do. */
export function registerRepo(
  harness: Awaited<ReturnType<typeof loadModules>>,
  files: Record<string, string>,
  config?: Record<string, unknown>,
) {
  return harness.projects.registerProject({
    repoPath: createRepo(files),
    ...(config ? { config } : {}),
  });
}

export function completionAdapter(): IOpenCodeAdapter {
  return {
    async run(options: AdapterRunOptions): Promise<AdapterRunResult> {
      const match = options.prompt.match(/Task file: (.+)/);
      if (match?.[1]) {
        const file = join(options.cwd, match[1].trim());
        writeFileSync(file, `${readIfPresent(file)}\n<!-- factory:status: complete -->\n`);
      }
      options.onEvent({ kind: 'stdout', data: 'completed task\n', ts: Date.now() });
      execFileSync('git', ['-C', options.cwd, 'add', '-A']);
      try {
        execFileSync('git', ['-C', options.cwd, 'commit', '--quiet', '-m', 'factory: test completion']);
      } catch {
        // Nothing changed; the commit association still has a valid base.
      }
      options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
      return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
    },
  };
}

function readIfPresent(path: string) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

export async function waitFor<T>(
  read: () => T | null | undefined | false,
  timeoutMs = 5_000,
): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('waitFor timeout');
}
