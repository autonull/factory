import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testDbPath, completionAdapter, driveToState, enqueue, loadModules, registerRepo } from './harness';

process.env.DB_PATH = testDbPath();

describe('walking skeleton', () => {
  it('registers a repository and advances its queue to finished', async () => {
    const harness = await loadModules();
    const { schema: t } = harness;
    harness.setAdapter(completionAdapter());

    const project = registerRepo(harness, {
      'TODO-a.md': '# A\n- [ ] first\n',
      'TODO-b.md': '# B\n- [ ] second\n',
    });

    const before = harness.db.select().from(t.turns)
      .where(eq(t.turns.projectId, project.id))
      .all();
    expect(before).toHaveLength(0);
    enqueue(harness, project.id, ['TODO-a.md', 'TODO-b.md']);

    const tasks = harness.db.select().from(t.turns)
      .where(eq(t.turns.projectId, project.id))
      .all();
    expect(tasks.map((task) => task.path)).toEqual(['TODO-a.md', 'TODO-b.md']);

    await driveToState(harness, project.id, 'finished');

    const finished = harness.db.select().from(t.projects)
      .where(eq(t.projects.id, project.id))
      .get();
    expect(finished?.state).toBe('finished');

    const completed = harness.db.select().from(t.turns)
      .where(eq(t.turns.projectId, project.id))
      .all();
    expect(completed.every((task) => task.status === 'completed')).toBe(true);
    expect(completed.every((task) => (task.meta.commits?.length ?? 0) > 0)).toBe(true);

    const executions = harness.db.select().from(t.executions)
      .where(eq(t.executions.projectId, project.id))
      .all();
    expect(executions).toHaveLength(2);
    expect(executions.every((execution) => execution.status === 'completed')).toBe(true);
    expect(executions[0]?.slotReleased).toBe(true);

  }, 20_000);

  it('finishes a project with no TODO work', async () => {
    const harness = await loadModules();
    const project = registerRepo(harness, { 'README.md': '# No TODOs\n' });
    const loaded = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id))
      .get()!;
    await harness.handlers.onIdle(loaded);
    expect(harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id))
      .get()?.state).toBe('finished');
  });
});


