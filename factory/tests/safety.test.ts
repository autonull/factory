import { execFileSync, spawnSync } from 'node:child_process';
import { symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createRepo, enqueue, loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();

describe('git shim', () => {
  it('blocks destructive commands and allows normal ones', async () => {
    const { isBlockedGitArgs } = await import('../apps/backend/src/git/shim');
    expect(isBlockedGitArgs(['push'])).toBe(true);
    expect(isBlockedGitArgs(['-C', '/repo', 'push', 'origin', 'main'])).toBe(true);
    // Global options with separate values must not hide the command.
    expect(isBlockedGitArgs(['--namespace', 'x', 'push', 'origin', 'main'])).toBe(true);
    expect(isBlockedGitArgs(['--super-prefix', 'x', 'reset', '--hard'])).toBe(true);
    expect(isBlockedGitArgs(['--git-dir', '/r/.git', 'push'])).toBe(true);
    expect(isBlockedGitArgs(['reset', '--hard'])).toBe(true);
    expect(isBlockedGitArgs(['clean', '-fd'])).toBe(true);
    expect(isBlockedGitArgs(['rebase', 'main'])).toBe(true);
    expect(isBlockedGitArgs(['remote', 'set-url', 'origin', 'x'])).toBe(true);
    expect(isBlockedGitArgs(['branch', '-D', 'main'])).toBe(true);
    expect(isBlockedGitArgs(['gc', '--prune'])).toBe(true);

    expect(isBlockedGitArgs(['status'])).toBe(false);
    expect(isBlockedGitArgs(['commit', '-m', 'ok'])).toBe(false);
    expect(isBlockedGitArgs(['log', '--oneline'])).toBe(false);
  });

  it('writes an executable shim that forwards git and blocks push', async () => {
    const { ensureGitShim } = await import('../apps/backend/src/git/shim');
    const dir = ensureGitShim();
    expect(dir).not.toBeNull();
    const shim = join(dir!, 'git');

    const version = spawnSync(shim, ['--version'], { encoding: 'utf8' });
    expect(version.status).toBe(0);
    expect(version.stdout).toContain('git version');

    const push = spawnSync(shim, ['push', 'origin', 'main'], { encoding: 'utf8' });
    expect(push.status).toBe(1);
    expect(push.stderr).toContain('blocked destructive git command');
  });
});

describe('start state', () => {
  it('starts paused', async () => {
    const { systemState } = await import('../apps/backend/src/system/state');
    expect(systemState.isPaused()).toBe(true);
    systemState.resume();
    expect(systemState.isPaused()).toBe(false);
    systemState.start();
    expect(systemState.isPaused()).toBe(true);
  });
});

describe('security preflight', () => {
  it('reports non-root, container, egress, and secret checks', async () => {
    const { securitySnapshot } = await import('../apps/backend/src/system/security');
    const checks = securitySnapshot();
    expect(checks.map((check) => check.name)).toEqual([
      'non-root user', 'container', 'egress', 'secrets',
    ]);
    expect(checks.every((check) => typeof check.ok === 'boolean')).toBe(true);
  });

  it('includes security checks in the preflight result', async () => {
    await loadModules();
    const { runPreflight } = await import('../apps/backend/src/system/preflight');
    const result = runPreflight();
    const names = result.checks.map((check) => check.name);
    expect(names).toContain('non-root user');
    expect(names).toContain('egress');
    expect(names).toContain('secrets');
  });

  it('auth check is never critical: tokenless LAN bind warns instead of failing preflight', async () => {
    await loadModules();
    const { runPreflight } = await import('../apps/backend/src/system/preflight');
    const auth = runPreflight().checks.find((check) => check.name === 'auth');
    expect(auth).toBeTruthy();
    expect(auth!.critical).toBe(false);
  });
});

describe('execution guards', () => {
  it('blocks a dirty work tree', async () => {
    const harness = await loadModules();
    const repo = createRepo({ 'TODO.md': '# Task\n- [ ] do\n' });
    writeFileSync(join(repo, 'dirty.txt'), 'uncommitted\n');
    const projectId = harness.projects.registerProject({ repoPath: repo }).id;
    enqueue(harness, projectId, ['TODO.md']);
    const blocked = await driveToBlocked(harness, projectId);
    expect(blocked.state).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, projectId))
      .all().map((row) => row.reason)).toContain('dirty_worktree');
  });

  it('allows work on the default branch', async () => {
    const harness = await loadModules();
    const { completionAdapter } = await import('./harness');
    harness.setAdapter(completionAdapter());
    const repo = createRepo({ 'TODO.md': '# Task\n- [ ] do\n' });
    const heads = execFileSync('git', [
      '-C', repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads',
    ], { encoding: 'utf8' }).trim().split('\n');
    const base = heads.find((branch) => ['main', 'master'].includes(branch));
    expect(base).toBeTruthy();
    execFileSync('git', ['-C', repo, 'checkout', '--quiet', base!]);

    const projectId = harness.projects.registerProject({ repoPath: repo }).id;
    enqueue(harness, projectId, ['TODO.md']);

    const { db, schema: t, handlers } = harness;
    const load = () => db.select().from(t.projects)
      .where(eq(t.projects.id, projectId)).get()!;
    await handlers.onIdle(load());
    await handlers.onSelecting(load());
    await handlers.onPreparing(load());

    expect(load().state).toBe('executing');
    expect(db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, projectId))
      .all().map((row) => row.reason)).not.toContain('default_branch');
  });
});

describe('symlinked repositories', () => {
  it('treats a symlink to a repo root as the repo root and dedupes registration', async () => {
    const harness = await loadModules();
    const real = createRepo({ 'TODO.md': '# Task\n- [ ] do\n' });
    const link = join(real, '..', `repo-link-${Date.now()}`);
    symlinkSync(real, link, 'dir');

    const { isRepoRoot, canonicalPath } = await import('../apps/backend/src/git/ops');
    expect(isRepoRoot(link)).toBe(true);
    expect(canonicalPath(link)).toBe(canonicalPath(real));

    const viaLink = harness.projects.registerProject({ repoPath: link });
    expect(viaLink.repoPath).toBe(canonicalPath(real));

    const viaReal = harness.projects.registerProject({ repoPath: real });
    expect(viaReal.id).toBe(viaLink.id);

    const all = harness.db.select().from(harness.schema.projects).all();
    expect(all.filter((project) => canonicalPath(project.repoPath) === canonicalPath(real)))
      .toHaveLength(1);
  });
});

async function driveToBlocked(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
) {
  const { handlers } = harness;
  for (let step = 0; step < 20; step += 1) {
    const project = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, projectId))
      .get();
    if (!project) throw new Error('project disappeared');
    if (project.state === 'blocked') return project;
    switch (project.state) {
      case 'idle':
        await handlers.onIdle(project);
        break;
      case 'selecting':
        await handlers.onSelecting(project);
        break;
      case 'preparing':
        await handlers.onPreparing(project);
        break;
      default:
        throw new Error(`unexpected state ${project.state}`);
    }
  }
  throw new Error('project did not block');
}
