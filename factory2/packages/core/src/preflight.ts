import { spawnSync } from 'node:child_process';
import { mkdirSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Database } from 'better-sqlite3';
import type { FactoryConfig } from './config.js';
import { listModels, recordEvent, resolveDbPath } from './store.js';
import { isRepoRoot } from './git.js';
import { emit } from './events.js';
import { validateModelWithApi, pickAvailableModel } from './model-registry.js';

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

/** Create and remove a probe file; never leaves anything behind. */
export function probeWritableDir(dir: string): { ok: boolean; detail: string } {
  const probe = join(dir, `.preflight-${process.pid}-${Date.now()}`);
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(probe, '');
    unlinkSync(probe);
    return { ok: true, detail: `${dir} is writable` };
  } catch (error) {
    try { unlinkSync(probe); } catch { /* best effort */ }
    return { ok: false, detail: `${dir} is not writable: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** One check for every registered project; the detail names bad paths. */
export function checkRepoRoots(paths: string[]): { ok: boolean; detail: string } {
  if (paths.length === 0) return { ok: true, detail: 'no projects registered' };
  const bad = paths.filter((path) => !isRepoRoot(path));
  return bad.length === 0
    ? { ok: true, detail: `${paths.length} repo(s) ok` }
    : { ok: false, detail: `not a git repo root: ${bad.join(', ')}` };
}

function quickCheck(db: Database): { ok: boolean; detail: string } {
  try {
    const rows = db.pragma('quick_check') as Array<{ quick_check: string }>;
    const detail = rows.map((row) => row.quick_check).join('; ') || 'no result';
    return { ok: rows.length === 1 && rows[0]?.quick_check === 'ok', detail };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

/** Light startup probes. Emits system.preflight and never pauses the queue. */
export async function runPreflight(
  deps: { db: Database; config: FactoryConfig },
  rootDir = process.cwd(),
): Promise<PreflightResult> {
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

  // Validate default model against opencode API
  const defaultModel = deps.config.model;
  const modelValidation = await validateModelWithApi(deps.config, defaultModel);
  if (modelValidation.valid) {
    add('model.default', true, `default model "${defaultModel}" available`);
  } else {
    const fallback = await pickAvailableModel(deps.config, defaultModel);
    if (fallback) {
      add('model.default', false, `default model "${defaultModel}" not found; fallback to "${fallback}"`, false);
      // Update config default model
      deps.config.model = fallback;
    } else {
      const available = modelValidation.availableModels.join(', ') || 'none';
      add('model.default', false, `default model "${defaultModel}" not found; available: ${available}`, false);
    }
  }

  let freeMb = 0;
  try {
    const stat = statfsSync(rootDir);
    freeMb = Math.round((stat.bavail * stat.bsize) / (1024 * 1024));
  } catch {
    freeMb = 0;
  }
  add('disk', freeMb >= MIN_DISK_MB, `${freeMb} MB free; ${MIN_DISK_MB} MB required`);
  add('disk-projection', freeMb >= MIN_DISK_MB * 2, `${freeMb} MB free; projected floor ${MIN_DISK_MB * 2} MB`, false);

  const models = listModels(deps.db).filter((model) => model.enabled);
  add('models', models.length > 0, `${models.length} enabled model(s)`);

  const projects = deps.db.prepare('SELECT repo_path FROM projects ORDER BY created_at')
    .all() as unknown as Array<{ repo_path: string }>;
  const repos = checkRepoRoots(projects.map((project) => project.repo_path));
  add('repos', repos.ok, repos.detail, false);

  const dataDir = dirname(resolveDbPath());
  const writable = probeWritableDir(dataDir);
  add('datadir', writable.ok, writable.detail, false);

  const integrity = quickCheck(deps.db);
  add('sqlite', integrity.ok, integrity.detail, false);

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
