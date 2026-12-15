import { spawn } from 'node:child_process';
import { eq } from 'drizzle-orm';
import type { Project } from '@factory/shared';
import { describe, expect, it } from 'vitest';
import type { AdapterRunResult } from '../apps/backend/src/executions/adapter';
import {addBackupModel, completionAdapter, driveToState, enqueue, failFirstAdapter, insertExecution, loadModules, testDbPath, registerRepo, waitFor} from './harness';

process.env.DB_PATH = testDbPath();

type Harness = Awaited<ReturnType<typeof loadModules>>;

/** Register a one-task repo, enqueue it, and load its task/provider/model
 * rows — the setup seven recovery tests below repeat verbatim. */
function queuedTask(
  harness: Harness,
  files: Record<string, string> = { 'TODO.md': '# Task\n- [ ] do\n' },
  paths: string[] = ['TODO.md'],
) {
  const { db, schema: t } = harness;
  const projectId = registerRepo(harness, files).id;
  enqueue(harness, projectId, paths);
  return {
    projectId,
    task: db.select().from(t.tasks).where(eq(t.tasks.projectId, projectId)).get()!,
    provider: db.select().from(t.providers).get()!,
    model: db.select().from(t.models).get()!,
  };
}

/** Plant a running execution plus the lane/task pointers recovery tests need. */
function plantRunning(
  harness: Harness,
  id: string,
  setup: { projectId: string; taskId: string; modelId: string; providerId: string },
  opts: { state?: Project['state']; activeTask?: boolean; executionCount?: number; concurrency?: number } = {},
) {
  const { db, schema: t } = harness;
  insertExecution(harness, { id, ...setup });
  if (opts.activeTask) {
    db.update(t.tasks).set({
      status: 'active', currentExecutionId: id,
      ...(opts.executionCount ? { executionCount: opts.executionCount } : {}),
    }).where(eq(t.tasks.id, setup.taskId)).run();
  }
  if (opts.state) {
    db.update(t.projects).set({ state: opts.state, currentTaskId: setup.taskId, currentExecutionId: id })
      .where(eq(t.projects.id, setup.projectId)).run();
  }
  if (opts.concurrency) db.update(t.providers).set({ currentConcurrency: opts.concurrency }).run();
}
describe('model selection and recovery', () => {
  it('reserves and releases slots idempotently, then fails over', async () => {
    const harness = await loadModules();
    const { db, schema: t, selector } = harness;
    const project = registerRepo(harness, { 'TODO.md': '# Task\n- [ ] do\n' });
    const loaded = harness.db.select().from(t.projects)
      .where(eq(t.projects.id, project.id))
      .get()!;
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;

    const selection = selector.select(loaded);
    expect(selection).toEqual({
      modelId: model.id,
      providerId: provider.id,
      identifier: model.identifier,
    });
    expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
      ?.currentConcurrency).toBe(1);

    db.update(t.providers).set({ currentConcurrency: 0 }).run();
    insertExecution(harness, { id: 'exec-release', projectId: project.id, modelId: model.id, providerId: provider.id });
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
      ?.availability).toBe('cooldown');

    // Cooldowns expire: once past, the model (and its down provider) are
    // selectable again instead of being disabled forever.
    db.update(t.models).set({ cooldownUntil: new Date(Date.now() - 1_000) }).run();
    db.update(t.providers).set({ health: 'down', currentConcurrency: 0 }).run();
    const recovered = selector.select(loaded);
    expect(recovered?.modelId).toBe(model.id);
    expect(db.select().from(t.models).where(eq(t.models.id, model.id)).get()
      ?.availability).toBe('available');
  });

  it('recovers stale executions and transient project state', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const { projectId, task, provider, model } = queuedTask(harness);

    plantRunning(harness, 'exec-stale', { projectId, taskId: task.id, modelId: model.id, providerId: provider.id }, { state: 'executing', activeTask: true, concurrency: 1 });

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

  it('does not kill a recycled pid and blocks the lane instead', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const project = registerRepo(harness, { 'TODO.md': '# Task\n- [ ] do\n' });
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;

    // An unrelated long-lived process standing in for a recycled pid:
    // recovery must not SIGTERM/SIGKILL it just because an old execution
    // row recorded its pid.
    const sleeper = spawn('sleep', ['60'], { detached: true });
    sleeper.unref();
    try {
      db.update(t.projects).set({ state: 'executing' })
        .where(eq(t.projects.id, project.id)).run();
      insertExecution(harness, {
        id: 'exec-recycled', projectId: project.id, modelId: model.id, providerId: provider.id, pid: sleeper.pid!,
      });

      harness.recover();

      expect(() => process.kill(sleeper.pid!, 0)).not.toThrow();
      expect(db.select().from(t.executions).where(eq(t.executions.id, 'exec-recycled')).get())
        .toMatchObject({ status: 'crashed' });
      expect(db.select().from(t.projects).where(eq(t.projects.id, project.id)).get())
        .toMatchObject({ state: 'blocked' });
      const intervention = db.select().from(t.interventions)
        .where(eq(t.interventions.projectId, project.id)).get()!;
      expect(intervention.reason).toBe('orphan_unverified');
    } finally {
      try { process.kill(-sleeper.pid!, 'SIGKILL'); } catch { /* already gone */ }
    }
  });

  it('bounds and filters execution.list, and rejects absurd config values', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const first = registerRepo(harness, { 'TODO.md': '# A\n- [ ] do\n' });
    const second = registerRepo(harness, { 'TODO.md': '# B\n- [ ] do\n' });
    const provider = db.select().from(t.providers).get()!;
    const model = db.select().from(t.models).get()!;
    for (const [projectId, ids] of [[first.id, ['l1', 'l2', 'l3']], [second.id, ['x1']]] as const) {
      for (const id of ids) {
        insertExecution(harness, { id, projectId, modelId: model.id, providerId: provider.id, status: 'completed' });
      }
    }
    const filtered = harness.methods.callMethod(
      'execution.list', { projectId: first.id, limit: 2 },
    ) as Array<{ id: string }>;
    expect(filtered).toHaveLength(2);
    expect(filtered.every((row) => ['l1', 'l2', 'l3'].includes(row.id))).toBe(true);

    // >2^31ms would overflow Node's setTimeout and fire after ~1ms.
    expect(() => harness.methods.callMethod('project.update', {
      id: first.id,
      config: { executionTimeoutMs: 2_147_483_648 },
    })).toThrow(/executionTimeoutMs/);
    expect(() => harness.methods.callMethod('project.update', {
      id: first.id,
      config: { maxContinuations: 10_000 },
    })).toThrow(/maxContinuations/);
  });

  it('makes intervention resolution idempotent', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const project = registerRepo(harness, { 'TODO.md': '# Task\n- [ ] do\n' });
    enqueue(harness, project.id, ['TODO.md']);
    const task = db.select().from(t.tasks).where(eq(t.tasks.projectId, project.id)).get()!;
    db.update(t.projects).set({ state: 'blocked' }).where(eq(t.projects.id, project.id)).run();
    db.update(t.tasks).set({ status: 'blocked' }).where(eq(t.tasks.id, task.id)).run();
    db.insert(t.interventions).values({
      id: 'iv-once',
      projectId: project.id,
      taskId: task.id,
      reason: 'execution_failure_limit',
      status: 'open',
    }).run();

    harness.methods.callMethod('intervention.resolve', { id: 'iv-once', status: 'resolved' });
    expect(db.select().from(t.interventions).where(eq(t.interventions.id, 'iv-once')).get())
      .toMatchObject({ status: 'resolved' });
    expect(db.select().from(t.projects).where(eq(t.projects.id, project.id)).get())
      .toMatchObject({ state: 'idle' });
    expect(db.select().from(t.tasks).where(eq(t.tasks.id, task.id)).get())
      .toMatchObject({ status: 'pending' });

    // A second, contradictory decision (double-click / second tab) must
    // be a no-op — never re-run the resolution side effects.
    harness.methods.callMethod('intervention.resolve', { id: 'iv-once', status: 'dismissed' });
    expect(db.select().from(t.interventions).where(eq(t.interventions.id, 'iv-once')).get())
      .toMatchObject({ status: 'resolved' });
    expect(db.select().from(t.projects).where(eq(t.projects.id, project.id)).get())
      .toMatchObject({ state: 'idle' });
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
    const failing = failFirstAdapter();
    harness.setAdapter(failing.adapter);

    const primary = db.select().from(t.models).get()!;
    const { modelId: backup } = addBackupModel(harness);

    const project = registerRepo(harness, { 'TODO.md': '# Task\n- [ ] do\n' });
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
    expect(failing.calls()).toBe(2);
  }, 20_000);

  it('does not start a second execution while one is active', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const { projectId, task, provider, model } = queuedTask(harness);

    plantRunning(harness, 'exec-active', { projectId, taskId: task.id, modelId: model.id, providerId: provider.id }, { state: 'preparing', activeTask: true });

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
    const { projectId, task, provider, model } = queuedTask(
      harness,
      { 'TODO-a.md': '# A\n- [ ] first\n', 'TODO-b.md': '# B\n- [ ] second\n' },
      ['TODO-a.md', 'TODO-b.md'],
    );

    plantRunning(harness, 'exec-interrupted', { projectId, taskId: task.id, modelId: model.id, providerId: provider.id }, { state: 'executing', activeTask: true, concurrency: 1 });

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
    const { projectId, task, provider, model } = queuedTask(harness);
    plantRunning(harness, 'exec-running', { projectId, taskId: task.id, modelId: model.id, providerId: provider.id }, { state: 'executing' });

    const { pauseProject } = await import('../apps/backend/src/projects/control');
    await pauseProject(projectId);
    expect(db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()?.state)
      .toBe('paused');
    expect(db.select().from(t.executions).where(eq(t.executions.id, 'exec-running')).get()?.status)
      .toBe('stopped');
  });

  it('resumes the same task after pause instead of stranding it active', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    harness.setAdapter(completionAdapter());
    const { projectId, task, provider, model } = queuedTask(harness);
    plantRunning(harness, 'exec-paused-task', { projectId, taskId: task.id, modelId: model.id, providerId: provider.id }, { state: 'executing', activeTask: true, executionCount: 1 });

    const { pauseProject, resumeProject } = await import('../apps/backend/src/projects/control');
    await pauseProject(projectId);
    expect(db.select().from(t.tasks).where(eq(t.tasks.id, task.id)).get()?.status).toBe('pending');

    resumeProject(projectId);
    await driveToState(harness, projectId, 'finished');
    expect(db.select().from(t.tasks).where(eq(t.tasks.id, task.id)).get()?.status).toBe('completed');
  }, 20_000);

  it('stopping a lane pauses it so the task does not restart', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    harness.setAdapter(completionAdapter());
    const { projectId, task, provider, model } = queuedTask(harness);
    plantRunning(harness, 'exec-stop-task', { projectId, taskId: task.id, modelId: model.id, providerId: provider.id }, { state: 'executing', activeTask: true });

    const { stopProjectExecution } = await import('../apps/backend/src/projects/control');
    await stopProjectExecution(projectId);
    expect(db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()?.state)
      .toBe('paused');
    expect(db.select().from(t.tasks).where(eq(t.tasks.id, task.id)).get()?.status).toBe('pending');
    const executions = db.select().from(t.executions)
      .where(eq(t.executions.projectId, projectId)).all();
    expect(executions).toHaveLength(1);
  });

  it('refuses skip/retry while the task is running', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const { projectId, task, provider, model } = queuedTask(harness);
    plantRunning(harness, 'exec-guard-task', { projectId, taskId: task.id, modelId: model.id, providerId: provider.id }, { activeTask: true });

    const { skipTask, retryTask } = await import('../apps/backend/src/tasks/service');
    expect(() => skipTask(task.id)).toThrow(/running execution/);
    expect(() => retryTask(task.id)).toThrow(/running execution/);
    expect(db.select().from(t.tasks).where(eq(t.tasks.id, task.id)).get()?.status).toBe('active');
  });

  it('watchdog timeout does not overwrite the stop-timeout lane block', async () => {
    const harness = await loadModules();
    const { db, schema: t, selector } = harness;
    const { projectId, task } = queuedTask(harness);
    // Adapter that ignores abort entirely: stop()'s bounded race expires
    // with the execution still running, so stop() blocks task+lane.
    let releaseRun: (result: AdapterRunResult) => void = () => {};
    harness.setAdapter({
      run: () => new Promise<AdapterRunResult>((resolve) => { releaseRun = resolve; }),
    });
    const before = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!;
    const selection = selector.select(before)!;
    const { executions } = await import('../apps/backend/src/executions/service');
    const execution = await executions.create({
      projectId,
      taskId: task.id,
      modelId: selection.modelId,
      providerId: selection.providerId,
      template: 'continue',
      baseSha: null,
    });
    const started = executions.start(execution.id);
    await waitFor(() => db.select().from(t.executions)
      .where(eq(t.executions.id, execution.id)).get()?.status === 'running');
    db.update(t.executions)
      .set({ startedAt: new Date(Date.now() - before.config.executionTimeoutMs - 120_000) })
      .where(eq(t.executions.id, execution.id)).run();
    db.update(t.projects).set({ state: 'executing' }).where(eq(t.projects.id, projectId)).run();

    await harness.handlers.onExecuting(
      db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!,
    );

    expect(db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()?.state)
      .toBe('blocked');
    const blockedTask = db.select().from(t.tasks).where(eq(t.tasks.id, task.id)).get()!;
    expect(blockedTask.status).toBe('blocked');
    expect(blockedTask.failureCount).toBe(0);
    expect(db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, projectId)).all().map((row) => row.reason))
      .toContain('execution_stop_timeout');

    releaseRun({ status: 'stopped', exitCode: null, durationMs: 1, error: 'stopped' });
    await started;
  }, 30_000);

  it('executionOutput events fallback caps by bytes, not characters', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const { projectId, task, model, provider } = queuedTask(harness);
    insertExecution(harness, {
      id: 'exec-output-cap', projectId, taskId: task.id,
      modelId: model.id, providerId: provider.id,
    });
    // 700k chars but 2.1MB of UTF-8: a character-counted 2M budget
    // would return all of it; the byte budget must cap at 2,000,000.
    db.insert(t.events).values({
      projectId,
      executionId: 'exec-output-cap',
      type: 'execution.output',
      payload: { chunk: '€'.repeat(700_000) },
    }).run();
    const { executionOutput } = await import('../apps/backend/src/executions/repository');
    const { output, truncated } = executionOutput('exec-output-cap');
    expect(Buffer.byteLength(output)).toBeLessThanOrEqual(2_000_000);
    expect(Buffer.byteLength(output)).toBeGreaterThan(1_999_000);
    expect(output.endsWith('€')).toBe(true);
    expect(truncated).toBe(true);
  });

  it('wakeAfterProjectChange un-finishes a lane and stamps updatedAt', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const { projectId } = queuedTask(harness);
    const stale = new Date('2026-01-01T00:00:00Z');
    db.update(t.projects).set({ state: 'finished', updatedAt: stale })
      .where(eq(t.projects.id, projectId)).run();
    const { wakeAfterProjectChange } = await import('../apps/backend/src/tasks/service');
    wakeAfterProjectChange(projectId);
    const row = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!;
    expect(row.state).toBe('idle');
    expect(row.updatedAt?.getTime()).toBeGreaterThan(stale.getTime());
  });

  it('start() is not re-entrant and a synchronously throwing adapter fails cleanly', async () => {
    const harness = await loadModules();
    const { db, schema: t, selector } = harness;
    const { executions } = await import('../apps/backend/src/executions/service');

    // Double start: the second call must not spawn a second agent.
    {
      const { projectId, task, provider } = queuedTask(harness);
      let calls = 0;
      let releaseRun: (result: AdapterRunResult) => void = () => {};
      harness.setAdapter({
        run: () => {
          calls += 1;
          return new Promise<AdapterRunResult>((resolve) => { releaseRun = resolve; });
        },
      });
      const selection = selector.select(
        db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!,
      )!;
      const execution = await executions.create({
        projectId, taskId: task.id,
        modelId: selection.modelId, providerId: selection.providerId,
        template: 'continue', baseSha: null,
      });
      const first = executions.start(execution.id);
      const second = executions.start(execution.id);
      releaseRun({ status: 'completed', exitCode: 0, durationMs: 1 });
      await Promise.all([first, second]);
      expect(calls).toBe(1);
      expect(db.select().from(t.executions).where(eq(t.executions.id, execution.id)).get()?.status)
        .toBe('completed');
      expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
        ?.currentConcurrency).toBe(0);
    }

    // Synchronous adapter throw: resolves through fail(), slot released.
    {
      const { projectId, task, provider } = queuedTask(harness);
      harness.setAdapter({
        run: () => { throw new Error('spawn boom'); },
      });
      const selection = selector.select(
        db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!,
      )!;
      const execution = await executions.create({
        projectId, taskId: task.id,
        modelId: selection.modelId, providerId: selection.providerId,
        template: 'continue', baseSha: null,
      });
      await executions.start(execution.id);
      const row = db.select().from(t.executions).where(eq(t.executions.id, execution.id)).get()!;
      expect(row.status).toBe('failed');
      expect(row.error).toContain('spawn boom');
      expect(db.select().from(t.providers).where(eq(t.providers.id, provider.id)).get()
        ?.currentConcurrency).toBe(0);
    }
  }, 20_000);
});

