import { eq } from 'drizzle-orm';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeProjectConfig } from '@factory/shared';
import { createRepo, completionAdapter, enqueue, loadModules, testDbPath, waitFor } from './harness';

process.env.DB_PATH = testDbPath();

const node = process.execPath;

function suite(script: string, name = 'unit') {
  return {
    name,
    tool: 'node',
    type: 'test' as const,
    command: node,
    args: ['-e', script],
    filePatterns: ['package.json'],
    timeoutMs: 10_000,
  };
}

function setSuites(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
  suites: ReturnType<typeof suite>[],
) {
  const project = harness.db.select().from(harness.schema.projects)
    .where(eq(harness.schema.projects.id, projectId))
    .get()!;
  harness.db.update(harness.schema.projects).set({
    meta: { ...project.meta, detected: { suites } },
  }).where(eq(harness.schema.projects.id, projectId)).run();
}

function terminalRun(
  harness: Awaited<ReturnType<typeof loadModules>>,
  projectId: string,
) {
  return waitFor(() => {
    const run = harness.db.select().from(harness.schema.verificationRuns)
      .where(eq(harness.schema.verificationRuns.projectId, projectId))
      .all().at(-1);
    return run && run.status !== 'running' ? run : null;
  }, 10_000);
}

describe('verification', () => {
  it('reuses identical inputs and invalidates on an edit', async () => {
    const harness = await loadModules();
    const repo = createRepo({
      'package.json': JSON.stringify({ name: 'fixture' }),
      'TODO.md': '# Task\n- [ ] do\n',
    });
    const project = harness.projects.registerProject({
      repoPath: repo,
      config: { verificationPolicy: 'required', verificationRequiredSuites: ['unit'] },
    });
    setSuites(harness, project.id, [suite('console.log("Tests: 2 passed")')]);

    const { beginVerification } = await import('../apps/backend/src/verification/service');
    const first = beginVerification(project.id, 'manual');
    expect(first.reused).toBe(false);
    const finished = await terminalRun(harness, project.id);
    expect(finished.status).toBe('passed');

    const second = beginVerification(project.id, 'manual');
    expect(second.reused).toBe(true);
    expect(second.run.id).toBe(first.run.id);

    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'fixture', version: '2' }));
    const third = beginVerification(project.id, 'manual');
    expect(third.reused).toBe(false);
    expect(third.run.id).not.toBe(first.run.id);
  });

  it('discards the result when the tree changes during the run', async () => {
    const harness = await loadModules();
    const repo = createRepo({
      'package.json': JSON.stringify({ name: 'fixture' }),
      'TODO.md': '# Task\n- [ ] do\n',
    });
    const project = harness.projects.registerProject({
      repoPath: repo,
      config: { verificationPolicy: 'required', verificationRequiredSuites: ['unit'] },
    });
    // The suite edits a tracked file mid-run, then reports success: the
    // finish-time rehash must discard the pass instead of accepting it.
    setSuites(harness, project.id, [suite(
      "setTimeout(() => require('node:fs').appendFileSync('package.json', ' '), 300);"
      + " setTimeout(() => console.log('Tests: 1 passed'), 700);",
    )]);
    const { beginVerification } = await import('../apps/backend/src/verification/service');
    beginVerification(project.id, 'manual');
    const finished = await terminalRun(harness, project.id);
    expect(finished.status).toBe('error');
    expect(finished.summary?.note).toContain('changed during verification');
  });

  it('skips when the project has no detected suites', async () => {
    const harness = await loadModules();
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { verificationPolicy: 'required' },
    });
    const { beginVerification } = await import('../apps/backend/src/verification/service');
    const result = beginVerification(project.id, 'gate');
    expect(result.run.status).toBe('skipped');
    expect(harness.db.select().from(harness.schema.verificationRuns)
      .where(eq(harness.schema.verificationRuns.projectId, project.id))
      .all()).toHaveLength(1);
  });

  it('blocks the project when a required suite fails', async () => {
    const harness = await loadModules();
    harness.setAdapter(completionAdapter());
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'package.json': '{}', 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { verificationPolicy: 'required', verificationRequiredSuites: ['unit'] },
    });
    setSuites(harness, project.id, [suite('console.log("Tests: 1 failed"); process.exit(1)')]);
    enqueue(harness, project.id, ['TODO.md']);

    const blocked = await driveToState(harness, project.id, 'blocked');
    expect(blocked.state).toBe('blocked');
    const task = harness.db.select().from(harness.schema.tasks)
      .where(eq(harness.schema.tasks.projectId, project.id))
      .get()!;
    expect(task.status).toBe('blocked');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .all().map((row) => row.reason)).toContain('verification_failed');
  }, 20_000);

  it('passes the gate and finishes the project', async () => {
    const harness = await loadModules();
    harness.setAdapter(completionAdapter());
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'package.json': '{}', 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { verificationPolicy: 'required', verificationRequiredSuites: ['unit'] },
    });
    setSuites(harness, project.id, [suite('console.log("Tests: 1 passed")')]);
    enqueue(harness, project.id, ['TODO.md']);

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');
    const run = harness.db.select().from(harness.schema.verificationRuns)
      .where(eq(harness.schema.verificationRuns.projectId, project.id))
      .all().at(-1)!;
    expect(run.status).toBe('passed');
  }, 20_000);

  it('continues past a failing suite in advisory mode', async () => {
    const harness = await loadModules();
    harness.setAdapter(completionAdapter());
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'package.json': '{}', 'TODO.md': '# Task\n- [ ] do\n' }),
      config: { verificationPolicy: 'advisory' },
    });
    setSuites(harness, project.id, [suite('console.log("Tests: 1 failed"); process.exit(1)')]);
    enqueue(harness, project.id, ['TODO.md']);

    const finished = await driveToState(harness, project.id, 'finished');
    expect(finished.state).toBe('finished');
    const run = harness.db.select().from(harness.schema.verificationRuns)
      .where(eq(harness.schema.verificationRuns.projectId, project.id))
      .all().at(-1)!;
    expect(run.status).toBe('failed');
    expect(harness.db.select().from(harness.schema.interventions)
      .where(eq(harness.schema.interventions.projectId, project.id))
      .all()).toHaveLength(0);
  }, 20_000);
});

describe('verification detection', () => {
  it('detects TypeScript and Python suites from config files', async () => {
    const { inspectProject } = await import('../apps/backend/src/projects/inspect');
    const repo = createRepo({
      'package.json': JSON.stringify({
        devDependencies: { vitest: '^1', typescript: '^5' },
        scripts: { build: 'tsc' },
      }),
      'tsconfig.json': '{}',
      'pyproject.toml': '[tool.pytest.ini_options]\n',
      'pytest.ini': '[pytest]\n',
    });
    const inspected = inspectProject(repo, mergeProjectConfig());
    expect(inspected.detected.suites.map((item) => item.name))
      .toEqual(expect.arrayContaining(['unit', 'typecheck', 'build', 'pytest']));
  });

  it('detected build suite actually runs the package script', async () => {
    const { inspectProject } = await import('../apps/backend/src/projects/inspect');
    const { runSuites } = await import('../apps/backend/src/verification/runner');
    const repo = createRepo({
      'package.json': JSON.stringify({
        name: 'build-only', private: true, scripts: { build: 'node check.js' },
      }),
      'check.js': "console.log('build ok');\n",
    });
    const inspected = inspectProject(repo, mergeProjectConfig());
    const build = inspected.detected.suites.find((suite) => suite.name === 'build');
    expect(build).toBeTruthy();
    const { status } = await runSuites(repo, [build!], {});
    expect(status).toBe('passed');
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
