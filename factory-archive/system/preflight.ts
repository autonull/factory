import { spawnSync } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { BLOCKED_AVAILABILITY } from '@factory/shared';
import { env, paths } from '../config';
import { db } from '../db/client';
import { getSetting, setSetting } from '../db/queries';
import { errorMessage } from '../errors';
import * as t from '../db/schema';
import { childEnv } from '../executions/adapter';
import { currentBranch, isRepoRoot, statusPorcelain } from '../git/ops';
import { securitySnapshot } from './security';
import { fetch } from 'undici'; // for egress probe

interface PreflightCheck {
  name: string;
  ok: boolean;
  critical: boolean;
  detail: string;
}

interface PreflightResult {
  ok: boolean;
  at: string;
  checks: PreflightCheck[];
}

let last: PreflightResult | null = null;

/** Minimal semver check: returns true if version satisfies range like ">=1.0.0". */
function semverSatisfies(version: string, range: string): boolean {
  const v = version.replace(/^v/, '').split('.').map(Number);
  if (v.length < 3 || v.some(isNaN)) return false;
  if (range.startsWith('>=')) {
    const min = range.slice(2).split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      const current = v[i] ?? 0;
      const required = min[i] ?? 0;
      if (current > required) return true;
      if (current < required) return false;
    }
    return true; // equal
  }
  return false;
}

function check(
  checks: PreflightCheck[],
  name: string,
  ok: boolean,
  detail: string,
  critical = true,
) {
  checks.push({ name, ok, critical, detail });
}

/** Probe provider endpoint connectivity. */
async function probeEgress(models: Array<{ providerId: string; identifier: string }>): Promise<{ ok: boolean; detail: string }> {
  if (models.length === 0) return { ok: false, detail: 'no models to probe' };
  // Use the first enabled model's provider for the probe
  const provider = models[0]!.providerId;
  const probeUrl = provider === 'kilo'
    ? 'https://openrouter.ai/api/v1/models'
    : provider === 'anthropic'
      ? 'https://api.anthropic.com/v1/messages'
      : provider === 'openai'
        ? 'https://api.openai.com/v1/models'
        : `https://${provider}.com/health`;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.EGRESS_PROBE_TIMEOUT_MS);
    const response = await fetch(probeUrl, { method: 'HEAD', signal: controller.signal });
    clearTimeout(timeout);
    if (response.ok) {
      return { ok: true, detail: `provider ${provider} reachable (${response.status})` };
    }
    return { ok: false, detail: `provider ${provider} returned ${response.status}` };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, detail: `provider ${provider} probe timeout (${env.EGRESS_PROBE_TIMEOUT_MS}ms)` };
    }
    return { ok: false, detail: `provider ${provider} probe failed: ${errorMessage(error)}` };
  }
}

export async function runPreflight(): Promise<PreflightResult> {
  const checks: PreflightCheck[] = [];

  const git = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 5_000 });
  check(
    checks,
    'git',
    git.status === 0,
    (git.stdout || git.stderr || git.error?.message || 'missing').trim(),
  );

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

  // opencode version check (warn if below minimum; non-critical)
  const opencodeVersion = (opencode.stdout || '').trim().split('\n')[0] ?? '';
  const minVersion = env.OPENCODE_MIN_VERSION;
  const versionOk = semverSatisfies(opencodeVersion, `>=${minVersion}`);
  check(
    checks,
    'opencode-version',
    versionOk,
    versionOk
      ? `version ${opencodeVersion} (>= ${minVersion})`
      : `version ${opencodeVersion} < minimum ${minVersion} — some features may not work`,
    false,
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

  // Disk growth projection (warn if projected > 50% free; non-critical)
  const projectedGrowthMb = env.DISK_GROWTH_MB_PER_DAY;
  const projectedFreeMb = freeMb - projectedGrowthMb;
  const projectionOk = projectedFreeMb >= freeMb / 2;
  check(
    checks,
    'disk-projection',
    projectionOk,
    projectionOk
      ? `~${projectedGrowthMb} MB/day growth → ${projectedFreeMb} MB free in 24h (OK)`
      : `~${projectedGrowthMb} MB/day growth → ${projectedFreeMb} MB free in 24h (< 50% of current) — may run out`,
    false,
  );

  const models = db.select().from(t.models).all()
    .filter((model) => model.enabled && !BLOCKED_AVAILABILITY.includes(model.availability));
  check(checks, 'models', models.length > 0, `${models.length} available model(s)`);

  // Egress probe: test provider endpoint connectivity (non-critical)
  const egressOk = await probeEgress(models);
  check(
    checks,
    'egress',
    egressOk.ok,
    egressOk.detail,
    false,
  );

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
      tree && !gitError,
      gitError || (!tree ? 'not a git repository root' : `branch ${branch ?? '(detached)'}`),
      !tree || !!gitError,
    );
    // Dirty is a warning, not a system pause: a timed-out or blocked turn
    // deliberately keeps its partial edits, and the per-turn clean-tree
    // gate already blocks a fresh first dispatch. Pausing every lane
    // because one repo is mid-task makes resume impossible.
    check(
      checks,
      `repo-dirty:${project.name}`,
      !dirty,
      dirty ? 'dirty work tree — commit or stash before the next fresh dispatch' : 'clean work tree',
      false,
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

  setSetting('preflight', result);
  return result;
}

export function preflightSnapshot(): PreflightResult | null {
  if (last) return last;
  const value = getSetting<PreflightResult>('preflight');
  if (!value) return null;
  last = value;
  return last;
}
