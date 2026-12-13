import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { describe, expect, it } from 'vitest';
import {
  completionAdapter, createRepo, enqueue, loadModules, testDbPath, waitFor,
} from './harness';

process.env.DB_PATH = testDbPath();

describe('model selection and recovery', () => {
  it('reserves and releases slots idempotently, then fails over', async () => {
    const harness = await loadModules();
    const { db, schema: t, selector } = harness;
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
    });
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
  });

  it('recovers stale executions and transient project state', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const projectId = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
    }).id;
    enqueue(harness, projectId, ['TODO.md']);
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

  it('fails over to another provider after an outage in an active execution', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    db.update(t.providers).set({ health: 'healthy', currentConcurrency: 0 }).run();
    db.update(t.models).set({ availability: 'available', cooldownUntil: null }).run();
    let calls = 0;
    const complete = completionAdapter();
    harness.setAdapter({
      async run(options) {
        calls += 1;
        if (calls === 1) {
          return {
            status: 'failed', exitCode: 1, durationMs: 1,
            error: '503 service unavailable',
          };
        }
        return complete.run(options);
      },
    });

    const providerId = ulid();
    db.insert(t.providers).values({
      id: providerId,
      name: 'backup',
      connection: 'default',
      type: 'custom',
      maxConcurrency: 1,
      health: 'healthy',
    }).run();
    const backup = ulid();
    const primary = db.select().from(t.models).get()!;
    db.insert(t.models).values({
      id: backup,
      providerId,
      identifier: 'backup/model',
      displayName: 'backup model',
      priority: 200,
      availability: 'available',
    }).run();

    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
    });
    enqueue(harness, project.id, ['TODO.md']);
    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');

    const executions = db.select().from(t.executions)
      .where(eq(t.executions.projectId, project.id))
      .all();
    expect(executions).toHaveLength(2);
    expect(executions[0]?.status).toBe('failed');
    expect(executions[0]?.modelId).toBe(primary.id);
    expect(executions[1]?.status).toBe('completed');
    expect(executions[1]?.modelId).toBe(backup);
    expect(db.select().from(t.providers).where(eq(t.providers.id, primary.providerId)).get()
      ?.health).toBe('down');
    expect(calls).toBe(2);
  }, 20_000);

  it('does not start a second execution while one is active', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const projectId = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
    }).id;
    enqueue(harness, projectId, ['TODO.md']);
    const task = db.select().from(t.tasks).where(eq(t.tasks.projectId, projectId)).get()!;
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;

    db.insert(t.executions).values({
      id: 'exec-active',
      projectId,
      taskId: task.id,
      modelId: model.id,
      providerId: provider.id,
      template: 'continue',
      status: 'running',
    }).run();
    db.update(t.projects).set({
      state: 'preparing',
      currentTaskId: task.id,
      currentExecutionId: 'exec-active',
    }).where(eq(t.projects.id, projectId)).run();
    db.update(t.tasks).set({ status: 'active', currentExecutionId: 'exec-active' })
      .where(eq(t.tasks.id, task.id)).run();

    const loaded = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!;
    await harness.handlers.onPreparing(loaded);

    expect(db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()?.state)
      .toBe('executing');
    expect(db.select().from(t.executions)
      .where(eq(t.executions.projectId, projectId))
      .all()).toHaveLength(1);
  });

  it('recovers an interrupted project without concurrent executions', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    db.update(t.providers).set({ health: 'healthy', currentConcurrency: 0 }).run();
    db.update(t.models).set({ availability: 'available', cooldownUntil: null }).run();
    harness.setAdapter(completionAdapter());
    const projectId = harness.projects.registerProject({
      repoPath: createRepo({
        'TODO-a.md': '# A\n- [ ] first\n',
        'TODO-b.md': '# B\n- [ ] second\n',
      }),
    }).id;
    enqueue(harness, projectId, ['TODO-a.md', 'TODO-b.md']);
    const task = db.select().from(t.tasks).where(eq(t.tasks.projectId, projectId)).get()!;
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;

    db.insert(t.executions).values({
      id: 'exec-interrupted',
      projectId,
      taskId: task.id,
      modelId: model.id,
      providerId: provider.id,
      template: 'continue',
      status: 'running',
      pid: null,
    }).run();
    db.update(t.projects).set({
      state: 'executing',
      currentTaskId: task.id,
      currentExecutionId: 'exec-interrupted',
    }).where(eq(t.projects.id, projectId)).run();
    db.update(t.tasks).set({ status: 'active', currentExecutionId: 'exec-interrupted' })
      .where(eq(t.tasks.id, task.id)).run();
    db.update(t.providers).set({ currentConcurrency: 1 }).run();

    harness.recover();
    expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
      ?.currentConcurrency).toBe(0);
    expect(db.select().from(t.executions).where(eq(t.executions.id, 'exec-interrupted')).get()
      ?.status).toBe('crashed');

    const finished = await driveToState(harness, projectId, 'finished');
    expect(finished.state).toBe('finished');
    const active = db.select().from(t.executions)
      .where(eq(t.executions.projectId, projectId))
      .all()
      .filter((execution) => ['starting', 'running'].includes(execution.status));
    expect(active).toHaveLength(0);
    expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
      ?.currentConcurrency).toBe(0);
  }, 20_000);

  it('pauses a running project through the transition table', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const projectId = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
    }).id;
    enqueue(harness, projectId, ['TODO.md']);
    const task = db.select().from(t.tasks).where(eq(t.tasks.projectId, projectId)).get()!;
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;
    db.insert(t.executions).values({
      id: 'exec-running',
      projectId,
      taskId: task.id,
      modelId: model.id,
      providerId: provider.id,
      template: 'continue',
      status: 'running',
    }).run();
    db.update(t.projects).set({
      state: 'executing',
      currentTaskId: task.id,
      currentExecutionId: 'exec-running',
    }).where(eq(t.projects.id, projectId)).run();

    const { pauseProject } = await import('../apps/backend/src/projects/control');
    await pauseProject(projectId);
    expect(db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()?.state)
      .toBe('paused');
    expect(db.select().from(t.executions).where(eq(t.executions.id, 'exec-running')).get()?.status)
      .toBe('stopped');
  });
});

async function driveToState(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
  target: string,
) {
  const { handlers } = harness;
  for (let step = 0; step < 120; step += 1) {
    const project = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, projectId))
      .get();
    if (!project) throw new Error('project disappeared');
    if (project.state === target) return project;
    switch (project.state) {
      case 'idle':
        await handlers.onIdle(project);
        break;
      case 'selecting':
        await handlers.onSelecting(project);
        break;
      case 'preparing':
        await handlers.onPreparing(project);
        break;
      case 'executing':
        await waitFor(() => {
          const execution = harness.db.select().from(harness.schema.executions)
            .where(eq(harness.schema.executions.id, project.currentExecutionId ?? ''))
            .get();
          return execution && !['starting', 'running'].includes(execution.status)
            ? execution
            : null;
        }, 20_000);
        await handlers.onExecuting(project);
        break;
      case 'checking':
        await handlers.onChecking(project);
        break;
      case 'verifying': {
        await waitFor(() => {
          const run = project.currentVerificationRunId
            ? harness.db.select().from(harness.schema.verificationRuns)
              .where(eq(harness.schema.verificationRuns.id, project.currentVerificationRunId))
              .get()
            : null;
          return run && run.status !== 'running' ? run : null;
        }, 20_000);
        await handlers.onVerifying(project);
        break;
      }
      case 'committing':
        await handlers.onCommitting(project);
        break;
      case 'advancing':
        await handlers.onAdvancing(project);
        break;
      default:
        throw new Error(`unexpected state ${project.state}`);
    }
  }
  throw new Error('driver did not reach target');
}
