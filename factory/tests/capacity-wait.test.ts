import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  completionAdapter, createRepo, enqueue, loadModules, testDbPath, waitFor,
} from './harness';

process.env.DB_PATH = testDbPath();
const sleep = (ms: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

type Harness = Awaited<ReturnType<typeof loadModules>>;

function resetCatalog(harness: Harness, health: 'healthy' | 'down') {
  const { db, schema: t } = harness;
  db.update(t.providers).set({ health, currentConcurrency: 0, maxConcurrency: 1 }).run();
  db.update(t.models).set({ availability: 'available', cooldownUntil: null, enabled: true }).run();
}

describe('provider-slot capacity wait', () => {
  it('keeps a lane in preparing while slots are full, then dispatches without an intervention', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const complete = completionAdapter();
    resetCatalog(harness, 'healthy');

    const repoA = createRepo({ 'TODO.md': '# A\n- [ ] a1\n' });
    const repoB = createRepo({ 'TODO.md': '# B\n- [ ] b1\n' });

    // Lane A blocks mid-run until released; lane B completes immediately.
    let releaseA: (() => Promise<void>) | null = null;
    harness.setAdapter({
      run(options) {
        if (options.cwd !== repoA) return complete.run(options);
        return new Promise((resolve) => {
          let settled = false;
          const done = (result: { status: 'completed' | 'stopped'; exitCode: number | null; durationMs: number }) => {
            if (!settled) {
              settled = true;
              resolve(result);
            }
          };
          options.signal.addEventListener('abort', () => {
            done({ status: 'stopped', exitCode: null, durationMs: 1 });
          }, { once: true });
          releaseA = async () => {
            const result = await complete.run(options);
            done({ status: result.status === 'completed' ? 'completed' : 'stopped', exitCode: result.exitCode, durationMs: result.durationMs });
          };
        });
      },
    });

    const projectA = harness.projects.registerProject({ repoPath: repoA });
    const projectB = harness.projects.registerProject({ repoPath: repoB });
    enqueue(harness, projectA.id, ['TODO.md']);
    enqueue(harness, projectB.id, ['TODO.md']);

    const load = (id: string) => db.select().from(t.projects).where(eq(t.projects.id, id)).get()!;
    const taskOf = (projectId: string) => db.select().from(t.tasks)
      .where(eq(t.tasks.projectId, projectId)).all()
      .find((task) => task.path === 'TODO.md')!;
    const activeOf = (id: string) => db.select().from(t.executions)
      .where(eq(t.executions.projectId, id)).all()
      .filter((execution) => ['starting', 'running'].includes(execution.status));
    async function step(id: string) {
      const project = load(id);
      const { handlers } = harness;
      switch (project.state) {
        case 'idle': await handlers.onIdle(project); break;
        case 'selecting': await handlers.onSelecting(project); break;
        case 'preparing': await handlers.onPreparing(project); break;
        case 'executing':
          try {
            await waitFor(() => {
              const execution = db.select().from(t.executions)
                .where(eq(t.executions.id, project.currentExecutionId ?? ''))
                .get();
              return execution && !['starting', 'running'].includes(execution.status) ? execution : null;
            }, 300);
          } catch { /* still running: fine */ }
          await handlers.onExecuting(load(id));
          break;
        case 'checking': await handlers.onChecking(project); break;
        case 'reviewing': await handlers.onReviewing(project); break;
        case 'verifying': await handlers.onVerifying(project); break;
        case 'committing': await handlers.onCommitting(project); break;
        case 'advancing': await handlers.onAdvancing(project); break;
        default: break; // paused / blocked / finished: nothing to drive
      }
    }
    async function driveUntil(id: string, done: () => boolean, maxSteps = 400) {
      for (let i = 0; i < maxSteps; i += 1) {
        if (done()) return;
        await step(id);
        await sleep(10);
      }
      if (!done()) throw new Error(`project ${id} did not reach expected state`);
    }

    // A takes the single provider slot and runs.
    await driveUntil(projectA.id, () => activeOf(projectA.id).length === 1, 40);
    expect(db.select().from(t.providers).all()
      .every((provider) => provider.currentConcurrency === 1)).toBe(true);

    // B reaches preparing and stays there across repeated ticks: no
    // block, no task change, no intervention, no execution.
    await driveUntil(projectB.id, () => load(projectB.id).state === 'preparing', 40);
    for (let i = 0; i < 3; i += 1) {
      await harness.handlers.onPreparing(load(projectB.id));
      await sleep(10);
    }
    expect(harness.selector.hasCapacityWait()).toBe(true);
    expect(load(projectB.id).state).toBe('preparing');
    expect(taskOf(projectB.id).status).toBe('pending');
    expect(db.select().from(t.executions)
      .where(eq(t.executions.projectId, projectB.id)).all()).toHaveLength(0);
    expect(db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, projectB.id)).all()).toHaveLength(0);

    // A finishes and frees the slot; B then dispatches on its own.
    await releaseA!();
    await driveUntil(projectA.id, () => load(projectA.id).state === 'finished');
    await driveUntil(projectB.id, () => load(projectB.id).state === 'finished');
    expect(taskOf(projectA.id).status).toBe('completed');
    expect(taskOf(projectB.id).status).toBe('completed');
    expect(db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, projectB.id)).all()).toHaveLength(0);
  }, 60_000);

  it('still blocks with no_available_model when the provider is down, not merely full', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    resetCatalog(harness, 'down');
    // A realistic outage shape: the sweep heals a bare `down` provider
    // whose models are available, so model failure cooldown is what
    // keeps selection empty here.
    db.update(t.models).set({
      availability: 'cooldown',
      cooldownUntil: new Date(Date.now() + 10 * 60_000),
    }).run();
    harness.setAdapter(completionAdapter());

    const repo = createRepo({ 'TODO.md': '# C\n- [ ] c1\n' });
    const project = harness.projects.registerProject({ repoPath: repo });
    enqueue(harness, project.id, ['TODO.md']);

    const load = (id: string) => db.select().from(t.projects).where(eq(t.projects.id, id)).get()!;
    for (let i = 0; i < 40 && load(project.id).state !== 'blocked'; i += 1) {
      const current = load(project.id);
      if (current.state === 'idle') await harness.handlers.onIdle(current);
      else if (current.state === 'selecting') await harness.handlers.onSelecting(current);
      else if (current.state === 'preparing') await harness.handlers.onPreparing(current);
      await sleep(10);
    }

    expect(harness.selector.hasCapacityWait()).toBe(false);
    expect(load(project.id).state).toBe('blocked');
    const task = db.select().from(t.tasks)
      .where(eq(t.tasks.projectId, project.id)).all()
      .find((item) => item.path === 'TODO.md')!;
    expect(task.status).toBe('blocked');
    const interventions = db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, project.id)).all();
    expect(interventions.map((item) => item.reason)).toContain('no_available_model');
  }, 60_000);
});
