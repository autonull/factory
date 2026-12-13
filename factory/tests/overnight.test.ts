import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { describe, expect, it } from 'vitest';
import { completionAdapter, createRepo, enqueue, loadModules, testDbPath, waitFor } from './harness';

process.env.DB_PATH = testDbPath();

describe('overnight simulation', () => {
  it('runs todos, fails over, restarts, and then runs maintenance', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    const complete = completionAdapter();
    let calls = 0;
    harness.setAdapter({
      async run(options) {
        calls += 1;
        if (calls === 1) {
          return {
            status: 'failed' as const, exitCode: 1, durationMs: 1,
            error: '503 service unavailable',
          };
        }
        return complete.run(options);
      },
    });

    db.update(t.providers).set({ health: 'healthy', currentConcurrency: 0 }).run();
    db.update(t.models).set({ availability: 'available', cooldownUntil: null }).run();
    const backupProvider = ulid();
    db.insert(t.providers).values({
      id: backupProvider,
      name: 'overnight-backup',
      connection: 'default',
      type: 'custom',
      maxConcurrency: 1,
      health: 'healthy',
    }).run();
    db.insert(t.models).values({
      id: ulid(),
      providerId: backupProvider,
      identifier: 'backup/overnight',
      displayName: 'overnight backup',
      priority: 200,
      availability: 'available',
    }).run();

    const project = harness.projects.registerProject({
      repoPath: createRepo({
        'TODO-a.md': '# A\n- [ ] one\n',
        'TODO-b.md': '# B\n- [ ] two\n',
        'TODO-c.md': '# C\n- [ ] three\n',
      }),
      config: { gitPolicy: 'factory_managed' },
    });
    enqueue(harness, project.id, ['TODO-a.md', 'TODO-b.md', 'TODO-c.md']);
    const { createMaintenance } = await import('../apps/backend/src/maintenance/service');
    createMaintenance({
      projectId: project.id,
      name: 'overnight-cleanup',
      prompt: 'Clean caches after the overnight run.',
      cooldownMinutes: 60,
    });

    let restarted = false;
    for (let step = 0; step < 200; step += 1) {
      const current = db.select().from(t.projects)
        .where(eq(t.projects.id, project.id))
        .get();
      if (!current) throw new Error('project disappeared');
      if (current.state === 'finished') break;
      if (!restarted && ['idle', 'selecting', 'preparing'].includes(current.state)
          && db.select().from(t.tasks)
            .where(eq(t.tasks.projectId, project.id))
            .all()
            .some((task) => task.status === 'completed')) {
        restarted = true;
        harness.recover();
        continue;
      }
      switch (current.state) {
        case 'idle':
          await harness.handlers.onIdle(current);
          break;
        case 'selecting':
          await harness.handlers.onSelecting(current);
          break;
        case 'preparing':
          await harness.handlers.onPreparing(current);
          break;
        case 'executing':
          await waitFor(() => {
            const execution = db.select().from(t.executions)
              .where(eq(t.executions.id, current.currentExecutionId ?? ''))
              .get();
            return execution && !['starting', 'running'].includes(execution.status)
              ? execution
              : null;
          }, 20_000);
          await harness.handlers.onExecuting(current);
          break;
        case 'checking':
          await harness.handlers.onChecking(current);
          break;
        case 'committing':
          await harness.handlers.onCommitting(current);
          break;
        case 'advancing':
          await harness.handlers.onAdvancing(current);
          break;
        default:
          throw new Error(`unexpected state ${current.state}`);
      }
    }

    const finished = db.select().from(t.projects)
      .where(eq(t.projects.id, project.id))
      .get()!;
    expect(finished.state).toBe('finished');
    expect(restarted).toBe(true);

    const tasks = db.select().from(t.tasks)
      .where(eq(t.tasks.projectId, project.id))
      .all();
    expect(tasks.filter((task) => task.kind === 'todo')).toHaveLength(3);
    expect(tasks.filter((task) => task.kind === 'todo')
      .every((task) => task.status === 'completed')).toBe(true);
    expect(tasks.filter((task) => task.kind === 'maintenance')
      .every((task) => task.status === 'completed')).toBe(true);

    const active = db.select().from(t.executions)
      .where(eq(t.executions.projectId, project.id))
      .all()
      .filter((execution) => ['starting', 'running'].includes(execution.status));
    expect(active).toHaveLength(0);
    expect(db.select().from(t.providers).all()
      .every((provider) => provider.currentConcurrency === 0)).toBe(true);
    expect(db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, project.id))
      .all().filter((row) => row.status === 'open')).toHaveLength(0);
  }, 40_000);
});
