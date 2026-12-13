import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createRepo, loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();

describe('model selection and recovery', () => {
  it('reserves and releases slots idempotently, then fails over', async () => {
    const harness = await loadModules();
    const { db, schema: t, selector } = harness;
    const app = await harness.buildServer();
    await app.ready();

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }) },
    });
    const project = response.json<{ id: string }>();
    const loaded = harness.db.select().from(t.projects)
      .where(eq(t.projects.id, project.id))
      .get()!;
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;

    const selection = selector.select(loaded);
    expect(selection).toEqual({ modelId: model.id, providerId: provider.id });
    expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
      ?.currentConcurrency).toBe(1);

    db.update(t.providers).set({ currentConcurrency: 0 }).run();
    db.insert(t.executions).values({
      id: 'exec-release',
      projectId: project.id,
      taskId: null,
      modelId: model.id,
      providerId: provider.id,
      template: 'continue',
      status: 'running',
    }).run();
    db.update(t.providers).set({ currentConcurrency: 1 }).run();

    selector.releaseForExecution('exec-release');
    selector.releaseForExecution('exec-release');
    expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
      ?.currentConcurrency).toBe(0);

    db.update(t.models).set({ availability: 'available' }).run();
    selector.reportFailure(model.id, 'TypeError: coding mistake');
    expect(db.select().from(t.models).where(eq(t.models.id, model.id)).get()
      ?.availability).toBe('available');

    selector.reportFailure(model.id, '429 rate limit');
    expect(db.select().from(t.models).where(eq(t.models.id, model.id)).get()
      ?.availability).toBe('degraded');

    db.update(t.providers).set({ health: 'down' }).run();
    expect(selector.select(loaded)).toBeNull();
    await app.close();
  });

  it('recovers stale executions and transient project state', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const app = await harness.buildServer();
    await app.ready();

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }) },
    });
    const projectId = response.json<{ id: string }>().id;
    const task = db.select().from(t.tasks).where(eq(t.tasks.projectId, projectId)).get()!;
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;

    db.update(t.projects).set({
      state: 'executing',
      currentTaskId: task.id,
      currentExecutionId: 'exec-stale',
    }).where(eq(t.projects.id, projectId)).run();
    db.update(t.tasks).set({ status: 'active', currentExecutionId: 'exec-stale' }).run();
    db.update(t.providers).set({ currentConcurrency: 1 }).run();
    db.insert(t.executions).values({
      id: 'exec-stale',
      projectId,
      taskId: task.id,
      modelId: model.id,
      providerId: provider.id,
      template: 'continue',
      status: 'running',
      pid: null,
    }).run();

    harness.recover();

    expect(db.select().from(t.projects).where(eq(t.projects.id, projectId)).get())
      .toMatchObject({ state: 'idle', currentExecutionId: null, currentTaskId: null });
    expect(db.select().from(t.executions).where(eq(t.executions.id, 'exec-stale')).get())
      .toMatchObject({ status: 'crashed' });
    expect(db.select().from(t.tasks).where(eq(t.tasks.id, task.id)).get())
      .toMatchObject({ status: 'pending' });
    expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
      ?.currentConcurrency).toBe(0);

    await app.close();
  });

  it('appends ordered events and broadcasts each append', async () => {
    const harness = await loadModules();
    const broadcasts: number[] = [];
    harness.setBroadcaster((message) => {
      if (message.kind === 'event') broadcasts.push(message.seq);
    });

    const first = harness.eventLog.append({
      type: 'project.state.changed',
      payload: { from: 'idle', to: 'selecting' },
    });
    const second = harness.eventLog.append({ type: 'system.note', payload: { ok: true } });

    expect(second).toBeGreaterThan(first);
    expect(harness.eventLog.maxSeq()).toBe(second);
    expect(broadcasts).toEqual([first, second]);
  });
});
