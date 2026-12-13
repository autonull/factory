import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();
process.env.EVENT_RETENTION_DAYS = '1';
process.env.MAX_EVENTS_PER_PROJECT = '5';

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

  it('reorders the model queue by ids', async () => {
    const harness = await loadModules();
    const provider = harness.db.select().from(harness.schema.providers).get()!;
    const first = harness.db.select().from(harness.schema.models).get()!;
    const second = harness.methods.callMethod('model.add', {
      providerId: provider.id,
      identifier: 'backup/model',
    }) as { id: string };

    harness.methods.callMethod('model.reorder', { ids: [second.id, first.id] });
    const models = harness.db.select().from(harness.schema.models)
      .all().toSorted((left, right) => left.priority - right.priority);
    expect(models.map((model) => model.id)).toEqual([second.id, first.id]);
    expect(models[0]?.priority).toBeLessThan(models[1]?.priority ?? 0);
  });
});
