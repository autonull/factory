import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type {
  AdapterRunOptions, AdapterRunResult,
} from '../apps/backend/src/executions/adapter';
import {
  completionAdapter, createRepo, enqueue, loadModules, testDbPath, waitFor,
} from './harness';

process.env.DB_PATH = testDbPath();

function reviewAdapter(prompts: string[], approveAfter: number) {
  const complete = completionAdapter();
  let continues = 0;
  let reviews = 0;
  return {
    async run(options: AdapterRunOptions): Promise<AdapterRunResult> {
      prompts.push(options.prompt);
      if (options.prompt.startsWith('Review the work')) {
        reviews += 1;
        const status = reviews >= approveAfter ? 'approved' : 'changes_requested';
        options.onEvent({
          kind: 'stdout',
          data: `STATUS: ${status}\nFix the edge case in the parser.\n`,
          ts: Date.now(),
        });
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      }

      continues += 1;
      if (continues === 1) return complete.run(options);
      writeFileSync(join(options.cwd, 'FIX.md'), '# fixed\n');
      execFileSync('git', ['-C', options.cwd, 'add', '-A']);
      execFileSync('git', ['-C', options.cwd, 'commit', '--quiet', '-m', 'fix: address review']);
      options.onEvent({ kind: 'stdout', data: 'applied review feedback\n', ts: Date.now() });
      options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
      return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
    },
  };
}

describe('review stage', () => {
  it('feeds changes back into the next continue prompt, then approves', async () => {
    const harness = await loadModules();
    const prompts: string[] = [];
    harness.setAdapter(reviewAdapter(prompts, 2));

    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { reviewPolicy: 'always', maxReviews: 3, verificationPolicy: 'none' },
    });
    enqueue(harness, project.id, ['TODO.md']);

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');

    const task = harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.projectId, project.id))
      .get()!;
    expect(task.reviewCount).toBe(1);
    expect(task.meta.review?.outcome).toBe('approved');
    expect(task.meta.review?.feedback).toContain('Fix the edge case');
    expect(prompts.filter((prompt) => prompt.startsWith('Review the work'))).toHaveLength(2);
    expect(prompts.filter((prompt) => prompt.includes('Fix the edge case'))).toHaveLength(1);
  }, 20_000);

  it('blocks when the review limit is reached', async () => {
    const harness = await loadModules();
    harness.setAdapter(reviewAdapter([], 99));

    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { reviewPolicy: 'always', maxReviews: 1, verificationPolicy: 'none' },
    });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .all().map((row) => row.reason)).toContain('review_limit');
  }, 20_000);

  it('blocks when the review output has no status line', async () => {
    const harness = await loadModules();
    const complete = completionAdapter();
    harness.setAdapter({
      async run(options) {
        if (options.prompt.startsWith('Review the work')) {
          options.onEvent({ kind: 'stdout', data: 'looks fine to me\n', ts: Date.now() });
          options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
          return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
        }
        return complete.run(options);
      },
    });

    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { reviewPolicy: 'always', maxReviews: 2, verificationPolicy: 'none' },
    });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .all().map((row) => row.reason)).toContain('review_missing_status');
  }, 20_000);
});

describe('git policies', () => {
  it('commits factory_managed work only after verification passes', async () => {
    const harness = await loadModules();
    const { readFileSync } = await import('node:fs');
    harness.setAdapter({
      async run(options) {
        const match = options.prompt.match(/Task file: (.+)/);
        if (match?.[1]) {
          const file = join(options.cwd, match[1].trim());
          writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- factory:status: complete -->\n`);
        }
        writeFileSync(join(options.cwd, 'CHANGE.md'), '# change\n');
        options.onEvent({ kind: 'stdout', data: 'left changes uncommitted\n', ts: Date.now() });
        options.onEvent({ kind: 'finished', data: { status: 'completed' }, ts: Date.now() });
        return { status: 'completed' as const, exitCode: 0, durationMs: 1 };
      },
    });

    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'package.json': '{}', 'TODO.md': '# Task\n- [ ] do\n' }),
      config: {
        gitPolicy: 'factory_managed',
        verificationPolicy: 'required',
        verificationRequiredSuites: ['unit'],
      },
    });
    enqueue(harness, project.id, ['TODO.md']);
    const loaded = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id))
      .get()!;
    harness.db.update(harness.schema.projects).set({
      meta: {
        ...loaded.meta,
        detected: {
          suites: [{
            name: 'unit', tool: 'node', type: 'test',
            command: process.execPath,
            args: ['-e', 'console.log("Tests: 1 passed")'],
            filePatterns: ['package.json'], timeoutMs: 10_000,
          }],
        },
      },
    }).where(eq(harness.schema.projects.id, project.id)).run();

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');
    const subject = execFileSync('git', ['-C', project.repoPath, 'log', '-1', '--format=%s'], {
      encoding: 'utf8',
    }).trim();
    expect(subject).toBe('factory: complete TODO.md');
  }, 20_000);

  it('waits for human approval, then records the commit and completes', async () => {
    const harness = await loadModules();
    harness.setAdapter(completionAdapter());

    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { gitPolicy: 'human_approval', verificationPolicy: 'none' },
    });
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    const intervention = harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .get()!;
    expect(intervention.reason).toBe('commit_approval_required');

    const resolved = harness.methods.callMethod('intervention.resolve', {
      id: intervention.id,
      status: 'resolved',
    }) as { status: string };
    expect(resolved.status).toBe('resolved');

    const task = harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.projectId, project.id))
      .get()!;
    expect(task.status).toBe('completed');
    expect(task.meta.commits?.length).toBeGreaterThan(0);

    const after = harness.db.select().from(harness.schema.projects)
      .where(eq(harness.schema.projects.id, project.id))
      .get()!;
    expect(after.state).toBe('idle');
    expect(after.currentTaskId).toBeNull();
  }, 20_000);
});

describe('maintenance on idle', () => {
  it('creates and completes an on_idle maintenance task', async () => {
    const harness = await loadModules();
    const prompts: string[] = [];
    const complete = completionAdapter();
    harness.setAdapter({
      async run(options) {
        prompts.push(options.prompt);
        return complete.run(options);
      },
    });

    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'README.md': '# Empty\n' }),
      config: { gitPolicy: 'factory_managed' },
    });
    const { createMaintenance } = await import('../apps/backend/src/maintenance/service');
    createMaintenance({
      projectId: project.id,
      name: 'cleanup',
      description: 'Remove stale caches',
      prompt: 'Clean caches and update notices.',
      cooldownMinutes: 60,
    });

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');

    const task = harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.projectId, project.id))
      .get()!;
    expect(task.kind).toBe('maintenance');
    expect(task.status).toBe('completed');
    // Registration seeds the built-in jobs; scope to this test's own job.
    const job = harness.db.select().from(harness.schema.maintenanceJobs)
      .where(eq(harness.schema.maintenanceJobs.projectId, project.id))
      .all().find((row) => row.name === 'cleanup')!;
    expect(job.executionCount).toBe(1);
    expect(job.lastRunAt).not.toBeNull();
    expect(prompts.some((prompt) => prompt.includes('Clean caches and update notices.')))
      .toBe(true);
  }, 20_000);

  it('runs pending work in queue order, not by kind', async () => {
    const harness = await loadModules();
    const { db, schema: t, handlers } = harness;
    const projectId = harness.projects.registerProject({
      repoPath: createRepo({ 'README.md': '# Empty\n' }),
    }).id;
    const { createMaintenance } = await import('../apps/backend/src/maintenance/service');
    const { createTask, reorderTasks } = await import('../apps/backend/src/tasks/service');
    createMaintenance({
      projectId,
      name: 'cleanup',
      prompt: 'Clean caches.',
      cooldownMinutes: 60,
    });

    const project = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get()!;
    const maintenance = handlers.selectNextWork(project);
    expect(maintenance?.kind).toBe('maintenance');

    // Queued later, so it runs later — kind no longer jumps the queue.
    const todo = createTask(projectId, { path: 'TODO-new.md' });
    expect(handlers.selectNextWork(project)?.kind).toBe('maintenance');

    reorderTasks({ projectId, taskId: todo.id, position: 0 });
    expect(handlers.selectNextWork(project)?.kind).toBe('todo');
  });
});

async function driveToState(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
  target: string,
) {
  const { handlers } = harness;
  for (let step = 0; step < 160; step += 1) {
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
      case 'executing': {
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
      }
      case 'checking':
        await handlers.onChecking(project);
        break;
      case 'reviewing': {
        await waitFor(() => {
          const execution = project.currentExecutionId
            ? harness.db.select().from(harness.schema.executions)
              .where(eq(harness.schema.executions.id, project.currentExecutionId))
              .get()
            : null;
          return execution && !['starting', 'running'].includes(execution.status)
            ? execution
            : null;
        }, 20_000);
        await handlers.onReviewing(project);
        break;
      }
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
