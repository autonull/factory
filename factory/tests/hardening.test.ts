import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();
process.env.EVENT_RETENTION_DAYS = '1';
process.env.MAX_EVENTS_PER_PROJECT = '5';
process.env.WAL_AUTOCHECKPOINT = '500';

describe('sqlite WAL', () => {
  it('applies the configured WAL auto-checkpoint page count', async () => {
    await loadModules();
    const { sqlite } = await import('../apps/backend/src/db/client');
    expect(sqlite.pragma('wal_autocheckpoint', { simple: true })).toBe(500);
  });
});

describe('retention', () => {
  it('prunes expired events and caps events per project', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;

    db.insert(t.events).values({
      projectId: 'project-a',
      type: 'test.old',
      payload: { old: true },
      ts: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    }).run();
    for (let index = 0; index < 8; index += 1) {
      harness.eventLog.append({ projectId: 'project-a', type: 'test.event', payload: { index } });
    }

    const { pruneEvents } = await import('../apps/backend/src/system/retention');
    const result = pruneEvents();

    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect(result.capped).toBe(3);
    const remaining = db.select().from(t.events)
      .where(eq(t.events.projectId, 'project-a'))
      .all();
    expect(remaining).toHaveLength(5);
    expect(remaining.some((event) => event.type === 'test.old')).toBe(false);
  });
});

describe('model discovery parsing', () => {
  it('accepts provider/model lines and ignores noise', async () => {
    const { parseModelList } = await import('../apps/backend/src/models/service');
    const parsed = parseModelList([
      'opencode/model-a',
      '  kilo/~deepseek/deepseek-v4-flash-latest  ',
      'Available models:',
      'not a model',
      'opencode/model-a',
    ].join('\n'));
    expect(parsed).toEqual([
      'opencode/model-a',
      'kilo/~deepseek/deepseek-v4-flash-latest',
      'opencode/model-a',
    ]);
  });

  it('imports discovered models disabled, keeping presets enabled', async () => {
    const harness = await loadModules();
    const { syncModels } = await import('../apps/backend/src/models/service');
    expect(syncModels(['probeimport/alpha-model', 'probeimport/beta-model']))
      .toEqual({ discovered: 2, added: 2 });
    const rows = harness.db.select().from(harness.schema.models).all();
    const alpha = rows.find((model) => model.identifier === 'probeimport/alpha-model')!;
    expect(alpha.enabled).toBe(false);
    const presets = rows.filter((model) => !model.identifier.startsWith('probeimport/'));
    expect(presets.length).toBeGreaterThan(0);
    expect(presets.every((model) => model.enabled)).toBe(true);
    // Re-discovery is idempotent and does not re-add or re-enable.
    expect(syncModels(['probeimport/alpha-model'])).toEqual({ discovered: 1, added: 0 });
  });

  it('reorders the model queue by ids', async () => {
    const harness = await loadModules();
    const provider = harness.db.select().from(harness.schema.providers).get()!;
    const first = harness.db.select().from(harness.schema.models).get()!;
    const second = harness.methods.callMethod('model.add', {
      providerId: provider.id,
      identifier: 'backup/model',
    }) as { id: string };

    harness.methods.callMethod('model.reorder', { ids: [second.id, first.id] });
    // Scope to the two models under test: earlier tests in this file
    // may have imported additionally discovered catalog rows.
    const models = harness.db.select().from(harness.schema.models)
      .all()
      .filter((model) => model.id === first.id || model.id === second.id)
      .toSorted((left, right) => left.priority - right.priority);
    expect(models.map((model) => model.id)).toEqual([second.id, first.id]);
    expect(models[0]?.priority).toBeLessThan(models[1]?.priority ?? 0);

    // Re-applying the same order rewrites nothing: priorities (and
    // their updatedAt stamps) stay untouched.
    const stale = new Date('2026-01-01T00:00:00Z');
    for (const model of models) {
      harness.db.update(harness.schema.models).set({ updatedAt: stale })
        .where(eq(harness.schema.models.id, model.id)).run();
    }
    harness.methods.callMethod('model.reorder', { ids: [second.id, first.id] });
    for (const model of models) {
      const row = harness.db.select().from(harness.schema.models)
        .where(eq(harness.schema.models.id, model.id)).get()!;
      expect(row.updatedAt?.getTime()).toBe(stale.getTime());
    }
  });

  it('bulk-enables/disables models by id, counting only real changes', async () => {
    const harness = await loadModules();
    const { addModel, addProvider } = await import('../apps/backend/src/models/service');
    const provider = addProvider({ name: 'bulk-provider', maxConcurrency: 1 }) as { id: string };
    const mk = (identifier: string, enabled: boolean) => addModel({
      providerId: provider.id, identifier, enabled,
    }) as { id: string };
    const a = mk('bulk/a', false);
    const b = mk('bulk/b', false);
    const c = mk('bulk/c', true);

    // Enable all three (duplicate id deduped): only a+b actually change.
    const enabled = harness.methods.callMethod('model.setEnabled', {
      ids: [a.id, b.id, c.id, a.id], enabled: true,
    }) as { updated: number; total: number };
    expect(enabled).toEqual({ updated: 2, total: 3 });

    // Re-enable is a no-op count-wise; disable flips all three back.
    expect(harness.methods.callMethod('model.setEnabled', {
      ids: [a.id, b.id, c.id], enabled: true,
    })).toEqual({ updated: 0, total: 3 });
    expect(harness.methods.callMethod('model.setEnabled', {
      ids: [a.id, b.id, c.id], enabled: false,
    })).toEqual({ updated: 3, total: 3 });

    const rows = harness.db.select().from(harness.schema.models)
      .where(eq(harness.schema.models.providerId, provider.id)).all();
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.enabled === false)).toBe(true);

    // Unknown ids and empty lists are rejected, not silently skipped.
    expect(() => harness.methods.callMethod('model.setEnabled', {
      ids: ['no-such-model'], enabled: true,
    })).toThrow();
    expect(() => harness.methods.callMethod('model.setEnabled', {
      ids: [], enabled: true,
    })).toThrow();
  });
});
