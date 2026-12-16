import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { deriveWork, highestSequencePlanFile, nextSequencePlanFile, parseWorkItems, sequenceNumberOf } from '../apps/backend/src/workitems/parse';
import type { AdapterRunOptions } from '../apps/backend/src/executions/adapter';
import {
  completionAdapter, createRepo, driveToState, loadModules, testDbPath,
} from './harness';

process.env.DB_PATH = testDbPath();

const MODEL = 'openrouter/openrouter/free';

async function sessions() {
  return import('../apps/backend/src/sessions/service');
}

describe('resolveDispatch (`.8` §2.1/§2.7)', () => {
  it('defaults: Fresh without a session, Continue with one', async () => {
    const { resolveDispatch } = await sessions();
    expect(resolveDispatch({ modelIdentifier: MODEL, allowModelChangeInSession: true }))
      .toEqual({ dispatch: 'fresh', reason: 'no_session' });
    expect(resolveDispatch({
      session: { currentSessionId: 'ses_1', lastModelIdentifier: MODEL },
      modelIdentifier: MODEL,
      allowModelChangeInSession: true,
    })).toEqual({ dispatch: 'continue', sessionId: 'ses_1', reason: 'default_continue' });
  });

  it('explicit choices win; fork without a session degrades to Fresh', async () => {
    const { resolveDispatch } = await sessions();
    const session = { currentSessionId: 'ses_1', lastModelIdentifier: MODEL };
    expect(resolveDispatch({ requested: 'fresh', session, modelIdentifier: MODEL, allowModelChangeInSession: true }).dispatch)
      .toBe('fresh');
    expect(resolveDispatch({ requested: 'fork', session, modelIdentifier: MODEL, allowModelChangeInSession: true }))
      .toEqual({ dispatch: 'fork', sessionId: 'ses_1', reason: 'requested_fork' });
    expect(resolveDispatch({ requested: 'fork', modelIdentifier: MODEL, allowModelChangeInSession: true }))
      .toEqual({ dispatch: 'fresh', reason: 'fork_without_session' });
    expect(resolveDispatch({ requested: 'continue', modelIdentifier: MODEL, allowModelChangeInSession: true }))
      .toEqual({ dispatch: 'fresh', reason: 'no_session' });
  });

  it('model change mid-thread: allowed by default, Fork when the global option is off', async () => {
    const { resolveDispatch } = await sessions();
    const session = { currentSessionId: 'ses_1', lastModelIdentifier: MODEL };
    expect(resolveDispatch({ session, modelIdentifier: 'openrouter/other', allowModelChangeInSession: true }).dispatch)
      .toBe('continue');
    expect(resolveDispatch({ session, modelIdentifier: 'openrouter/other', allowModelChangeInSession: false }))
      .toEqual({ dispatch: 'fork', sessionId: 'ses_1', reason: 'model_change_fork' });
    // Same model never forks.
    expect(resolveDispatch({ session, modelIdentifier: MODEL, allowModelChangeInSession: false }).dispatch)
      .toBe('continue');
  });
});

describe('lane session recording + gauge', () => {
  it('Fresh becomes current; Fork lists a branch without re-pointing; Continue keeps the pointer', async () => {
    const { nextLaneSession } = await sessions();
    const fresh = nextLaneSession(undefined, {
      dispatch: 'fresh', sessionID: 'ses_1', modelIdentifier: MODEL, contextTokens: 100, contextLimit: 1000,
    }, '2026-12-15T00:00:00.000Z')!;
    expect(fresh.currentSessionId).toBe('ses_1');
    expect(fresh.branchId).toBe('ses_1');
    expect(fresh.contextTokens).toBe(100);

    const forked = nextLaneSession(fresh, {
      dispatch: 'fork', sessionID: 'ses_2', requestedSessionId: 'ses_1', modelIdentifier: MODEL, contextTokens: 999,
    }, '2026-12-15T00:01:00.000Z')!;
    expect(forked.currentSessionId).toBe('ses_1');
    expect(forked.contextTokens).toBe(100);
    expect(forked.branches).toContainEqual(expect.objectContaining({
      sessionId: 'ses_2', parentSessionId: 'ses_1',
    }));

    const continued = nextLaneSession(forked, {
      dispatch: 'continue', sessionID: 'ses_1', modelIdentifier: 'openrouter/other', contextTokens: 250,
    }, '2026-12-15T00:02:00.000Z')!;
    expect(continued.currentSessionId).toBe('ses_1');
    expect(continued.lastModelIdentifier).toBe('openrouter/other');
    expect(continued.contextTokens).toBe(250);

    // No captured session (scripted adapters) ⇒ untouched.
    expect(nextLaneSession(continued, { dispatch: 'fresh', modelIdentifier: MODEL })).toBe(continued);
  });

  it('gauge: percent only when the limit is known', async () => {
    const { gaugeFor } = await sessions();
    expect(gaugeFor(500, 1000)).toEqual({ contextTokens: 500, limit: 1000, percent: 50 });
    expect(gaugeFor(500)).toEqual({ contextTokens: 500 });
    expect(gaugeFor(undefined, 1000)).toEqual({ limit: 1000 });
  });

  it('context limit resolves from a models.dev-shaped catalog; unknown ⇒ undefined', async () => {
    const { contextLimitFor } = await sessions();
    const dir = mkdtempSync(join(tmpdir(), 'factory-catalog-'));
    const path = join(dir, 'models.json');
    writeFileSync(path, JSON.stringify({
      openrouter: { models: { 'openrouter/free': { limit: { context: 262144 } } } },
      opencode: { models: { 'mimo-v2-pro-free': { limit: { context: 1048576 } } } },
    }));
    expect(contextLimitFor(MODEL, path)).toBe(262144);
    expect(contextLimitFor('mimo-v2-pro-free', path)).toBe(1048576);
    expect(contextLimitFor('openrouter/nope', path)).toBeUndefined();
    expect(contextLimitFor(MODEL, join(dir, 'missing.json'))).toBeUndefined();
  });

  it('repo-path move orphans the pointer instead of carrying it (§2.8.3)', async () => {
    const { sessionAfterRepoMove } = await sessions();
    const session = { currentSessionId: 'ses_1', branchId: 'ses_1', contextTokens: 10 };
    expect(sessionAfterRepoMove(session, false)).toBe(session);
    const moved = sessionAfterRepoMove(session, true, '2026-12-15T00:00:00.000Z')!;
    expect(moved.currentSessionId).toBeUndefined();
    expect(moved.orphanedSessionId).toBe('ses_1');
    expect(moved.contextTokens).toBe(10);
  });
});

describe('workitems derivation (§2.5 axis 2)', () => {
  const plan = [
    '# Plan',
    '- [x] first slice',
    '## Next',
    '- [ ] second slice',
    '* [X] starred done',
    '- plain bullet, not an item',
    '- [ ] third slice',
  ].join('\n');

  it('parses checkboxes with ordinals + sections and derives next/complete', () => {
    const items = parseWorkItems(plan);
    expect(items).toEqual([
      { ordinal: 0, text: 'first slice', done: true, section: 'Plan' },
      { ordinal: 1, text: 'second slice', done: false, section: 'Next' },
      { ordinal: 2, text: 'starred done', done: true, section: 'Next' },
      { ordinal: 3, text: 'third slice', done: false, section: 'Next' },
    ]);
    const derived = deriveWork(plan);
    expect(derived).toMatchObject({ done: 2, total: 4, remaining: 2, complete: false });
    expect(derived.next).toMatchObject({ ordinal: 1, text: 'second slice' });
  });

  it('complete via all-checked or the factory marker; unchecking resurrects', () => {
    expect(deriveWork('- [x] a\n- [x] b').complete).toBe(true);
    expect(deriveWork('- [ ] a\n<!-- factory:status: complete -->').complete).toBe(true);
    const resurrected = deriveWork('- [x] a\n- [ ] b');
    expect(resurrected.complete).toBe(false);
    expect(resurrected.next?.text).toBe('b');
    expect(deriveWork('no items here').next).toBeNull();
  });
  it('agent progress marker drives completion and optional feedback parses', () => {
    const partial = deriveWork('# Plan\n<!-- factory:progress: 40% -->\n- [x] a\n- [ ] b\n<!-- factory:feedback: add auth tests -->');
    expect(partial).toMatchObject({ percent: 40, complete: false, feedback: 'add auth tests' });
    // Explicit progress drives completion: 100% completes even with an
    // unchecked box; partial beats all-checked boxes.
    expect(deriveWork('# Plan\n<!-- factory:progress: 100% -->\n- [ ] a').complete).toBe(true);
    expect(deriveWork('# Plan\n<!-- factory:progress: 50% -->\n- [x] a').complete).toBe(false);
    const quoted = '# Plan\n```\n<!-- factory:progress: 100% -->\n```\n> <!-- factory:feedback: nope -->';
    expect(deriveWork(quoted)).toMatchObject({ complete: false });
    expect(deriveWork(quoted).feedback).toBeUndefined();
  });
});

describe('session dispatch end-to-end (S2)', () => {
  it('Fresh turn records the lane session; the next turn Continues it with the delta prompt; Fork does not re-point', async () => {
    const harness = await loadModules();
    const inner = completionAdapter();
    const seen: AdapterRunOptions[] = [];
    harness.setAdapter({
      async run(options) {
        seen.push(options);
        // completionAdapter keys completion off `Turn file:`; delta
        // prompts name the file via `Plan file:` — mark complete either way.
        const match = options.prompt.match(/(?:Turn file|Plan file): (.+)/);
        if (match?.[1]) {
          const file = join(options.cwd, match[1].trim());
          try {
            writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- factory:status: complete -->\n`);
          } catch { /* completionAdapter below also tries */ }
        }
        const result = await inner.run(options);
        return {
          ...result,
          sessionID: options.session?.fork ? 'ses_fork1' : (options.session?.id ?? 'ses_e2e1'),
          contextTokens: 7300,
        };
      },
    });
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Turn\n- [ ] do the thing\n' }),
    });
    const metaSession = () => harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id)).get()!.meta.session;
    const execRows = () => harness.db.select().from(harness.schema.executions)
      .where(eq(harness.schema.executions.projectId, project.id)).all();

    // Turn 1: explicit Fresh (no lane session yet).
    harness.methods.callMethod('turn.create', { projectId: project.id, path: 'TODO.md', dispatch: 'fresh' });
    await driveToState(harness, project.id, 'finished');
    expect(seen[0]!.session).toBeUndefined();
    expect(seen[0]!.prompt).toContain('Progress from the previous attempt:');
    expect(metaSession()?.currentSessionId).toBe('ses_e2e1');
    const first = execRows().find((row) => row.opencodeSessionId === 'ses_e2e1')!;
    expect(first.meta.dispatch).toBe('fresh');

    // Turn 2: Continue — same session, short delta prompt, turn-linked.
    harness.methods.callMethod('turn.create', { projectId: project.id, path: 'TODO.md', dispatch: 'continue' });
    await driveToState(harness, project.id, 'finished');
    const cont = seen[seen.length - 1]!;
    expect(cont.session).toEqual({ id: 'ses_e2e1', fork: false });
    expect(cont.prompt).toContain('Continue working in this OpenCode session (ses_e2e1)');
    expect(cont.prompt).toContain('Next incomplete item: 1. do the thing');
    expect(cont.prompt).not.toContain('Progress from the previous attempt:');
    const rowsAfterContinue = execRows();
    const second = rowsAfterContinue.find((row) => row.id !== first.id && row.meta.dispatch === 'continue')!;
    expect(second.meta.requestedSessionId).toBe('ses_e2e1');
    expect(second.meta.continuesExecutionId).toBe(first.id);
    expect(metaSession()?.currentSessionId).toBe('ses_e2e1');

    // Turn 3: Fork — branches, lane pointer unchanged.
    harness.methods.callMethod('turn.create', { projectId: project.id, path: 'TODO.md', dispatch: 'fork' });
    await driveToState(harness, project.id, 'finished');
    const forkRun = seen[seen.length - 1]!;
    expect(forkRun.session).toEqual({ id: 'ses_e2e1', fork: true });
    expect(metaSession()?.currentSessionId).toBe('ses_e2e1');
    expect(metaSession()?.branches).toContainEqual(expect.objectContaining({
      sessionId: 'ses_fork1', parentSessionId: 'ses_e2e1',
    }));
  });
});

describe('session adoption (`.8` §2.7, S4 Session disclosure)', () => {
  it('re-points the lane, clears the gauge, lists the branch, drops the orphan', async () => {
    const { sessionAfterAdoption } = await sessions();
    const next = sessionAfterAdoption({
      currentSessionId: 'ses_old', branchId: 'ses_old',
      contextTokens: 9000, contextLimit: 10000, orphanedSessionId: 'ses_orph',
      branches: [{ sessionId: 'ses_old', at: 't' }],
    }, 'ses_ext');
    expect(next.currentSessionId).toBe('ses_ext');
    expect(next.branchId).toBe('ses_ext');
    expect(next.contextTokens).toBeUndefined();
    expect(next.contextLimit).toBeUndefined();
    expect(next.orphanedSessionId).toBeUndefined();
    expect(next.branches).toContainEqual(expect.objectContaining({ sessionId: 'ses_ext' }));
    // Adopting a known branch does not duplicate its listing.
    const again = sessionAfterAdoption(next, 'ses_old');
    expect(again.branches?.filter((branch) => branch.sessionId === 'ses_old')).toHaveLength(1);
    expect(again.currentSessionId).toBe('ses_old');
  });
});

describe('plan sequence discovery (`.8` §2.2/S5)', () => {
  it('numbers TODO.md as 1 and finds the next/highest sequence file', () => {
    expect(sequenceNumberOf('TODO.md')).toBe(1);
    expect(sequenceNumberOf('TODO12.md')).toBe(12);
    expect(sequenceNumberOf('notes.md')).toBeNull();
    expect(nextSequencePlanFile([])).toBe('TODO.md');
    expect(nextSequencePlanFile(['TODO.md'])).toBe('TODO2.md');
    expect(nextSequencePlanFile(['TODO.md', 'TODO2.md', 'TODO10.md', 'README.md'])).toBe('TODO11.md');
    expect(highestSequencePlanFile(['TODO2.md', 'TODO.md'])).toBe('TODO2.md');
    expect(highestSequencePlanFile(['README.md'])).toBeNull();
  });
});

describe('synthetic handoff rendering (§2.8.1, S5)', () => {
  it('renders deterministic facts + carried-over remaining items', async () => {
    const { renderSyntheticHandoff } = await sessions();
    const text = renderSyntheticHandoff({
      endedSessionId: 'ses_full', branchCount: 2, turnsRun: 5,
      commits: ['abc1234', 'def5678'], filesChanged: ['src/a.ts'], dirtyFiles: [],
      currentPlanFile: 'TODO.md', remainingItems: ['ship it'],
      recentTurns: ['continue/completed TODO.md'],
    });
    expect(text).toContain('ses_full');
    expect(text).toContain('Turns run in session: 5');
    expect(text).toContain('abc1234');
    expect(text).toContain('- [ ] ship it');
    expect(text).toContain('carried from TODO.md');
  });
});

describe('wrap up & hand off end-to-end (`.8` S5)', () => {
  it('agent mode: wrap-up Continue turn ends the session and seeds a Fresh turn', async () => {
    const harness = await loadModules();
    const inner = completionAdapter();
    const seen: AdapterRunOptions[] = [];
    harness.setAdapter({
      async run(options) {
        seen.push(options);
        const result = await inner.run(options);
        return { ...result, sessionID: 'ses_wrap1', contextTokens: 4000 };
      },
    });
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Wrap\n- [ ] do the thing\n' }),
    });
    const metaSession = () => harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id)).get()!.meta.session;
    const execRows = () => harness.db.select().from(harness.schema.executions)
      .where(eq(harness.schema.executions.projectId, project.id)).all();

    harness.methods.callMethod('turn.create', { projectId: project.id, path: 'TODO.md', dispatch: 'fresh' });
    await driveToState(harness, project.id, 'finished');
    expect(metaSession()?.currentSessionId).toBe('ses_wrap1');

    const queued = harness.methods.callMethod('turn.wrapUp', { id: project.id }) as { mode: string };
    expect(queued.mode).toBe('agent');
    await driveToState(harness, project.id, 'finished');

    const wrapPrompt = seen.find((options) => options.prompt.includes('Wrap up this session'))!;
    expect(wrapPrompt.session).toEqual({ id: 'ses_wrap1', fork: false });
    expect(wrapPrompt.prompt).toContain('TODO2.md');
    const wrapExec = execRows().find((row) => row.meta.flavor === 'wrap-up')!;
    expect(wrapExec.meta.dispatch).toBe('continue');
    expect(wrapExec.meta.requestedSessionId).toBe('ses_wrap1');
    // Handoff seeded exactly one Fresh turn after the wrap-up (which
    // the second driveToState runs to completion).
    const freshExecs = execRows().filter((row) => row.meta.dispatch === 'fresh');
    expect(freshExecs).toHaveLength(2);
    expect(freshExecs[1]!.meta.requestedSessionId).toBeUndefined();
  });

  it('synthetic mode at >=90%: writes TODO2.md from facts, commits it, ends session, queues Fresh', async () => {
    const harness = await loadModules();
    harness.setAdapter(completionAdapter());
    const repoPath = createRepo({
      'TODO.md': '# Wrap\n- [x] done thing\n- [ ] remaining thing\n',
    });
    const project = harness.projects.registerProject({ repoPath });
    harness.db.update(harness.schema.projects).set({
      meta: {
        session: {
          currentSessionId: 'ses_full', branchId: 'ses_full',
          contextTokens: 950, contextLimit: 1000, lastModelIdentifier: 'x/y',
          branches: [{ sessionId: 'ses_full', modelIdentifier: 'x/y', at: new Date().toISOString() }],
        },
      },
    }).where(eq(harness.schema.projects.id, project.id)).run();

    const result = harness.methods.callMethod('turn.wrapUp', { id: project.id }) as { mode: string; file: string };
    expect(result).toMatchObject({ mode: 'synthetic', file: 'TODO2.md' });
    const handoff = readFileSync(join(repoPath, 'TODO2.md'), 'utf8');
    expect(handoff).toContain('synthetic handoff');
    expect(handoff).toContain('- [ ] remaining thing');
    expect(handoff).not.toContain('- [ ] done thing');
    const subject = execFileSync('git', ['-C', repoPath, 'log', '-1', '--format=%s'], { encoding: 'utf8' });
    expect(subject).toContain('synthetic handoff');
    const metaSession = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id)).get()!.meta.session;
    expect(metaSession?.currentSessionId).toBeUndefined();
    const pending = harness.db.select().from(harness.schema.turns)
      .where(eq(harness.schema.turns.projectId, project.id)).all()
      .filter((row) => row.status === 'pending');
    expect(pending).toContainEqual(expect.objectContaining({
      path: 'TODO2.md', meta: expect.objectContaining({ dispatch: 'fresh' }),
    }));

    await driveToState(harness, project.id, 'finished');
    const execRows = harness.db.select().from(harness.schema.executions)
      .where(eq(harness.schema.executions.projectId, project.id)).all();
    expect(execRows.some((row) => row.meta.dispatch === 'fresh')).toBe(true);
  });
});
