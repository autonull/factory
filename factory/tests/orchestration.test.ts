import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testDbPath, createRepo, completionAdapter, loadModules, waitFor } from './harness';

process.env.DB_PATH = testDbPath();

describe('walking skeleton', () => {
  it('registers a repository and advances its queue to finished', async () => {
    const harness = await loadModules();
    const { schema: t } = harness;
    harness.setAdapter(completionAdapter());

    const repo = createRepo({
      'TODO-a.md': '# A\n- [ ] first\n',
      'TODO-b.md': '# B\n- [ ] second\n',
    });

    const app = await harness.buildServer();
    await app.ready();

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { repoPath: repo },
    });
    expect(response.statusCode).toBe(201);
    const project = response.json<{ id: string; state: string }>();

    const tasks = harness.db.select().from(t.tasks)
      .where(eq(t.tasks.projectId, project.id))
      .all();
    expect(tasks.map((task) => task.path)).toEqual(['TODO-a.md', 'TODO-b.md']);

    await drive(harness, project.id);

    const finished = harness.db.select().from(t.projects)
      .where(eq(t.projects.id, project.id))
      .get();
    expect(finished?.state).toBe('finished');

    const completed = harness.db.select().from(t.tasks)
      .where(eq(t.tasks.projectId, project.id))
      .all();
    expect(completed.every((task) => task.status === 'completed')).toBe(true);
    expect(completed.every((task) => (task.meta.commits?.length ?? 0) > 0)).toBe(true);

    const executions = harness.db.select().from(t.executions)
      .where(eq(t.executions.projectId, project.id))
      .all();
    expect(executions).toHaveLength(2);
    expect(executions.every((execution) => execution.status === 'completed')).toBe(true);
    expect(executions[0]?.slotReleased).toBe(true);

    await app.close();
  }, 20_000);
});

async function drive(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
) {
  const { handlers } = harness;
  for (let step = 0; step < 80; step += 1) {
    const project = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, projectId))
      .get();
    if (!project) throw new Error('project disappeared');
    switch (project.state) {
      case 'finished':
        return;
      case 'idle':
        await handlers.onIdle(project);
        break;
      case 'selecting':
        await handlers.onSelecting(project);
        break;
      case 'preparing':
        await handlers.onPreparing(project);
        break;
      case 'executing': {
        const execution = await waitFor(() => {
          const current = harness.db.select().from(harness.schema.executions)
            .where(eq(harness.schema.executions.id, project.currentExecutionId ?? ''))
            .get();
          return current && ['completed', 'failed', 'crashed', 'stopped'].includes(current.status)
            ? current
            : null;
        });
        expect(execution).toBeTruthy();
        await handlers.onExecuting(project);
        break;
      }
      case 'checking':
        await handlers.onChecking(project);
        break;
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
  throw new Error('queue did not finish');
}
