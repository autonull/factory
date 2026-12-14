import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  completionAdapter, createRepo, enqueue, loadModules, testDbPath, waitFor,
} from './harness';

process.env.DB_PATH = testDbPath();
const sleep = (ms: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

describe('per-project parallelism', () => {
  it('runs lanes in parallel, one execution per lane, honours the master switch', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const complete = completionAdapter();

    // Block every agent run until released (or aborted by a stop).
    const resolvers = new Map<string, () => Promise<void>>();
    harness.setAdapter({
      run(options) {
        return new Promise((resolve) => {
          let settled = false;
          const done = (result: { status: 'completed' | 'stopped'; exitCode: number | null; durationMs: number; error?: string }) => {
            if (!settled) {
              settled = true;
              resolve(result);
            }
          };
          options.signal.addEventListener('abort', () => {
            done({ status: 'stopped', exitCode: null, durationMs: 1, error: 'stopped' });
          }, { once: true });
          resolvers.set(options.cwd, async () => {
            const result = await complete.run(options);
            done({ status: result.status === 'completed' ? 'completed' : 'stopped', exitCode: result.exitCode, durationMs: result.durationMs });
          });
        });
      },
    });

    db.update(t.providers).set({ health: 'healthy', currentConcurrency: 0, maxConcurrency: 10 }).run();
    db.update(t.models).set({ availability: 'available', cooldownUntil: null }).run();

    const repoA = createRepo({
      'TODO.md': '# A\n- [ ] a1\n',
      'TODO-b.md': '# A2\n- [ ] a2\n',
    });
    const repoB = createRepo({ 'TODO.md': '# B\n- [ ] b1\n' });
    const projectA = harness.projects.registerProject({ repoPath: repoA });
    const projectB = harness.projects.registerProject({ repoPath: repoB });
    enqueue(harness, projectA.id, ['TODO.md', 'TODO-b.md']);
    enqueue(harness, projectB.id, ['TODO.md']);

    const load = (id: string) => db.select().from(t.projects).where(eq(t.projects.id, id)).get()!;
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
          } catch { /* still blocked: fine */ }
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
    async function driveUntilRunning(id: string) {
      for (let i = 0; i < 40 && activeOf(id).length === 0; i += 1) {
        await step(id);
        await sleep(10);
      }
    }
    async function releaseAll() {
      const pending = [...resolvers.values()];
      resolvers.clear();
      for (const release of pending) await release();
    }
    async function runToCompletion(ids: string[]) {
      for (let i = 0; i < 400; i += 1) {
        if (ids.every((id) => load(id).state === 'finished')) return;
        await releaseAll();
        for (const id of ids) await step(id);
        await sleep(10);
      }
      throw new Error('projects did not finish');
    }

    // Both lanes dispatch and run simultaneously (one execution each).
    await driveUntilRunning(projectA.id);
    await driveUntilRunning(projectB.id);
    expect(activeOf(projectA.id)).toHaveLength(1);
    expect(activeOf(projectB.id)).toHaveLength(1);

    // The master switch stops and parks only its own lane.
    await harness.methods.callMethod('project.setEnabled', { id: projectA.id, enabled: false });
    const disabledA = load(projectA.id);
    expect(disabledA.enabled).toBe(false);
    expect(disabledA.state).toBe('paused');
    expect(activeOf(projectA.id)).toHaveLength(0);
    expect(activeOf(projectB.id)).toHaveLength(1);

    // While disabled, dispatch is gated even if a handler is invoked.
    await harness.handlers.onPreparing(disabledA);
    expect(activeOf(projectA.id)).toHaveLength(0);

    // Re-enable + resume: both lanes finish, A runs its two tasks in order.
    await harness.methods.callMethod('project.setEnabled', { id: projectA.id, enabled: true });
    expect(load(projectA.id).state).toBe('paused'); // enabling alone does not resume
    await harness.methods.callMethod('project.resume', { id: projectA.id });
    await runToCompletion([projectA.id, projectB.id]);

    const tasksA = db.select().from(t.tasks).where(eq(t.tasks.projectId, projectA.id)).all();
    const tasksB = db.select().from(t.tasks).where(eq(t.tasks.projectId, projectB.id)).all();
    expect(tasksA.every((task) => task.status === 'completed')).toBe(true);
    expect(tasksB.every((task) => task.status === 'completed')).toBe(true);
    expect(load(projectA.id).enabled).toBe(true);
  }, 60_000);
});
