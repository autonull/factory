import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {addBackupModel, driveToState, enqueue, failFirstAdapter, loadModules, testDbPath, registerRepo} from './harness';

process.env.DB_PATH = testDbPath();

describe('overnight simulation', () => {
  it('runs todos, fails over, restarts, and then runs maintenance', async () => {
    const harness = await loadModules();
    const { db, schema: t } = harness;
    harness.setAdapter(failFirstAdapter().adapter);

    db.update(t.providers).set({ health: 'healthy', currentConcurrency: 0 }).run();
    db.update(t.models).set({ availability: 'available', cooldownUntil: null }).run();
    addBackupModel(harness, {
      name: 'overnight-backup', identifier: 'backup/overnight', displayName: 'overnight backup',
    });

    const project = registerRepo(harness, { 'TODO-a.md': '# A\n- [ ] one\n', 'TODO-b.md': '# B\n- [ ] two\n', 'TODO-c.md': '# C\n- [ ] three\n', }, { gitPolicy: 'factory_managed' });
    enqueue(harness, project.id, ['TODO-a.md', 'TODO-b.md', 'TODO-c.md']);
    const { createMaintenance } = await import('../apps/backend/src/maintenance/service');
    createMaintenance({
      projectId: project.id,
      name: 'overnight-cleanup',
      prompt: 'Clean caches after the overnight run.',
      cooldownMinutes: 60,
    });

    let restarted = false;
    await driveToState(harness, project.id, 'finished', {
      maxSteps: 200,
      onStep: (current) => {
        if (!restarted && ['idle', 'selecting', 'preparing'].includes(current.state)
            && db.select().from(t.tasks)
              .where(eq(t.tasks.projectId, project.id))
              .all()
              .some((task) => task.status === 'completed')) {
          restarted = true;
          harness.recover();
          return true;
        }
        return false;
      },
    });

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
