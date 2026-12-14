import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@factory/shared';
import { applySnapshot, callTimeoutMs } from '../apps/dashboard/src/realtime';
import { useFactoryStore } from '../apps/dashboard/src/store';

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
    expect(callTimeoutMs('task.create')).toBe(30_000);
  });
});
