import { describe, expect, it } from 'vitest';
import type { Snapshot, Turn } from '@factory/shared';
import { applySnapshot, callTimeoutMs } from '../apps/dashboard/src/realtime';
import { useFactoryStore } from '../apps/dashboard/src/store';
import { hasCapacityWait, hasSelectableModel } from '../apps/dashboard/src/capacity';
import { laneHref, parseProjectRoute } from '../apps/dashboard/src/routes';
import { quickNoticeFor } from '../apps/dashboard/src/notices';
import { formatPayload } from '../apps/dashboard/src/payload';
import { formatAgo, formatTime } from '../apps/dashboard/src/time';
import { turnProgressText } from '../apps/dashboard/src/progress';

function snapshot(seq: number): Snapshot {
  return { seq } as Snapshot;
}

// Loose behavior check for the dashboard seq guard (B4 caveat): the
// realtime client drops events at/below lastSeq, so applying an older
// snapshot after a newer one was seen would strand stale state until
// some later event. No DOM needed: applySnapshot touches only the store.
describe('dashboard snapshot sequencing', () => {
  it('ignores snapshots older than the applied seq unless forced', () => {
    expect(applySnapshot(snapshot(5))).toBe(true);
    expect(useFactoryStore.getState().snapshot?.seq).toBe(5);

    expect(applySnapshot(snapshot(3))).toBe(false);
    expect(useFactoryStore.getState().snapshot?.seq).toBe(5);

    // Reconnect/DB-restore resync is authoritative even at a lower seq.
    expect(applySnapshot(snapshot(3), true)).toBe(true);
    expect(useFactoryStore.getState().snapshot?.seq).toBe(3);

    expect(applySnapshot(snapshot(4))).toBe(true);
    expect(useFactoryStore.getState().snapshot?.seq).toBe(4);
  });

  it('budgets longer client timeouts for legitimately slow operations', () => {
    expect(callTimeoutMs('snapshot.get')).toBeGreaterThan(callTimeoutMs('project.list'));
    expect(callTimeoutMs('project.register')).toBeGreaterThanOrEqual(120_000);
    expect(callTimeoutMs('system.backup')).toBeGreaterThanOrEqual(120_000);
    // Git-read calls and preflight can wait behind another client's
    // synchronous git call, like snapshot.get; discovery/probe wait on
    // the async-spawned `opencode models`.
    for (const method of ['system.preflight', 'project.git', 'project.commits', 'provider.probe', 'model.discover']) {
      expect(callTimeoutMs(method)).toBeGreaterThanOrEqual(60_000);
    }
    expect(callTimeoutMs('turn.create')).toBe(30_000);
  });
});

describe('dashboard capacity mirror (hasCapacityWait)', () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  const provider = (over: Record<string, unknown> = {}) => ({
    id: 'p1', health: 'healthy', currentConcurrency: 1, maxConcurrency: 1, ...over,
  });
  const model = (over: Record<string, unknown> = {}) => ({
    id: 'm1', providerId: 'p1', enabled: true, availability: 'available', cooldownUntil: null, ...over,
  });
  const snap = (providers: unknown[], models: unknown[]) => ({ providers, models }) as unknown as Snapshot;

  it('is true only when every selectable provider is at its slot cap', () => {
    expect(hasCapacityWait(snap([provider()], [model()]), now)).toBe(true);
    expect(hasCapacityWait(snap([provider({ currentConcurrency: 0 })], [model()]), now)).toBe(false);
    expect(hasCapacityWait(snap([provider()], []), now)).toBe(false);
    // A second provider with a free slot makes it a failover, not a wait.
    expect(hasCapacityWait(snap(
      [provider(), provider({ id: 'p2', currentConcurrency: 0 })],
      [model(), model({ id: 'm2', providerId: 'p2' })],
    ), now)).toBe(false);
  });

  it('excludes down/cooling/disabled models, like the backend selector', () => {
    expect(hasCapacityWait(snap([provider({ health: 'down' })], [model()]), now)).toBe(false);
    expect(hasCapacityWait(snap([provider()], [model({ enabled: false })]), now)).toBe(false);
    expect(hasCapacityWait(snap([provider()], [model({
      availability: 'cooldown', cooldownUntil: new Date(now + 60_000),
    })]), now)).toBe(false);
    // An expired cooldown is selectable again.
    expect(hasCapacityWait(snap([provider()], [model({
      availability: 'cooldown', cooldownUntil: new Date(now - 60_000),
    })]), now)).toBe(true);
  });

  it('hasSelectableModel mirrors selector eligibility, not just enabled+availability', () => {
    expect(hasSelectableModel(snap([provider()], [model()]), now)).toBe(true);
    expect(hasSelectableModel(snap([], []), now)).toBe(false);
    expect(hasSelectableModel(snap([provider({ health: 'down' })], [model()]), now)).toBe(false);
    expect(hasSelectableModel(snap([provider()], [model({
      availability: 'cooldown', cooldownUntil: new Date(now + 60_000),
    })]), now)).toBe(false);
    // Blocked availability with no cooldown stamp never selects; an
    // expired cooldown does (the backend sweep restores it).
    expect(hasSelectableModel(snap([provider()], [model({
      availability: 'unavailable', cooldownUntil: null,
    })]), now)).toBe(false);
    expect(hasSelectableModel(snap([provider()], [model({
      availability: 'cooldown', cooldownUntil: new Date(now - 60_000),
    })]), now)).toBe(true);
    // A missing provider row cannot be selected against.
    expect(hasSelectableModel(snap([], [model()]), now)).toBe(false);
  });
});

describe('quick-prompt notices (P1-1 run-now wording)', () => {
  const name = 'Summarize status';
  const queued = `“${name}” is queued at the front`;

  it('stays silent when the run simply starts', () => {
    expect(quickNoticeFor(name, {})).toBeUndefined();
  });

  it('announces a resumed-system run as info', () => {
    expect(quickNoticeFor(name, { resumedSystem: true })).toEqual({
      tone: 'info',
      text: `${queued} — system resumed to run it now.`,
    });
  });

  it('lane-off branch names the real remedy and the resume', () => {
    expect(quickNoticeFor(name, { laneOff: true })).toEqual({
      tone: 'error',
      text: `${queued} — but this lane is off, so it will not run until you turn the lane on and press Start.`,
    });
    expect(quickNoticeFor(name, { laneOff: true, resumedSystem: true })?.text.endsWith(' System resumed.'))
      .toBe(true);
  });

  it('failure branches say the prompt is queued and name the remedy, never Start-only', () => {
    expect(quickNoticeFor(name, { blocked: true, failureMessage: 'boom' })).toEqual({
      tone: 'error',
      text: `${queued}, but this lane is blocked: boom Resolve the open intervention and it will run — do not click the quick prompt again.`,
    });
    expect(quickNoticeFor(name, { failureMessage: 'boom', resumedSystem: true })).toEqual({
      tone: 'error',
      text: `${queued}, but starting it failed: boom Fix the cause, then press Start — do not click the quick prompt again. The system was resumed.`,
    });
  });
});

describe('lane routes', () => {
  it('builds and parses lane hrefs, encoding ids', () => {
    expect(laneHref('demo')).toBe('#/projects/demo');
    expect(laneHref('demo', 'exec 1')).toBe('#/projects/demo?execution=exec%201');
    expect(parseProjectRoute('/projects/demo')).toEqual({ projectId: 'demo', executionId: undefined });
    expect(parseProjectRoute('/projects/demo?execution=exec%201'))
      .toEqual({ projectId: 'demo', executionId: 'exec 1' });
    expect(parseProjectRoute(laneHref('a/b').slice(1))).toEqual({ projectId: 'a/b', executionId: undefined });
  });

  it('rejects non-lane routes', () => {
    expect(parseProjectRoute('/')).toBeUndefined();
    expect(parseProjectRoute('/activity')).toBeUndefined();
    expect(parseProjectRoute('/projects/')).toBeUndefined();
    expect(parseProjectRoute('/projects/demo/extra')).toBeUndefined();
  });
});

// The backend sends exitCode as a number (executions/service.ts); the
// Activity payload formatter must not require a string to display it.
describe('activity payload formatting', () => {
  it('shows a numeric exit code alongside the status', () => {
    expect(formatPayload({ status: 'failed', exitCode: 1 })).toBe('failed · exit 1');
    expect(formatPayload({ status: 'completed', exitCode: 0 })).toBe('completed · exit 0');
    expect(formatPayload({ status: 'failed', exitCode: null })).toBe('failed');
    expect(formatPayload({ status: 'failed' })).toBe('failed');
  });

  it('shows a snapshot.changed method bare, without JSON punctuation', () => {
    expect(formatPayload({ method: 'turn.createMany' })).toBe('turn.createMany');
    expect(formatPayload({ method: 'system.resume', seq: 3 })).toBe('system.resume');
  });
});

describe('dashboard time formatting', () => {
  // Built from local components, so expectations hold in any timezone:
  // the renderer must show local wall-clock, not the old UTC rendering.
  const stamp = new Date(2026, 0, 2, 3, 4, 5);
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime();

  it('formats local time and falls back to an em dash', () => {
    expect(formatTime(stamp)).toBe('2026-01-02 03:04:05');
    expect(formatTime(null)).toBe('—');
    expect(formatTime('not-a-date')).toBe('—');
  });

  it('renders compact relative stamps, then the absolute time', () => {
    expect(formatAgo(now - 10_000, now)).toBe('just now');
    expect(formatAgo(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatAgo(now - 3 * 3600_000, now)).toBe('3h ago');
    expect(formatAgo(now - 2 * 86400_000, now)).toBe('2d ago');
    expect(formatAgo(stamp, now + 30 * 86400_000)).toBe(formatTime(stamp));
    expect(formatAgo(undefined, now)).toBe('—');
  });
});


describe('lane progress text (Phase 0.7/0.8)', () => {
  const turn = (meta: Record<string, unknown>) => (
    { id: 't1', path: 'TODO.md', kind: 'todo', meta }
  ) as unknown as Turn;

  it('names the task, percent, and feedback for header and collapsed groups', () => {
    expect(turnProgressText(turn({ progress: 42, feedback: 'refactoring auth' })))
      .toBe('TODO.md — 42% complete (refactoring auth)');
    expect(turnProgressText(turn({ progress: 0 }))).toBe('TODO.md — 0% complete');
    expect(turnProgressText(turn({}))).toBe('TODO.md');
    expect(turnProgressText(undefined)).toBe('');
  });
});
