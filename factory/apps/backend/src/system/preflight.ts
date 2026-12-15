import { spawnSync } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { BLOCKED_AVAILABILITY } from '@factory/shared';
import { eq } from 'drizzle-orm';
import { env, paths } from '../config';
import { db } from '../db/client';
import { errorMessage } from '../errors';
import * as t from '../db/schema';
import { childEnv } from '../executions/adapter';
import { currentBranch, isRepoRoot, statusPorcelain } from '../git/ops';
import { securitySnapshot } from './security';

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

let last: PreflightResult | null = null;

function check(
  checks: PreflightCheck[],
  name: string,
  ok: boolean,
  detail: string,
  critical = true,
) {
  checks.push({ name, ok, critical, detail });
}

export function runPreflight(): PreflightResult {
  const checks: PreflightCheck[] = [];

  const git = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 5_000 });
  check(checks, 'git', git.status === 0, (git.stdout || git.stderr).trim() || 'missing');

  const opencode = spawnSync(env.OPENCODE_BIN, ['--version'], {
    encoding: 'utf8',
    env: childEnv(),
    timeout: 5_000,
  });
  check(
    checks,
    'opencode',
    opencode.status === 0,
    (opencode.stdout || opencode.stderr || opencode.error?.message || 'missing').trim(),
  );

  let freeMb = 0;
  try {
    const stat = statfsSync(paths.root);
    freeMb = Math.round((stat.bavail * stat.bsize) / (1024 * 1024));
  } catch {
    freeMb = 0;
  }
  check(
    checks,
    'disk',
    freeMb >= env.MIN_DISK_MB,
    `${freeMb} MB free; ${env.MIN_DISK_MB} MB required`,
  );

  const models = db.select().from(t.models).all()
    .filter((model) => model.enabled && !BLOCKED_AVAILABILITY.includes(model.availability));
  check(checks, 'models', models.length > 0, `${models.length} available model(s)`);

  const projects = db.select().from(t.projects).all();
  for (const project of projects) {
    let tree = false;
    let dirty = false;
    let branch: string | null = null;
    let gitError = '';
    try {
      tree = isRepoRoot(project.repoPath);
      dirty = tree && statusPorcelain(project.repoPath) !== '';
      branch = tree ? currentBranch(project.repoPath) : null;
    } catch (error) {
      gitError = errorMessage(error);
    }
    check(
      checks,
      `repo:${project.name}`,
      tree && !dirty && !gitError,
      gitError || (!tree ? 'not a git repository root'
        : dirty ? 'dirty work tree'
        : `branch ${branch ?? '(detached)'}`),
      !tree || dirty || !!gitError,
    );
  }

  // Non-critical since the 0.0.0.0 default bind (operator direction
  // 2026-12-14, R7): a tokenless LAN bind warns here instead of
  // failing preflight on every boot; loopback/token still read ok.
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(env.HOST);
  check(
    checks,
    'auth',
    !!env.FACTORY_TOKEN || loopback,
    loopback ? 'loopback bind'
      : env.FACTORY_TOKEN ? 'token set'
        : 'LAN bind without token — anyone on this network can control '
          + 'the factory; set FACTORY_TOKEN (openssl rand -hex 32) to '
          + 'require one, or HOST=127.0.0.1 for loopback only',
    false,
  );

  for (const item of securitySnapshot()) {
    check(
      checks,
      item.name,
      item.ok,
      item.detail,
      env.REQUIRE_ISOLATION || item.name === 'non-root user',
    );
  }

  const result: PreflightResult = {
    ok: checks.every((item) => item.ok || !item.critical),
    at: new Date().toISOString(),
    checks,
  };
  last = result;

  db.delete(t.settings).where(eq(t.settings.key, 'preflight')).run();
  db.insert(t.settings).values({ key: 'preflight', value: result }).run();
  return result;
}

export function preflightSnapshot(): PreflightResult | null {
  if (last) return last;
  const row = db.select().from(t.settings).where(eq(t.settings.key, 'preflight')).get();
  if (!row) return null;
  last = row.value as PreflightResult;
  return last;
}
