import { spawnSync } from 'node:child_process';
import { statfsSync } from 'node:fs';
import type { Database } from 'better-sqlite3';
import type { FactoryConfig } from './config.js';
import { listModels, recordEvent } from './store.js';
import { emit } from './events.js';

export interface PreflightCheck {
  name: string;
  ok: boolean;
  critical: boolean;
  detail: string;
}

export interface PreflightResult {
  ok: boolean;
  at: string;
  checks: PreflightCheck[];
}

const MIN_DISK_MB = 100;

/** Light startup probes. Emits system.preflight and never pauses the queue. */
export function runPreflight(
  deps: { db: Database; config: FactoryConfig },
  rootDir = process.cwd(),
): PreflightResult {
  const checks: PreflightCheck[] = [];
  const add = (name: string, ok: boolean, detail: string, critical = true) => {
    checks.push({ name, ok, critical, detail });
  };

  const git = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 5_000 });
  add(
    'git',
    git.status === 0,
    (git.stdout || git.stderr || git.error?.message || 'missing').trim(),
  );

  const opencode = spawnSync(deps.config.opencodeBin, ['--version'], {
    encoding: 'utf8', timeout: 5_000,
  });
  add(
    'opencode',
    opencode.status === 0,
    (opencode.stdout || opencode.stderr || opencode.error?.message || 'missing').trim(),
  );

  let freeMb = 0;
  try {
    const stat = statfsSync(rootDir);
    freeMb = Math.round((stat.bavail * stat.bsize) / (1024 * 1024));
  } catch {
    freeMb = 0;
  }
  add('disk', freeMb >= MIN_DISK_MB, `${freeMb} MB free; ${MIN_DISK_MB} MB required`);

  const models = listModels(deps.db).filter((model) => model.enabled);
  add('models', models.length > 0, `${models.length} enabled model(s)`);

  const result: PreflightResult = {
    ok: checks.every((item) => item.ok || !item.critical),
    at: new Date().toISOString(),
    checks,
  };
  const entry = recordEvent(deps.db, 'system.preflight', {
    level: result.ok ? 'info' : 'warn',
    payload: result,
  }, deps.config.eventRetention);
  emit('event', entry);
  return result;
}
