import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeProjectConfig, type Project, type Task } from '@factory/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { AdapterRunOptions } from '../apps/backend/src/executions/adapter';
import { deriveWork } from '../apps/backend/src/workitems/parse';
import {
  completionAdapter, createRepo, driveToState, enqueue, loadModules, registerRepo, testDbPath,
} from './harness';

process.env.DB_PATH = testDbPath();

function stubProject(repoPath: string, over: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'p1',
    repoPath,
    config: mergeProjectConfig({}),
    meta: {},
    ...over,
  } as Project;
}

function stubTask(over: Partial<Task> = {}): Task {
  return {
    id: 't1',
    projectId: 'p1',
    kind: 'todo',
    path: 'TODO.md',
    status: 'pending',
    continuationCount: 0,
    failureCount: 0,
    reviewCount: 0,
    executionCount: 0,
    currentExecutionId: null,
    maintenanceJobId: null,
    queuePosition: 0,
    meta: {},
    createdAt: null,
    updatedAt: null,
    ...over,
  } as Task;
}

describe('pre-dispatch gate chain (S3)', () => {
  it('clean first Fresh dispatch proceeds on every gate', async () => {
    const { preDispatchGates } = await import('../apps/backend/src/gates/service');
    const repo = createRepo({ 'TODO.md': '# T\n- [ ] do\n' });
    const decisions = preDispatchGates(stubProject(repo), stubTask(), { dispatch: 'fresh', dirtyFiles: [] });
    expect(decisions.map((d) => d.action)).toEqual(decisions.map(() => 'proceed'));
  });

  it('dirty tree blocks first dispatch (today\'s rule, §2.8.4); later turns inherit edits', async () => {
    const { preDispatchGates } = await import('../apps/backend/src/gates/service');
    const repo = createRepo({ 'TODO.md': '# T\n- [ ] do\n' });
    const project = stubProject(repo);
    const task = stubTask();
    for (const dispatch of ['fresh', 'continue', 'fork'] as const) {
      const decisions = preDispatchGates(project, task, { dispatch, dirtyFiles: ['x.ts'] });
      expect(decisions.find((d) => d.gate === 'cleanTreeOnFresh')).toMatchObject({
        action: 'block', reason: 'dirty_worktree', details: { dirtyFiles: ['x.ts'] },
      });
    }
    const later = preDispatchGates(project, stubTask({ executionCount: 2 }), { dispatch: 'fresh', dirtyFiles: ['x.ts'] });
    expect(later.find((d) => d.gate === 'cleanTreeOnFresh')?.action).toBe('proceed');
  });

  it('context threshold: warn at 70%, block Continue/Fork at 90%, Fresh never blocked (§2.3)', async () => {
    const { preDispatchGates } = await import('../apps/backend/src/gates/service');
    const repo = createRepo({ 'TODO.md': '# T\n- [ ] do\n' });
    const task = stubTask();
    const hot = stubProject(repo, {
      meta: { session: { currentSessionId: 'ses_1', contextTokens: 950, contextLimit: 1000 } },
    });
    expect(preDispatchGates(hot, task, { dispatch: 'continue', dirtyFiles: [] })
      .find((d) => d.gate === 'contextThreshold')).toMatchObject({ action: 'block', reason: 'context_full' });
    expect(preDispatchGates(hot, task, { dispatch: 'fork', dirtyFiles: [] })
      .find((d) => d.gate === 'contextThreshold')?.action).toBe('block');
    expect(preDispatchGates(hot, task, { dispatch: 'fresh', dirtyFiles: [] })
      .find((d) => d.gate === 'contextThreshold')?.action).toBe('proceed');

    const warm = stubProject(repo, {
      meta: { session: { currentSessionId: 'ses_1', contextTokens: 750, contextLimit: 1000 } },
    });
    const warned = preDispatchGates(warm, task, { dispatch: 'continue', dirtyFiles: [] });
    expect(warned.find((d) => d.gate === 'contextThreshold')).toMatchObject({ action: 'warn', reason: 'context_warn' });
    expect(warned.some((d) => d.action === 'block')).toBe(false);
  });

  it('generator/failure backstops block in preparing', async () => {
    const { preDispatchGates } = await import('../apps/backend/src/gates/service');
    const repo = createRepo({ 'TODO.md': '# T\n- [ ] do\n' });
    const exhausted = stubTask({ meta: { generator: { turnsThisRun: 6, itemOrdinal: 0, turnsForItem: 1 } } });
    expect(preDispatchGates(stubProject(repo), exhausted, { dispatch: 'fresh', dirtyFiles: [] })
      .find((d) => d.gate === 'generatorLimits')).toMatchObject({ action: 'block', reason: 'generator_limit' });
    const failing = stubTask({ failureCount: 3 });
    expect(preDispatchGates(stubProject(repo), failing, { dispatch: 'fresh', dirtyFiles: [] })
      .find((d) => d.gate === 'generatorLimits')).toMatchObject({ action: 'block', reason: 'retry_limit' });
  });
});

describe('continue-plan generator guardrails (S3)', () => {
  it('counts turns per run and per item; item switch resets the per-item counter', async () => {
    const { generatorAdvance } = await import('../apps/backend/src/gates/service');
    const project = stubProject('/nonexistent', {
      config: mergeProjectConfig({ maxTurnsPerRun: 10, maxTurnsPerItem: 3 }),
    });
    const derivation = deriveWork('- [ ] a\n- [ ] b');
    let task = stubTask();
    const first = generatorAdvance(project, task, derivation);
    expect(first.state).toEqual({ turnsThisRun: 1, itemOrdinal: 0, turnsForItem: 1 });
    expect(first.decision.action).toBe('proceed');
    task = stubTask({ continuationCount: 1, meta: { generator: first.state } });
    const second = generatorAdvance(project, task, derivation);
    expect(second.state.turnsForItem).toBe(2);
    task = stubTask({ continuationCount: 2, meta: { generator: second.state } });
    const third = generatorAdvance(project, task, derivation);
    expect(third.decision).toMatchObject({ action: 'block', reason: 'generator_limit' });
    expect(third.state.turnsForItem).toBe(3);

    // Next item advances ⇒ per-item counter restarts.
    const switched = generatorAdvance(
      project,
      stubTask({ meta: { generator: { turnsThisRun: 2, itemOrdinal: 0, turnsForItem: 2 } } }),
      deriveWork('- [x] a\n- [ ] b'),
    );
    expect(switched.state).toEqual({ turnsThisRun: 3, itemOrdinal: 1, turnsForItem: 1 });
    expect(switched.decision.action).toBe('proceed');
  });

  it('per-run limit blocks even while items keep advancing', async () => {
    const { generatorAdvance } = await import('../apps/backend/src/gates/service');
    const project = stubProject('/nonexistent', {
      config: mergeProjectConfig({ maxTurnsPerRun: 2, maxTurnsPerItem: 100 }),
    });
    const task = stubTask({ meta: { generator: { turnsThisRun: 1, itemOrdinal: 0, turnsForItem: 1 } } });
    const result = generatorAdvance(project, task, deriveWork('- [x] a\n- [ ] b'));
    expect(result.decision).toMatchObject({ action: 'block', reason: 'generator_limit' });
    expect(result.state.turnsThisRun).toBe(2);
  });

  it('blocks a task that never progresses at the per-run limit (e2e)', async () => {
    const harness = await loadModules();
    harness.setAdapter({
      async run(options) {
        options.onEvent({ kind: 'stdout', data: 'noop turn\n', ts: Date.now() });
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      },
    });
    const project = registerRepo(harness, { 'TODO.md': '# T\n- [ ] do\n' }, {
      maxTurnsPerRun: 2, maxTurnsPerItem: 100, verificationPolicy: 'none', reviewPolicy: 'disabled',
    });
    enqueue(harness, project.id, ['TODO.md']);
    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .all().map((row) => row.reason)).toContain('generator_limit');
    const task = harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.projectId, project.id)).get()!;
    expect(task.meta.generator?.turnsThisRun).toBe(2);
    const executions = harness.db.select().from(harness.schema.executions)
      .where(eq(harness.schema.executions.projectId, project.id)).all();
    expect(executions.filter((row) => row.template === 'continue')).toHaveLength(2);
  }, 20_000);
});

describe('fork-for-review (S3)', () => {
  it('review forks the lane session under the read-only plan agent; feedback returns on a Continue delta turn', async () => {
    const harness = await loadModules();
    const inner = completionAdapter();
    const seen: AdapterRunOptions[] = [];
    let reviews = 0;
    harness.setAdapter({
      async run(options) {
        seen.push(options);
        if (options.prompt.startsWith('Review the work')) {
          reviews += 1;
          const status = reviews >= 2 ? 'approved' : 'changes_requested';
          options.onEvent({ kind: 'stdout', data: `STATUS: ${status}\nFix the edge case.\n`, ts: Date.now() });
          options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
          return {
            status: 'completed' as const, exitCode: 0, durationMs: 1,
            sessionID: 'ses_fork_review', contextTokens: 9000,
          };
        }
        const planMatch = options.prompt.match(/Plan file: (.+)/);
        if (planMatch?.[1]) {
          const file = join(options.cwd, planMatch[1].trim());
          try {
            writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- factory:status: complete -->\n`);
          } catch { /* bootstrap turns are handled by completionAdapter */ }
        }
        const result = await inner.run(options);
        return {
          ...result,
          sessionID: options.session?.id ?? 'ses_lane1',
          contextTokens: 8000,
        };
      },
    });
    const project = registerRepo(harness, { 'TODO.md': '# T\n- [ ] do\n' }, {
      reviewPolicy: 'always', maxReviews: 3, verificationPolicy: 'none',
    });
    enqueue(harness, project.id, ['TODO.md']);
    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');

    const reviewRuns = seen.filter((o) => o.prompt.startsWith('Review the work'));
    expect(reviewRuns).toHaveLength(2);
    for (const run of reviewRuns) {
      expect(run.session).toEqual({ id: 'ses_lane1', fork: true });
      expect(run.agent).toBe('plan');
    }
    // Feedback turn: Continue on the lane session, delta prompt
    // carrying the forked review's verdict text.
    const feedbackRuns = seen.filter((o) => !o.prompt.startsWith('Review the work') && o.session?.fork !== true && o.session?.id === 'ses_lane1');
    expect(feedbackRuns.length).toBeGreaterThan(0);
    expect(feedbackRuns[0]!.prompt).toContain('Review feedback to address:');
    expect(feedbackRuns[0]!.prompt).toContain('Fix the edge case.');

    const laneSession = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id)).get()!.meta.session;
    expect(laneSession?.currentSessionId).toBe('ses_lane1');
    expect(laneSession?.branches).toContainEqual(expect.objectContaining({ sessionId: 'ses_fork_review' }));

    const reviewRows = harness.db.select().from(harness.schema.executions)
      .where(eq(harness.schema.executions.projectId, project.id)).all()
      .filter((row) => row.template === 'review');
    expect(reviewRows.map((row) => row.meta.flavor)).toEqual(['review', 'review']);
    expect(reviewRows[0]!.meta.dispatch).toBe('fork');
    expect(execFileSync('git', ['-C', project.repoPath, 'status', '--porcelain'], { encoding: 'utf8' })).toBe('');
  }, 20_000);
});
