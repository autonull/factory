import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Execution } from '@factory/shared';
import type {
  AdapterRunOptions, AdapterRunResult,
} from '../apps/backend/src/executions/adapter';
import {completionAdapter, driveToState, enqueue, loadModules, nodeSuite, setProjectSuites, testDbPath, registerRepo} from './harness';

process.env.DB_PATH = testDbPath();

function reviewAdapter(prompts: string[], approveAfter: number) {
  const complete = completionAdapter();
  let continues = 0;
  let reviews = 0;
  return {
    async run(options: AdapterRunOptions): Promise<AdapterRunResult> {
      prompts.push(options.prompt);
      if (options.prompt.startsWith('Review the work')) {
        reviews += 1;
        const status = reviews >= approveAfter ? 'approved' : 'changes_requested';
        options.onEvent({
          kind: 'stdout',
          data: `STATUS: ${status}\nFix the edge case in the parser.\n`,
          ts: Date.now(),
        });
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      }

      continues += 1;
      if (continues === 1) return complete.run(options);
      writeFileSync(join(options.cwd, 'FIX.md'), '# fixed\n');
      execFileSync('git', ['-C', options.cwd, 'add', '-A']);
      execFileSync('git', ['-C', options.cwd, 'commit', '--quiet', '-m', 'fix: address review']);
      options.onEvent({ kind: 'stdout', data: 'applied review feedback\n', ts: Date.now() });
      options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
      return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
    },
  };
}

describe('review stage', () => {
  it('readVerdict uses the final STATUS line, not one quoted earlier', async () => {
    await loadModules();
    const { readVerdict } = await import('../apps/backend/src/review/service');
    const file = join(mkdtempSync(join(tmpdir(), 'factory-verdict-')), 'review.log');
    writeFileSync(file, [
      'I should end my reply with STATUS: approved if the work is good,',
      'or STATUS: changes_requested if it is not.',
      'Checking the parser edge case…',
      'STATUS: changes_requested',
      'Missing a null check in the parser.',
      '',
    ].join('\n'));
    expect(readVerdict({ outputRef: file } as unknown as Execution)).toEqual({
      outcome: 'changes_requested',
      feedback: 'Missing a null check in the parser.',
    });
  });


  it('feeds changes back into the next continue prompt, then approves', async () => {
    const harness = await loadModules();
    const prompts: string[] = [];
    harness.setAdapter(reviewAdapter(prompts, 2));

    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' }, { reviewPolicy: 'always', maxReviews: 3, verificationPolicy: 'none' });
    enqueue(harness, project.id, ['TODO.md']);

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');

    const task = harness.db.select().from(harness.schema.turns)
      .where(eq(harness.schema.turns.projectId, project.id))
      .get()!;
    expect(task.reviewCount).toBe(1);
    expect(task.meta.review?.outcome).toBe('approved');
    expect(task.meta.review?.feedback).toContain('Fix the edge case');
    expect(prompts.filter((prompt) => prompt.startsWith('Review the work'))).toHaveLength(2);
    expect(prompts.filter((prompt) => prompt.includes('Fix the edge case'))).toHaveLength(1);
  }, 20_000);

  it('blocks when the review limit is reached', async () => {
    const harness = await loadModules();
    harness.setAdapter(reviewAdapter([], 99));

    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' }, { reviewPolicy: 'always', maxReviews: 1, verificationPolicy: 'none' });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .all().map((row) => row.reason)).toContain('review_limit');
  }, 20_000);

  it('blocks when the review output has no status line', async () => {
    const harness = await loadModules();
    const complete = completionAdapter();
    harness.setAdapter({
      async run(options) {
        if (options.prompt.startsWith('Review the work')) {
          options.onEvent({ kind: 'stdout', data: 'looks fine to me\n', ts: Date.now() });
          options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
          return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
        }
        return complete.run(options);
      },
    });

    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' }, { reviewPolicy: 'always', maxReviews: 2, verificationPolicy: 'none' });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .all().map((row) => row.reason)).toContain('review_missing_status');
  }, 20_000);
});

describe('git policies', () => {
  it('commits factory_managed work only after verification passes', async () => {
    const harness = await loadModules();
    const { readFileSync } = await import('node:fs');
    harness.setAdapter({
      async run(options) {
        const match = options.prompt.match(/Turn file: (.+)/);
        if (match?.[1]) {
          const file = join(options.cwd, match[1].trim());
          writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- factory:status: complete -->\n`);
        }
        writeFileSync(join(options.cwd, 'CHANGE.md'), '# change\n');
        options.onEvent({ kind: 'stdout', data: 'left changes uncommitted\n', ts: Date.now() });
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      },
    });

    const project = registerRepo(harness, { 'package.json': '{}', 'TODO.md': '# Turn\n- [ ] do\n' }, { gitPolicy: 'factory_managed', verificationPolicy: 'required', verificationRequiredSuites: ['unit'], });
    enqueue(harness, project.id, ['TODO.md']);
    setProjectSuites(harness, project.id, [nodeSuite('console.log("Tests: 1 passed")')]);

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');
    const subject = execFileSync('git', ['-C', project.repoPath, 'log', '-1', '--format=%s'], {
      encoding: 'utf8',
    }).trim();
    expect(subject).toBe('factory: complete TODO.md');
  }, 20_000);

  it('trunk policy completes directly on the current branch and commits leftovers', async () => {
    const harness = await loadModules();
    const { readFileSync } = await import('node:fs');
    harness.setAdapter({
      async run(options) {
        const match = options.prompt.match(/Turn file: (.+)/);
        if (match?.[1]) {
          const file = join(options.cwd, match[1].trim());
          writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- factory:status: complete -->\n`);
        }
        writeFileSync(join(options.cwd, 'CHANGE.md'), '# change\n');
        options.onEvent({ kind: 'stdout', data: 'left changes uncommitted\n', ts: Date.now() });
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      },
    });

    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' }, { gitPolicy: 'trunk', verificationPolicy: 'none' });
    enqueue(harness, project.id, ['TODO.md']);

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id)).all()).toEqual([]);
    const subject = execFileSync('git', ['-C', project.repoPath, 'log', '-1', '--format=%s'], {
      encoding: 'utf8',
    }).trim();
    expect(subject).toBe('factory: complete TODO.md');
  }, 20_000);

  it('trunk policy commits each partial slice before the next continuation', async () => {
    const harness = await loadModules();
    const { readFileSync } = await import('node:fs');
    harness.setAdapter({
      async run(options) {
        const match = options.prompt.match(/Turn file: (.+)/);
        if (match?.[1]) {
          const file = join(options.cwd, match[1].trim());
          writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- factory:progress: 50% -->\n`);
        }
        writeFileSync(join(options.cwd, 'CHANGE.md'), '# partial slice\n');
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      },
    });

    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' }, {
      gitPolicy: 'trunk',
      verificationPolicy: 'none',
      maxTurnsPerItem: 1,
      maxTurnsPerRun: 1,
    });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    const subject = execFileSync('git', ['-C', project.repoPath, 'log', '-1', '--format=%s'], {
      encoding: 'utf8',
    }).trim();
    expect(subject).toBe('factory: slice TODO.md');
    const dirty = execFileSync('git', ['-C', project.repoPath, 'status', '--porcelain'], {
      encoding: 'utf8',
    }).trim();
    expect(dirty).toBe('');
    const task = harness.db.select().from(harness.schema.turns)
      .where(eq(harness.schema.turns.projectId, project.id)).get()!;
    expect(task.meta.commits?.length).toBeGreaterThan(0);
  }, 20_000);

  it('waits for human approval, then records the commit and completes', async () => {
    const harness = await loadModules();
    harness.setAdapter(completionAdapter());

    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' }, { gitPolicy: 'human_approval', verificationPolicy: 'none' });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    const intervention = harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .get()!;
    expect(intervention.reason).toBe('commit_approval_required');

    const resolved = harness.methods.callMethod('intervention.resolve', {
      id: intervention.id,
      status: 'resolved',
    }) as { status: string };
    expect(resolved.status).toBe('resolved');

    const task = harness.db.select().from(harness.schema.turns)
      .where(eq(harness.schema.turns.projectId, project.id))
      .get()!;
    expect(task.status).toBe('completed');
    expect(task.meta.commits?.length).toBeGreaterThan(0);

    const after = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id))
      .get()!;
    expect(after.state).toBe('idle');
    expect(after.currentTurnId).toBeNull();
  }, 20_000);

  it('requeues the active turn after resolving a commit_missing intervention', async () => {
    const harness = await loadModules();
    const { readFileSync } = await import('node:fs');
    harness.setAdapter({
      async run(options) {
        const match = options.prompt.match(/Turn file: (.+)/);
        if (match?.[1]) {
          const file = join(options.cwd, match[1].trim());
          writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- factory:status: complete -->\n`);
        }
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      },
    });
    const project = registerRepo(harness, { 'TODO.md': '# Turn\n- [ ] do\n' }, { verificationPolicy: 'none' });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    const intervention = harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id)).get()!;
    expect(intervention.reason).toBe('commit_missing');

    harness.methods.callMethod('intervention.resolve', { id: intervention.id, status: 'resolved' });
    const task = harness.db.select().from(harness.schema.turns)
      .where(eq(harness.schema.turns.projectId, project.id)).get()!;
    expect(task.status).toBe('pending');
    const after = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id)).get()!;
    expect(after.state).toBe('idle');
  }, 20_000);
});

describe('maintenance on idle', () => {
  it('creates and completes an on_idle maintenance task', async () => {
    const harness = await loadModules();
    const prompts: string[] = [];
    const complete = completionAdapter();
    harness.setAdapter({
      async run(options) {
        prompts.push(options.prompt);
        return complete.run(options);
      },
    });

    const project = registerRepo(harness, { 'README.md': '# Empty\n' }, { gitPolicy: 'factory_managed' });
    const { createMaintenance } = await import('../apps/backend/src/maintenance/service');
    createMaintenance({
      projectId: project.id,
      name: 'cleanup',
      description: 'Remove stale caches',
      prompt: 'Clean caches and update notices.',
      cooldownMinutes: 60,
    });

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');

    const task = harness.db.select().from(harness.schema.turns)
      .where(eq(harness.schema.turns.projectId, project.id))
      .get()!;
    expect(task.kind).toBe('maintenance');
    expect(task.status).toBe('completed');
    // Registration seeds the built-in jobs; scope to this test's own job.
    const job = harness.db.select().from(harness.schema.maintenanceJobs)
      .where(eq(harness.schema.maintenanceJobs.projectId, project.id))
      .all().find((row) => row.name === 'cleanup')!;
    expect(job.executionCount).toBe(1);
    expect(job.lastRunAt).not.toBeNull();
    expect(prompts.some((prompt) => prompt.includes('Clean caches and update notices.')))
      .toBe(true);
  }, 20_000);

  it('runs pending work in queue order, not by kind', async () => {
    const harness = await loadModules();
    const { db, schema: t, handlers } = harness;
    const projectId = registerRepo(harness, { 'README.md': '# Empty\n' }).id;
    const { createMaintenance } = await import('../apps/backend/src/maintenance/service');
    const { createTurn, reorderTurns } = await import('../apps/backend/src/turns/service');
    createMaintenance({
      projectId,
      name: 'cleanup',
      prompt: 'Clean caches.',
      cooldownMinutes: 60,
    });

    const project = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!;
    const maintenance = handlers.selectNextWork(project);
    expect(maintenance?.kind).toBe('maintenance');

    // Queued later, so it runs later — kind no longer jumps the queue.
    const todo = createTurn(projectId, { path: 'TODO-new.md' });
    expect(handlers.selectNextWork(project)?.kind).toBe('maintenance');

    reorderTurns({ projectId, turnId: todo.id, position: 0 });
    expect(handlers.selectNextWork(project)?.kind).toBe('todo');

    // Re-applying the same move rewrites nothing (updatedAt stamps stay).
    const stale = new Date('2026-01-01T00:00:00Z');
    db.update(t.turns).set({ updatedAt: stale })
      .where(eq(t.turns.projectId, projectId)).run();
    reorderTurns({ projectId, turnId: todo.id, position: 0 });
    for (const row of db.select().from(t.turns).where(eq(t.turns.projectId, projectId)).all()) {
      expect(row.updatedAt?.getTime()).toBe(stale.getTime());
    }
  });
});

