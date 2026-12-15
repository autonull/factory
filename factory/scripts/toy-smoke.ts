import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Execution, Project, Snapshot, Task } from '@factory/shared';
import {
  connectWsClient, createChecks, ensureDashboardBuilt, factoryRoot as root, freePort,
  gitIn, makeRepo, scratchServerEnv, spawnFactoryServer, toyBinPath, waitForPoll, waitForServer,
} from './harness';

const keep = process.env.TOY_KEEP === '1';
const scratch = mkdtempSync(join(tmpdir(), 'factory-toy-'));
const toyBin = toyBinPath(root);

const repo = makeRepo(scratch, 'repo', {
  'TODO.md': '# Toy plan\n- [ ] implement the toy slice\n',
  'package.json': '{"name":"toy","private":true}\n',
}, { branch: 'factory', email: 'toy@factory.test', user: 'Factory Toy', message: 'toy: initial' });
const git = (args: string[]) => gitIn(repo, args);

const port = await freePort();
const realModel = process.env.TOY_MODEL;
ensureDashboardBuilt(root);
const env = scratchServerEnv(scratch, port, {
  OPENCODE_BIN: realModel ? (process.env.TOY_OPENCODE_BIN ?? 'opencode') : toyBin,
  FACTORY_MODELS: realModel ?? 'toy/toy-model',
});
const server = spawnFactoryServer(env, { detached: true });

const { checks, check } = createChecks();

try {
  const { status: httpStatus, body: html } = await waitForServer(port, server, () => true);
  check(
    'dashboard serves on HTTP',
    httpStatus === 200 && html.includes('id="root"'),
    `port ${port} status ${httpStatus}`,
  );

  const { call, close } = await connectWsClient(port, 15_000);
  let polls = 0;

  const project = await call<Project>('project.register', {
    repoPath: repo,
    config: {
      verificationPolicy: 'none',
      reviewPolicy: 'disabled',
      gitPolicy: 'opencode_managed',
      maxContinuations: 3,
      agent: 'crunch',
    },
  });
  check('toy project registered', Boolean(project.id), repo);

  await call('task.create', { projectId: project.id, path: 'TODO.md' });
  await call('promptJob.seed', { id: project.id });
  const jobs = await call<Array<{ id: string; name: string }>>('promptJob.list', { projectId: project.id });
  const refactor = jobs.find((job) => job.name === 'Refactor and clean up');
  check('built-in prompt jobs seeded', jobs.length >= 5, `${jobs.length} jobs`);
  if (!refactor) throw new Error('seeded Refactor job missing');

  await call('promptJob.run', { id: refactor.id, planPath: 'TODO.md', repeat: 1 });
  const gitStatus = await call<{ branch: string; dirty: boolean }>('project.git', { id: project.id });
  check('project.git shows branch and clean tree', gitStatus.branch === 'factory' && !gitStatus.dirty, gitStatus.branch);

  await call('system.resume');
  await call('project.start', { id: project.id });

  const timeoutMs = Number(process.env.TOY_TIMEOUT_MS ?? '90000');
  let snapshot: Snapshot;
  try {
    snapshot = await waitForPoll('toy tasks to complete', async () => {
      const current = await call<Snapshot>('snapshot.get');
      const tasks = current.tasksByProject[project.id] ?? [];
      if (polls++ % 10 === 0) {
        console.log('poll:', JSON.stringify({
          state: current.projects.find((p) => p.id === project.id)?.state,
          tasks: tasks.map((t) => `${t.kind}:${t.status}`),
          executions: (current.executions ?? []).map((e) => `${e.status}:${e.error ?? ''}`),
          interventions: current.interventions.map((item) => item.reason),
        }));
      }
      const done = tasks.length >= 2 && tasks.every((task) => task.status === 'completed');
      const finished = current.projects.find((p) => p.id === project.id)?.state === 'finished';
      return done && finished ? current : null;
    }, { timeoutMs, intervalMs: 500 });
  } catch { /* timeout: fetch once more so the checks report what finished */ 
    snapshot = await call<Snapshot>('snapshot.get');
  }
  const tasks = snapshot?.tasksByProject[project.id] ?? [];
  check('TODO task completed', tasks.some((t) => t.kind === 'todo' && t.status === 'completed'));
  check('prompt job task completed', tasks.some((t) => t.kind === 'maintenance' && t.status === 'completed'));
  check('project finished', snapshot?.projects.find((p) => p.id === project.id)?.state === 'finished');
  check('executions completed', (snapshot?.executions.length ?? 0) >= 2
    && snapshot!.executions.every((e) => ['completed'].includes(e.status)),
  `${snapshot?.executions.length ?? 0} executions`);
  check('work executions ran as the configured agent',
    (snapshot?.executions.length ?? 0) >= 2
    && snapshot!.executions.every((e) => e.agent === 'crunch'),
  (snapshot?.executions ?? []).map((e) => e.agent).join(','));

  const log = git(['log', '--format=%s']);
  const newCommits = log.split('\n').filter((line) => line && line !== 'toy: initial').length;
  check('agent committed at least one slice', newCommits >= 1, log.split('\n').join(' | '));
  check('toy work tree clean', git(['status', '--porcelain']) === '');

  // Quick prompt: the lane header "Summarize status" button path —
  // front-of-queue one-off + system.resume + project.start, no manual steps.
  const builtins = await call<Array<{ name: string; prompt: string }>>('promptJobs.builtins');
  check('built-in templates exposed', builtins.length >= 5
    && builtins.every((template) => template.name && template.prompt.trim()), `${builtins.length} templates`);
  const quickList = await call<Array<{
    name: string; prompt: string; requireCommit: boolean; agent?: string;
  }>>('prompt.quickList');
  const summarize = quickList.find((entry) => entry.name === 'Summarize status');
  check('Summarize status quick prompt exposed', Boolean(summarize?.prompt)
    && summarize?.requireCommit === false);
  if (summarize) {
    const headBefore = git(['rev-parse', 'HEAD']);
    const created = await call<Task[]>('task.createPrompt', {
      projectId: project.id,
      prompt: summarize.prompt,
      name: summarize.name,
      requireCommit: summarize.requireCommit,
      ...(summarize.agent ? { agent: summarize.agent } : {}),
      front: true,
    });
    await call('system.resume');
    await call('project.start', { id: project.id });

    let quickTask: { status: string } | undefined;
    let quickExecutionId: string | undefined;
    try {
      await waitForPoll('quick prompt to complete', async () => {
        const current = await call<Snapshot>('snapshot.get');
        quickTask = (current.tasksByProject[project.id] ?? []).find((task) => task.id === created[0]?.id);
        quickExecutionId = current.executions.find((e) => e.taskId === created[0]?.id)?.id;
        return quickTask?.status === 'completed' ? quickTask : null;
      }, { timeoutMs, intervalMs: 500 });
    } catch { /* timeout: the check below reports the status */ }
    check('quick prompt task completed', quickTask?.status === 'completed', quickTask?.status);
    let output = '';
    if (quickExecutionId) {
      output = (await call<{ output: string }>('execution.output', { id: quickExecutionId })).output;
    }
    if (quickExecutionId) {
      const quickExecution = await call<Execution>('execution.get', { id: quickExecutionId });
      check('quick prompt ran as the plan agent', quickExecution.agent === 'plan', quickExecution.agent ?? 'none');
    }
    check('quick output summarizes branch and TODO files',
      /branch/i.test(output) && /todo|plan/i.test(output),
      output.split('\n').slice(0, 3).join(' | '));
    check('quick prompt made no commit', git(['rev-parse', 'HEAD']) === headBefore);
    check('quick prompt tree stays clean', git(['status', '--porcelain']) === '');
  }

  close();
} catch (error) {
  check('toy smoke completed without errors', false, error instanceof Error ? error.message : String(error));
} finally {
  await server.stop();
  if (!keep) rmSync(scratch, { recursive: true, force: true });
}

const ok = checks.every((entry) => entry.ok);
console.log(JSON.stringify({ ok, scratch: keep ? scratch : '(removed)', checks }, null, 2));
if (!ok) console.log(`server log tail:\n${server.log().slice(-2000)}`);
process.exit(ok ? 0 : 1);
