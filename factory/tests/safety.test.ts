import { execFileSync, spawnSync } from 'node:child_process';
import { symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createRepo, driveToState, enqueue, loadModules, registerRepo, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();
// Default is now unpaused (START_PAUSED=false); pin the explicit
// safety switch so this suite keeps testing the paused path.
process.env.START_PAUSED = 'true';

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

  it('enforces the same blocklist in the emitted script for every case', async () => {
    const { ensureGitShim } = await import('../apps/backend/src/git/shim');
    const dir = ensureGitShim();
    expect(dir).not.toBeNull();
    const shim = join(dir!, 'git');
    const repo = createRepo({ 'TODO.md': '# t\n' });
    const blockedArgv: string[][] = [
      ['-C', repo, 'push', 'origin', 'main'],
      ['-C', repo, 'reset', '--hard'],
      ['-C', repo, 'clean', '-fd'],
      ['-C', repo, 'gc', '--prune'],
      ['-C', repo, 'rebase', 'main'],
      ['-C', repo, 'branch', '-D', 'x'],
      ['-C', repo, 'remote', 'set-url', 'origin', 'x'],
    ];
    for (const argv of blockedArgv) {
      const result = spawnSync(shim, argv, { encoding: 'utf8' });
      expect(result.status, argv.join(' ')).toBe(1);
      expect(result.stderr).toContain('blocked destructive git command');
    }
    const status = spawnSync(shim, ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' });
    expect(status.status).toBe(0);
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
    const result = await runPreflight();
    const names = result.checks.map((check) => check.name);
    expect(names).toContain('non-root user');
    expect(names).toContain('egress');
    expect(names).toContain('secrets');
  });

  it('reports a missing git binary as a failed check instead of throwing', async () => {
    await loadModules();
    const { runPreflight } = await import('../apps/backend/src/system/preflight');
    const savedPath = process.env.PATH;
    process.env.PATH = '';
    try {
      const result = await runPreflight();
      const git = result.checks.find((check) => check.name === 'git');
      expect(git).toBeTruthy();
      expect(git!.ok).toBe(false);
      expect(git!.detail).toBeTruthy();
    } finally {
      process.env.PATH = savedPath;
    }
  });

  it('auth check is never critical: tokenless LAN bind warns instead of failing preflight', async () => {
    await loadModules();
    const { runPreflight } = await import('../apps/backend/src/system/preflight');
    const result = await runPreflight();
    const auth = result.checks.find((check) => check.name === 'auth');
    expect(auth).toBeTruthy();
    expect(auth!.critical).toBe(false);
  });

  it('fills missing config defaults on rows registered before a field existed', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' });
    const row = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id)).get()!;
    const legacy = { ...row.config } as Record<string, unknown>;
    delete legacy.maxTurnsPerRun;
    delete legacy.maxTurnsPerItem;
    harness.db.update(harness.schema.projects).set({ config: legacy as unknown as typeof row.config })
      .where(eq(harness.schema.projects.id, project.id)).run();
    const { loadProject } = await import('../apps/backend/src/db/queries');
    const loaded = loadProject(project.id)!;
    expect(loaded.config.maxTurnsPerRun).toBe(6);
    expect(loaded.config.maxTurnsPerItem).toBe(3);
  });

  it('reports a dirty repo as a warning so mid-task lanes can resume', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' });
    writeFileSync(join(project.repoPath, 'partial.txt'), 'from a timed-out turn\n');
    const { runPreflight } = await import('../apps/backend/src/system/preflight');
    const result = await runPreflight();
    const repo = result.checks.find((check) => check.name === `repo:${project.name}`);
    const dirty = result.checks.find((check) => check.name === `repo-dirty:${project.name}`);
    expect(repo?.ok).toBe(true);
    expect(dirty?.ok).toBe(false);
    expect(dirty?.critical).toBe(false);
  });
});

describe('execution guards', () => {
  it('blocks a dirty work tree', async () => {
    const harness = await loadModules();
    const repo = createRepo({ 'TODO.md': '# Turn\n- [ ] do\n' });
    writeFileSync(join(repo, 'dirty.txt'), 'uncommitted\n');
    const projectId = harness.projects.registerProject({ repoPath: repo }).id;
    enqueue(harness, projectId, ['TODO.md']);
    const blocked = await driveToState(harness, projectId, 'blocked');
    expect(blocked.state).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, projectId))
      .all().map((row) => row.reason)).toContain('dirty_worktree');
  });

  it('allows work on the default branch', async () => {
    const harness = await loadModules();
    const { completionAdapter } = await import('./harness');
    harness.setAdapter(completionAdapter());
    const repo = createRepo({ 'TODO.md': '# Turn\n- [ ] do\n' });
    const heads = execFileSync('git', [
      '-C', repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads',
    ], { encoding: 'utf8' }).trim().split('\n');
    const base = heads.find((branch) => ['main', 'master'].includes(branch));
    expect(base).toBeTruthy();
    execFileSync('git', ['-C', repo, 'checkout', '--quiet', base!]);

    const projectId = harness.projects.registerProject({ repoPath: repo }).id;
    enqueue(harness, projectId, ['TODO.md']);

    const { db, schema: t } = harness;
    await driveToState(harness, projectId, 'executing');
    const load = () => db.select().from(t.projects)
      .where(eq(t.projects.id, projectId)).get()!;

    expect(load().state).toBe('executing');
    expect(db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, projectId))
      .all().map((row) => row.reason)).not.toContain('default_branch');
  });
});

describe('symlinked repositories', () => {
  it('treats a symlink to a repo root as the repo root and dedupes registration', async () => {
    const harness = await loadModules();
    const real = createRepo({ 'TODO.md': '# Turn\n- [ ] do\n' });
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

