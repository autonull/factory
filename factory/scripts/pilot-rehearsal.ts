// Pilot rehearsal (TODO.factory.4 acceptance checklist on disposable
// data): drives a real server subprocess over the same WS API the
// dashboard uses. Covers the paths `factory:toy` does not — fresh-start
// posture, verification-gated factory_managed commit, provider failover,
// dirty-tree block (Resolve + Dismiss), Lane Stop/Resume on the same
// task, and a SIGKILL restart mid-run. No real models, no real repos.
// Usage: pnpm factory:pilot   (PILOT_KEEP=1 keeps the scratch dir)
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keep = process.env.PILOT_KEEP === '1';
const scratch = mkdtempSync(join(tmpdir(), 'factory-pilot-'));
const toyBin = join(root, 'scripts', 'toy-opencode.mjs');
chmodSync(toyBin, 0o755);

type AnyRec = Record<string, any>;
const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];
const check = (name: string, ok: boolean, detail?: string) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

function git(repo: string, args: string[]): string {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}
function makeRepo(name: string, files: Record<string, string>): string {
  const repo = join(scratch, name);
  mkdirSync(repo, { recursive: true });
  git(repo, ['init', '--quiet', '-b', 'pilot']);
  git(repo, ['config', 'user.email', 'pilot@factory.test']);
  git(repo, ['config', 'user.name', 'Factory Pilot']);
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(join(repo, file), content);
  }
  git(repo, ['add', '-A']);
  git(repo, ['commit', '--quiet', '-m', 'pilot: initial']);
  return repo;
}
function commitsSince(repo: string): string[] {
  return git(repo, ['log', '--format=%s']).split('\n').filter((line) => line && line !== 'pilot: initial');
}
function alive(pid: unknown): boolean {
  if (typeof pid !== 'number' || !pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
async function freePort(): Promise<number> {
  return new Promise((ready, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => ready(typeof address === 'object' && address ? address.port : 0));
    });
    server.on('error', reject);
  });
}

const port = await freePort();
if (!existsSync(join(root, 'apps/dashboard/dist/index.html'))) {
  execFileSync('pnpm', ['dashboard:build'], { cwd: root, stdio: 'inherit' });
}
const serverEnv = {
  ...process.env,
  DB_PATH: join(scratch, 'factory.db'),
  BACKUP_DIR: join(scratch, 'backups'),
  PORT: String(port),
  HOST: '127.0.0.1',
  FACTORY_TOKEN: '',
  START_PAUSED: 'true',
  DISABLE_PORTFOLIO_SYNC: 'true',
  OPENCODE_BIN: toyBin,
  FACTORY_MODEL_CONCURRENCY: '5',
  FACTORY_MODELS: 'pilotfail/fail503,pilot/toy,pilot/slow,pilot/nocommit',
};

let server: ChildProcess | null = null;
let serverLog = '';
async function startServer(): Promise<void> {
  serverLog = '';
  server = spawn('pnpm', ['exec', 'tsx', join(root, 'apps/backend/src/main.ts')], {
    cwd: root, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  });
  server.stdout?.on('data', (chunk) => { serverLog += chunk; });
  server.stderr?.on('data', (chunk) => { serverLog += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`server exited early (${server.exitCode})`);
    try {
      const status = await new Promise<number>((resolvePromise, reject) => {
        httpRequest({ host: '127.0.0.1', port, path: '/' }, (response) => {
          response.resume();
          resolvePromise(response.statusCode ?? 0);
        }).on('error', reject).end();
      });
      if (status === 200) return;
    } catch { /* not up yet */ }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 400));
  }
  throw new Error(`server did not come up within 30s\n${serverLog.slice(-1500)}`);
}
async function killServer(signal: NodeJS.Signals): Promise<void> {
  if (!server || server.exitCode !== null) return;
  try {
    process.kill(-server.pid!, signal);
  } catch {
    server.kill(signal);
  }
  await Promise.race([
    new Promise((resolvePromise) => server!.once('exit', resolvePromise)),
    new Promise((resolvePromise) => setTimeout(resolvePromise, 10_000)),
  ]);
  if (server.exitCode === null) {
    try {
      process.kill(-server.pid!, 'SIGKILL');
    } catch {
      server.kill('SIGKILL');
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  server = null;
}

interface WsClient { socket: WebSocket; call: (method: string, params?: AnyRec) => Promise<any>; close: () => void }
async function connect(): Promise<WsClient> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise<void>((ready, reject) => {
    socket.once('open', ready);
    socket.once('error', reject);
  });
  const responses = new Map<string, AnyRec>();
  const waiters = new Map<string, (value: never) => void>();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString()) as AnyRec;
    if (message.kind === 'ping') {
      socket.send(JSON.stringify({ kind: 'pong', ts: message.ts }));
      return;
    }
    if (message.kind === 'response' && message.id) {
      const waiter = waiters.get(message.id);
      if (waiter) waiter(message as never);
      else responses.set(message.id, message);
    }
  });
  let sequence = 0;
  const call = async (method: string, params: AnyRec = {}) => {
    const id = `r${sequence += 1}`;
    const existing = responses.get(id);
    const pending = existing
      ? Promise.resolve(existing)
      : new Promise<never>((ready) => waiters.set(id, ready));
    socket.send(JSON.stringify({ kind: 'request', id, method, params }));
    const response = await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error(`${method}: no response within 20s`)), 20_000).unref();
      }),
    ]) as AnyRec;
    if (!response.ok) throw new Error(`${method}: ${response.error?.message ?? 'failed'}`);
    return response.result;
  };
  socket.send(JSON.stringify({ kind: 'hello', lastSeq: 0 }));
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 300));
  return { socket, call, close: () => socket.close() };
}

const sleep = (ms: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function waitFor<T>(
  label: string,
  read: (snapshot: AnyRec) => T | null | undefined | false,
  client: WsClient,
  timeoutMs = 120_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: AnyRec = {};
  while (Date.now() < deadline) {
    last = await client.call('snapshot.get');
    const value = read(last);
    if (value) return value;
    await sleep(400);
  }
  throw new Error(`timed out waiting for ${label}; last snapshot ${
    JSON.stringify(last).slice(0, 600)}`);
}

const projectOf = (snap: AnyRec, id: string) => snap.projects.find((p: AnyRec) => p.id === id);
const tasksOf = (snap: AnyRec, id: string) => snap.tasksByProject[id] ?? [];
const executionsOf = (snap: AnyRec, taskId: string) =>
  (snap.executions as AnyRec[]).filter((e) => e.taskId === taskId);

let client: WsClient | null = null;
try {
  await startServer();
  client = await connect();
  const call = (method: string, params?: AnyRec) => client!.call(method, params);

  // -- Stage 1: fresh start posture (checklist item 1) -------------------
  {
    const snap = await call('snapshot.get');
    check('fresh start is paused', snap.system.paused === true);
    const preflight = await call('system.preflight', { run: true });
    const names = (preflight.checks as AnyRec[]).map((c) => c.name);
    check('preflight explains itself in plain words',
      preflight.ok === true
      && ['git', 'models', 'opencode', 'disk', 'auth'].every((name) => names.includes(name))
      && (preflight.checks as AnyRec[]).every((c) => typeof c.detail === 'string' && c.detail.length > 0),
      names.join(', '));
    check('snapshot carries preflight summary', snap.system.preflight?.ok === true);
  }

  // -- Stage 2: verification gate + factory_managed commit ---------------
  {
    const repo = makeRepo('verify', {
      'TODO.md': '# Plan\n- [ ] verified slice\n',
      'package.json': JSON.stringify({
        name: 'pilot-verify', private: true, scripts: { build: 'node check.js' },
      }),
      'check.js': "console.log('build ok');\n",
    });
    const project = await call('project.register', {
      repoPath: repo,
      config: {
        verificationPolicy: 'required', verificationRequiredSuites: ['build'],
        gitPolicy: 'factory_managed', reviewPolicy: 'disabled',
        modelPreferences: ['pilot/nocommit'], maxContinuations: 3,
      },
    });
    await call('task.create', { projectId: project.id, path: 'TODO.md' });
    await call('system.resume');
    await call('project.start', { id: project.id });
    const snap = await waitFor('verification-gated task to complete', (s) => {
      const task = tasksOf(s, project.id)[0];
      return task?.status === 'completed' ? s : null;
    }, client);
    const run = snap.latestVerificationByProject[project.id];
    check('verification gate passed and is visible on the lane',
      run?.status === 'passed'
      && (run.summary?.suites ?? []).some((suite: AnyRec) => suite.name === 'build' && suite.status === 'passed'),
      JSON.stringify(run?.summary ?? run?.status));
    check('factory committed after the gate', commitsSince(repo).length === 1, commitsSince(repo).join(' | '));
    check('verified work tree clean and project finished',
      git(repo, ['status', '--porcelain']) === '' && projectOf(snap, project.id)?.state === 'finished');
  }

  // -- Stage 3: provider failure fails over ------------------------------
  {
    const repo = makeRepo('failover', { 'TODO.md': '# Plan\n- [ ] failover slice\n' });
    const project = await call('project.register', {
      repoPath: repo,
      config: {
        verificationPolicy: 'none', gitPolicy: 'opencode_managed', reviewPolicy: 'disabled',
        modelPreferences: ['pilotfail/fail503', 'pilot/toy'], maxContinuations: 3,
      },
    });
    const task = await call('task.create', { projectId: project.id, path: 'TODO.md' });
    await call('project.start', { id: project.id });
    const snap = await waitFor('failover task to complete', (s) => {
      const found = tasksOf(s, project.id).find((t: AnyRec) => t.id === task.id);
      return found?.status === 'completed' ? s : null;
    }, client);
    const executions = executionsOf(snap, task.id);
    const failedRun = executions.find((e: AnyRec) => e.status === 'failed' && /503/.test(e.error ?? ''));
    const completedRun = executions.find((e: AnyRec) => e.status === 'completed');
    check('provider outage failed over without losing progress',
      executions.length >= 2 && Boolean(failedRun) && Boolean(completedRun)
      && String(failedRun!.startedAt) < String(completedRun!.startedAt),
      executions.map((e: AnyRec) => `${e.status}:${e.error ?? ''}`).join(' | '));
    const failedModel = (snap.models as AnyRec[]).find((m) => m.identifier === 'pilotfail/fail503');
    check('failed model on timed cooldown', failedModel?.availability === 'cooldown', failedModel?.availability);
    check('failover produced exactly one commit',
      commitsSince(repo).length === 1 && git(repo, ['status', '--porcelain']) === '');
  }

  // -- Stage 4: dirty block -> Dismiss abandons, Resolve requeues --------
  {
    const repo = makeRepo('block', {
      'TODO-a.md': '# A\n- [ ] first slice\n',
      'TODO-b.md': '# B\n- [ ] second slice\n',
    });
    const project = await call('project.register', {
      repoPath: repo,
      config: {
        verificationPolicy: 'none', gitPolicy: 'opencode_managed', reviewPolicy: 'disabled',
        modelPreferences: ['pilot/toy'], maxContinuations: 3,
      },
    });
    const taskA = await call('task.create', { projectId: project.id, path: 'TODO-a.md' });

    writeFileSync(join(repo, 'operator.txt'), 'operator edit\n');
    await call('project.start', { id: project.id });
    let intervention = await waitFor('dirty tree to block', (s) => {
      const found = (s.interventions as AnyRec[]).find((i) => i.projectId === project.id);
      return projectOf(s, project.id)?.state === 'blocked' && found ? found : null;
    }, client);
    check('dirty tree blocks with an explanation naming the files',
      intervention.reason === 'dirty_worktree'
      && (intervention.details?.dirtyFiles ?? []).includes('operator.txt'),
      JSON.stringify(intervention.details ?? {}));

    await call('intervention.resolve', { id: intervention.id, status: 'dismissed' });
    const dismissedSnap = await waitFor('dismissed task to stay abandoned', (s) => {
      const task = tasksOf(s, project.id).find((t: AnyRec) => t.id === taskA.id);
      return task?.status === 'blocked' && projectOf(s, project.id)?.state !== 'blocked' ? s : null;
    }, client);
    check('Dismiss abandons the task and unblocks the lane', Boolean(dismissedSnap));

    rmSync(join(repo, 'operator.txt'));
    await call('task.retry', { id: taskA.id });
    await call('project.start', { id: project.id });
    await waitFor('retried task to complete', (s) => {
      const task = tasksOf(s, project.id).find((t: AnyRec) => t.id === taskA.id);
      return task?.status === 'completed' ? s : null;
    }, client);
    check('Retry from queue revives a dismissed task', commitsSince(repo).length === 1);

    const taskB = await call('task.create', { projectId: project.id, path: 'TODO-b.md' });
    writeFileSync(join(repo, 'operator.txt'), 'operator edit again\n');
    await call('system.resume');
    await call('project.start', { id: project.id });
    intervention = await waitFor('second dirty block', (s) => {
      const found = (s.interventions as AnyRec[]).find(
        (i) => i.projectId === project.id && i.reason === 'dirty_worktree');
      return found ? found : null;
    }, client);
    rmSync(join(repo, 'operator.txt'));
    await call('intervention.resolve', { id: intervention.id, status: 'resolved' });
    const requeuedSnap = await waitFor('resolved task to requeue as pending', (s) => {
      const task = tasksOf(s, project.id).find((t: AnyRec) => t.id === taskB.id);
      return task?.status === 'pending' ? s : null;
    }, client);
    check('Resolve requeues the blocked task', Boolean(requeuedSnap));
    await call('project.start', { id: project.id });
    await waitFor('requeued task to complete', (s) => {
      const task = tasksOf(s, project.id).find((t: AnyRec) => t.id === taskB.id);
      return task?.status === 'completed' ? s : null;
    }, client);
    check('requeued task completes, tree clean',
      commitsSince(repo).length === 2 && git(repo, ['status', '--porcelain']) === '');
  }

  // -- Stage 5: Lane Stop halts + pauses; Resume continues same task -----
  {
    const repo = makeRepo('slow', { 'TODO.md': '# Plan\n- [ ] slow slice\n' });
    const project = await call('project.register', {
      repoPath: repo,
      config: {
        verificationPolicy: 'none', gitPolicy: 'opencode_managed', reviewPolicy: 'disabled',
        modelPreferences: ['pilot/slow'], maxContinuations: 3,
      },
    });
    const task = await call('task.create', { projectId: project.id, path: 'TODO.md' });
    await call('project.start', { id: project.id });
    await waitFor('slow execution to be running', (s) =>
      executionsOf(s, task.id).some((e: AnyRec) => ['starting', 'running'].includes(e.status)) ? s : null, client);
    await call('project.stopExecution', { id: project.id });
    let snap = await client!.call('snapshot.get');
    const stoppedExecutions = executionsOf(snap, task.id);
    check('Stop halts the run and pauses the lane',
      projectOf(snap, project.id)?.state === 'paused'
      && stoppedExecutions.every((e: AnyRec) => !['starting', 'running'].includes(e.status)),
      stoppedExecutions.map((e: AnyRec) => e.status).join(','));
    const taskAfterStop = tasksOf(snap, project.id).find((t: AnyRec) => t.id === task.id);
    check('Stop leaves the task pending with no commit and a clean tree',
      taskAfterStop?.status === 'pending'
      && commitsSince(repo).length === 0 && git(repo, ['status', '--porcelain']) === '',
      `task=${taskAfterStop?.status}`);

    await call('system.resume');
    await call('project.start', { id: project.id });
    snap = await waitFor('same task to complete after resume', (s) => {
      const found = tasksOf(s, project.id).find((t: AnyRec) => t.id === task.id);
      return found?.status === 'completed' ? s : null;
    }, client);
    check('Resume continues the same task to completion',
      commitsSince(repo).length === 1
      && executionsOf(snap, task.id).filter((e: AnyRec) => e.status === 'completed').length === 1,
      commitsSince(repo).join(' | '));
  }

  // -- Stage 6: SIGKILL restart mid-run ----------------------------------
  {
    const repo = makeRepo('restart', { 'TODO.md': '# Plan\n- [ ] restart slice\n' });
    const project = await call('project.register', {
      repoPath: repo,
      config: {
        verificationPolicy: 'none', gitPolicy: 'opencode_managed', reviewPolicy: 'disabled',
        modelPreferences: ['pilot/slow'], maxContinuations: 3,
      },
    });
    const task = await call('task.create', { projectId: project.id, path: 'TODO.md' });
    await call('project.start', { id: project.id });
    const runningSnap = await waitFor('restart-stage execution to be running', (s) =>
      executionsOf(s, task.id).some((e: AnyRec) => ['starting', 'running'].includes(e.status)) ? s : null, client);
    const running = executionsOf(runningSnap, task.id).find(
      (e: AnyRec) => ['starting', 'running'].includes(e.status))!;
    const agentPid = running.pid;
    console.log(`restart stage: killing server mid-run (execution ${running.id}, agent pid ${agentPid})`);
    client!.close();
    client = null;
    await killServer('SIGKILL');
    await sleep(500);

    await startServer();
    client = await connect();
    const snapAfter = await waitFor('lane to recover after restart', (s) => {
      const state = projectOf(s, project.id)?.state;
      return state && !['executing', 'preparing', 'selecting'].includes(state) ? s : null;
    }, client);
    check('restarted server starts paused again', snapAfter.system.paused === true);
    const recovered = executionsOf(snapAfter, task.id);
    check('no duplicate execution after crash restart',
      recovered.filter((e: AnyRec) => ['starting', 'running'].includes(e.status)).length === 0
      && recovered.some((e: AnyRec) => e.status === 'crashed'),
      recovered.map((e: AnyRec) => e.status).join(','));
    const orphans = (snapAfter.interventions as AnyRec[]).filter(
      (i) => i.projectId === project.id && String(i.reason).startsWith('orphan'));
    check('orphan agent dealt with (lane not blocked by a phantom)',
      orphans.length === 0 && projectOf(snapAfter, project.id)?.state !== 'blocked',
      `orphans=${orphans.map((i: AnyRec) => i.reason).join(',')} state=${projectOf(snapAfter, project.id)?.state}`);
    if (typeof agentPid === 'number') {
      const deadline = Date.now() + 10_000;
      while (alive(agentPid) && Date.now() < deadline) await sleep(300);
      check('orphan agent process is gone', !alive(agentPid), `pid ${agentPid}`);
    }

    await client.call('system.resume');
    await client.call('project.start', { id: project.id });
    const snap = await waitFor('restarted task to complete', (s) => {
      const found = tasksOf(s, project.id).find((t: AnyRec) => t.id === task.id);
      return found?.status === 'completed' ? s : null;
    }, client);
    check('restart mid-run: no double commit, lane finishes',
      commitsSince(repo).length === 1
      && executionsOf(snap, task.id).filter((e: AnyRec) => e.status === 'completed').length === 1
      && git(repo, ['status', '--porcelain']) === ''
      && projectOf(snap, project.id)?.state === 'finished',
      commitsSince(repo).join(' | '));
  }
} catch (error) {
  check('pilot rehearsal completed without errors', false,
    error instanceof Error ? error.message : String(error));
} finally {
  client?.close();
  await killServer('SIGTERM');
  if (!keep) rmSync(scratch, { recursive: true, force: true });
}

const ok = checks.every((entry) => entry.ok);
console.log(JSON.stringify({ ok, scratch: keep ? scratch : '(removed)', checks }, null, 2));
if (!ok) console.log(`server log tail:\n${serverLog.slice(-2500)}`);
process.exit(ok ? 0 : 1);
