import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createRepo, loadModules, testDbPath, registerRepo } from './harness';

process.env.DB_PATH = testDbPath();

describe('prompt jobs', () => {
  it('seeds built-in jobs idempotently', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'README.md': '# Empty\n' });

    // Registration itself seeds the built-ins (no editor screen);
    // an explicit re-seed is then a no-op.
    const atRegister = harness.methods.callMethod('promptJob.list', {
      projectId: project.id,
    }) as Array<{ name: string }>;
    expect(atRegister).toHaveLength(5);

    const first = harness.methods.callMethod('promptJob.seed', {
      id: project.id,
    }) as { created: number; updated: number; skipped: number };
    expect(first).toEqual({ created: 0, updated: 0, skipped: 5 });

    const second = harness.methods.callMethod('promptJob.seed', {
      id: project.id,
    }) as { created: number; updated: number; skipped: number };
    expect(second).toEqual({ created: 0, updated: 0, skipped: 5 });

    const jobs = harness.methods.callMethod('promptJob.list', {
      projectId: project.id,
    }) as Array<{ name: string; prompt: string }>;
    expect(jobs.map((job) => job.name)).toContain('Implement plan');
    expect(jobs.map((job) => job.name)).toContain('UI/UX audit and polish');
    expect(jobs.find((job) => job.name === 'Implement plan')?.prompt)
      .toContain('{{task.plan}}');
  });

  it('syncs seed-named prompt/description from config on re-seed', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'README.md': '# Empty\n' });
    const jobs = harness.methods.callMethod('promptJob.list', {
      projectId: project.id,
    }) as Array<{ id: string; name: string }>;
    const builtin = jobs.find((job) => job.name === 'Implement plan')!;

    // Simulate an older config: stale prompt/description, operator-disabled.
    harness.db.update(harness.schema.maintenanceJobs)
      .set({ prompt: 'STALE PROMPT', description: 'stale', enabled: false })
      .where(eq(harness.schema.maintenanceJobs.id, builtin.id))
      .run();
    const custom = harness.methods.callMethod('promptJob.create', {
      projectId: project.id, name: 'Mine', prompt: 'STALE PROMPT', schedule: 'manual',
    }) as { id: string };

    const result = harness.methods.callMethod('promptJob.seed', {
      id: project.id,
    }) as { created: number; updated: number; skipped: number };
    expect(result).toEqual({ created: 0, updated: 1, skipped: 4 });

    const after = harness.methods.callMethod('promptJob.list', {
      projectId: project.id,
    }) as Array<{ id: string; name: string; prompt: string; description: string; enabled: boolean }>;
    const synced = after.find((job) => job.id === builtin.id)!;
    expect(synced.prompt).not.toContain('STALE PROMPT');
    expect(synced.prompt).toContain('{{task.plan}}');
    expect(synced.description).not.toBe('stale');
    // Operator-set fields survive the sync; non-seed jobs are untouched.
    expect(synced.enabled).toBe(false);
    expect(after.find((job) => job.id === custom.id)?.prompt).toBe('STALE PROMPT');

    const again = harness.methods.callMethod('promptJob.seed', {
      id: project.id,
    }) as { created: number; updated: number; skipped: number };
    expect(again).toEqual({ created: 0, updated: 0, skipped: 5 });
  });

  it('runs a job queued times with an optional plan file', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Plan\n- [ ] work\n' });
    const job = harness.methods.callMethod('promptJob.create', {
      projectId: project.id,
      name: 'Refactor',
      prompt: 'Refactor {{task.plan}}.',
      schedule: 'manual',
    }) as { id: string };

    const created = harness.methods.callMethod('promptJob.run', {
      id: job.id,
      planPath: 'TODO.md',
      repeat: 2,
    }) as Array<{ id: string; kind: string; path: string; status: string; queuePosition: number }>;
    expect(created).toHaveLength(2);
    expect(created.map((task) => task.path)).toEqual(['TODO.md', 'TODO.md']);
    expect(created.map((task) => task.status)).toEqual(['pending', 'pending']);
    expect(created[1]!.queuePosition).toBe(created[0]!.queuePosition + 1);

    expect(() => harness.methods.callMethod('promptJob.delete', {
      id: job.id,
    })).toThrow();

    for (const task of created) {
      harness.methods.callMethod('task.skip', { id: task.id });
    }
    expect(harness.methods.callMethod('promptJob.delete', { id: job.id })).toBe(true);
  });

  it('previews prompts and reports unknown variables', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Plan\n- [ ] work\n' });

    const result = harness.methods.callMethod('prompt.preview', {
      projectId: project.id,
      template: 'continue',
      prompt: 'Hi {{project.name}} plan={{task.plan}} oops={{nope}}',
      planPath: 'TODO.md',
    }) as { prompt: string; unknown: string[] };
    expect(result.unknown).toEqual(['nope']);
    expect(result.prompt).toContain(`Hi ${project.name}`);
    expect(result.prompt).toContain('plan=TODO.md');
    expect(result.prompt).toContain('oops=');
  });

  it('retry resets the counters that blocked a task', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Plan\n- [ ] work\n' });
    const task = harness.methods.callMethod('task.create', {
      projectId: project.id,
      path: 'TODO.md',
    }) as { id: string };

    harness.db.update(harness.schema.tasks).set({
      status: 'blocked',
      continuationCount: 99,
      failureCount: 3,
      reviewCount: 2,
    }).where(eq(harness.schema.tasks.id, task.id)).run();

    const retried = harness.methods.callMethod('task.retry', {
      id: task.id,
    }) as { status: string; continuationCount: number; failureCount: number; reviewCount: number };
    expect(retried.status).toBe('pending');
    expect(retried.continuationCount).toBe(0);
    expect(retried.failureCount).toBe(0);
    expect(retried.reviewCount).toBe(0);
  });

  it('prefers a prompt job model over queue order', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'README.md': '# Empty\n' });
    const { addModel, addProvider } = await import('../apps/backend/src/models/service');
    const { selector } = await import('../apps/backend/src/models/selector');
    const provider = addProvider({ name: 'preferred-provider', maxConcurrency: 2 }) as { id: string };
    const preferred = addModel({
      providerId: provider.id,
      identifier: 'preferred-provider/strong-model',
      priority: 999,
      enabled: true,
    }) as { id: string };

    expect(selector.select(project, preferred.id)?.modelId).toBe(preferred.id);
    expect(selector.select(project)?.modelId).not.toBe(preferred.id);
  });

  it('pins per-run agents and resolves prompt-job agents', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Plan\n- [ ] work\n' });

    const created = harness.methods.callMethod('task.createPrompt', {
      projectId: project.id,
      prompt: 'Summarize this.',
      agent: 'plan',
    }) as Array<{ meta: Record<string, unknown> }>;
    expect(created[0]!.meta.agent).toBe('plan');

    const job = harness.methods.callMethod('promptJob.create', {
      projectId: project.id,
      name: 'Nightly audit',
      prompt: 'Audit the repo.',
      agent: 'crunch',
    }) as { id: string; meta: Record<string, unknown> };
    expect(job.meta.agent).toBe('crunch');

    const { preferredAgent, jobMeta } = await import('../apps/backend/src/maintenance/service');
    expect(jobMeta(job).agent).toBe('crunch');
    expect(preferredAgent({ maintenanceJobId: job.id })).toBe('crunch');
    expect(preferredAgent({ maintenanceJobId: null })).toBeNull();
  });

  it('queues a one-off prompt with snapshot text', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Plan\n- [ ] work\n' });

    const created = harness.methods.callMethod('task.createPrompt', {
      projectId: project.id,
      prompt: 'Do the custom thing for {{task.plan}}.',
      planPath: 'TODO.md',
      requireCommit: false,
    }) as Array<{ id: string; kind: string; path: string; meta: Record<string, unknown> }>;
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      kind: 'maintenance',
      path: 'TODO.md',
      meta: { promptJobName: 'One-off prompt', requireCommit: false },
    });
    expect(created[0]!.meta.promptOverride).toContain('custom thing');

    const { buildPrompt } = await import('../apps/backend/src/prompts/build');
    const row = harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.id, created[0]!.id)).get()!;
    const rendered = buildPrompt({
      project,
      task: row,
      execution: { template: 'maintenance' } as never,
    });
    expect(rendered).toContain('custom thing');
    expect(rendered).toContain('TODO.md');
  });

  it('exposes built-in templates and quick prompts', async () => {
    const harness = await loadModules();

    const builtins = harness.methods.callMethod('promptJobs.builtins', {}) as Array<{
      name: string; description: string; prompt: string;
    }>;
    expect(builtins.length).toBeGreaterThanOrEqual(5);
    for (const template of builtins) {
      expect(template.name).toBeTruthy();
      expect(template.prompt.trim()).toBeTruthy();
    }
    expect(builtins.map((t) => t.name)).toContain('Implement plan');
    expect(builtins.map((t) => t.name)).toContain('UI/UX audit and polish');
    const alias = harness.methods.callMethod('promptJob.builtins', {}) as unknown[];
    expect(alias).toHaveLength(builtins.length);

    const quick = harness.methods.callMethod('prompt.quickList', {}) as Array<{
      name: string; prompt: string; requireCommit: boolean;
    }>;
    expect(quick.length).toBeGreaterThanOrEqual(1);
    const summarize = quick.find((entry) => entry.name === 'Summarize status');
    expect(summarize?.requireCommit).toBe(false);
    expect(summarize?.prompt).toContain('TODO');
  });

  it('queues a front one-off prompt ahead of pending work', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'TODO.md': '# Plan\n- [ ] work\n' });
    const queued = harness.methods.callMethod('task.create', {
      projectId: project.id, path: 'TODO.md',
    }) as { id: string; queuePosition: number };

    const front = harness.methods.callMethod('task.createPrompt', {
      projectId: project.id,
      prompt: 'Summarize status without edits.',
      name: 'Summarize status',
      requireCommit: false,
      front: true,
      repeat: 2,
    }) as Array<{ queuePosition: number; meta: Record<string, unknown> }>;
    expect(front).toHaveLength(2);
    expect(front[1]!.queuePosition).toBe(front[0]!.queuePosition + 1);
    expect(front[0]!.meta.requireCommit).toBe(false);

    const after = harness.methods.callMethod('project.tasks', {
      id: project.id,
    }) as Array<{ id: string; status: string; queuePosition: number }>;
    const pending = after.filter((t) => t.status === 'pending')
      .toSorted((a, b) => a.queuePosition - b.queuePosition);
    const queuedAfter = pending.find((t) => t.id === queued.id);
    expect(front[0]!.queuePosition).toBeLessThan(queuedAfter!.queuePosition);
    expect(front[1]!.queuePosition).toBeLessThan(queuedAfter!.queuePosition);
    expect(pending.map((t) => t.queuePosition)).toEqual(
      pending.map((t) => t.queuePosition).toSorted((a, b) => a - b),
    );
    expect(new Set(pending.map((t) => t.queuePosition)).size).toBe(pending.length);
    expect(pending[pending.length - 1]!.id).toBe(queued.id);
  });

  it('reports branch, head commit, and dirty state', async () => {
    const harness = await loadModules();
    const repo = createRepo({ 'README.md': '# Empty\n' });
    const project = harness.projects.registerProject({ repoPath: repo });

    const clean = harness.methods.callMethod('project.git', {
      id: project.id,
    }) as { branch: string; dirty: boolean; head: { shortSha: string | null } };
    expect(clean.branch).toBe('factory-test');
    expect(clean.dirty).toBe(false);
    expect(clean.head.shortSha).toBeTruthy();

    writeFileSync(join(repo, 'dirty.txt'), 'x\n');
    const dirty = harness.methods.callMethod('project.git', {
      id: project.id,
    }) as { dirty: boolean; dirtyFiles: string[] };
    expect(dirty.dirty).toBe(true);
    expect(dirty.dirtyFiles).toHaveLength(1);
  });

  it('allows no-commit prompt jobs and clean no-op runs', async () => {
    const harness = await loadModules();
    const repo = createRepo({ 'README.md': '# Empty\n' });
    const project = harness.projects.registerProject({ repoPath: repo });
    const { associateCommits } = await import('../apps/backend/src/git/associate');
    const { headSha } = await import('../apps/backend/src/git/ops');
    const { createMaintenance, runMaintenance } = await import('../apps/backend/src/maintenance/service');
    const execution = { baseSha: headSha(repo) } as never;

    const strict = createMaintenance({
      projectId: project.id, name: 'strict', prompt: 'Work.', schedule: 'manual',
    });
    const relaxed = createMaintenance({
      projectId: project.id, name: 'relaxed', prompt: 'Observe.',
      schedule: 'manual', requireCommit: false,
    });

    // Clean tree, nothing changed: no commit needed either way.
    const [strictTask] = runMaintenance(strict!.id);
    expect(associateCommits(project, strictTask!, execution).kind).toBe('ok');

    // Dirty tree, no commit: strict blocks, relaxed warns and passes.
    writeFileSync(join(repo, 'change.txt'), 'uncommitted\n');
    expect(associateCommits(project, strictTask!, execution).kind).toBe('intervention');
    const [relaxedTask] = runMaintenance(relaxed!.id);
    expect(associateCommits(project, relaxedTask!, execution).kind).toBe('ok');
  });
});
