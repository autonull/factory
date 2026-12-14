import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request as httpRequest } from 'node:http';
import WebSocket from 'ws';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keep = process.env.TOY_KEEP === '1';
const scratch = mkdtempSync(join(tmpdir(), 'factory-toy-'));
const repo = join(scratch, 'repo');
const toyBin = join(root, 'scripts', 'toy-opencode.mjs');
chmodSync(toyBin, 0o755);

function git(args: string[]) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

import { mkdirSync } from 'node:fs';
mkdirSync(repo, { recursive: true });
git(['init', '--quiet', '-b', 'factory']);
git(['config', 'user.email', 'toy@factory.test']);
git(['config', 'user.name', 'Factory Toy']);
writeFileSync(join(repo, 'TODO.md'), '# Toy plan\n- [ ] implement the toy slice\n');
writeFileSync(join(repo, 'package.json'), '{"name":"toy","private":true}\n');
git(['add', '-A']);
git(['commit', '--quiet', '-m', 'toy: initial']);

async function freePort() {
  return new Promise<number>((ready, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => ready(typeof address === 'object' && address ? address.port : 0));
    });
    server.on('error', reject);
  });
}

const port = await freePort();
const realModel = process.env.TOY_MODEL;
const env = {
  ...process.env,
  DB_PATH: join(scratch, 'factory.db'),
  BACKUP_DIR: join(scratch, 'backups'),
  PORT: String(port),
  HOST: '127.0.0.1',
  START_PAUSED: 'true',
  DISABLE_PORTFOLIO_SYNC: 'true',
  OPENCODE_BIN: realModel ? (process.env.TOY_OPENCODE_BIN ?? 'opencode') : toyBin,
  FACTORY_MODELS: realModel ?? 'toy/toy-model',
};
const server: ChildProcess = spawn(
  'pnpm',
  ['exec', 'tsx', join(root, 'apps/backend/src/main.ts')],
  { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] },
);
let serverLog = '';
server.stdout?.on('data', (chunk) => { serverLog += chunk; });
server.stderr?.on('data', (chunk) => { serverLog += chunk; });

const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];
const check = (name: string, ok: boolean, detail?: string) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

try {
  const deadline = Date.now() + 30_000;
  let html = '';
  while (Date.now() < deadline) {
    try {
      html = await new Promise<string>((resolvePromise, reject) => {
        httpRequest({ host: '127.0.0.1', port, path: '/' }, (response) => {
          let body = '';
          response.on('data', (chunk) => { body += chunk; });
          response.on('end', () => resolvePromise(body));
        }).on('error', reject).end();
      });
      break;
    } catch {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
  }
  check('dashboard serves on HTTP', html.includes('id="root"') || html.length > 0, `port ${port}`);

  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise<void>((ready, reject) => {
    socket.once('open', ready);
    socket.once('error', reject);
  });
  const responses = new Map<string, { ok: boolean; result?: unknown; error?: { message: string } }>();
  const waiters = new Map<string, (value: never) => void>();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString()) as { kind: string; id?: string; ts?: number };
    if (message.kind === 'ping') {
      socket.send(JSON.stringify({ kind: 'pong', ts: message.ts }));
      return;
    }
    if (message.kind === 'response' && message.id) {
      const waiter = waiters.get(message.id);
      if (waiter) waiter(message as never);
      else responses.set(message.id, message as never);
    }
  });
  let sequence = 0;
  const call = async (method: string, params: Record<string, unknown> = {}) => {
    const id = `r${sequence += 1}`;
    const existing = responses.get(id);
    const pending = existing
      ? Promise.resolve(existing)
      : new Promise<never>((ready) => waiters.set(id, ready));
    socket.send(JSON.stringify({ kind: 'request', id, method, params }));
    const response = await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error(`${method}: no response within 15s`)), 15_000).unref();
      }),
    ]) as { ok: boolean; result?: unknown; error?: { message: string } };
    if (!response.ok) throw new Error(`${method}: ${response.error?.message ?? 'failed'}`);
    return response.result;
  };

  socket.send(JSON.stringify({ kind: 'hello', lastSeq: 0 }));
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 300));

  const project = await call('project.register', {
    repoPath: repo,
    config: {
      verificationPolicy: 'none',
      reviewPolicy: 'disabled',
      gitPolicy: 'opencode_managed',
      maxContinuations: 3,
    },
  }) as { id: string; name: string };
  check('toy project registered', Boolean(project.id), repo);

  await call('task.create', { projectId: project.id, path: 'TODO.md' });
  await call('promptJob.seed', { id: project.id });
  const jobs = await call('promptJob.list', { projectId: project.id }) as Array<{ id: string; name: string }>;
  const refactor = jobs.find((job) => job.name === 'Refactor and clean up');
  check('built-in prompt jobs seeded', jobs.length >= 5, `${jobs.length} jobs`);
  if (!refactor) throw new Error('seeded Refactor job missing');

  await call('promptJob.run', { id: refactor.id, planPath: 'TODO.md', repeat: 1 });
  const gitStatus = await call('project.git', { id: project.id }) as { branch: string; dirty: boolean };
  check('project.git shows branch and clean tree', gitStatus.branch === 'factory' && !gitStatus.dirty, gitStatus.branch);

  await call('system.resume');
  await call('project.start', { id: project.id });

  const end = Date.now() + Number(process.env.TOY_TIMEOUT_MS ?? '90000');
  interface SnapshotLike {
    projects: Array<{ id: string; state: string }>;
    tasksByProject: Record<string, Array<{ status: string; kind: string }>>;
    executions: Array<{ status: string; error?: string | null }>;
  }
  let snapshot: SnapshotLike | null = null;
  while (Date.now() < end) {
    snapshot = await call('snapshot.get') as SnapshotLike;
    const tasks = snapshot?.tasksByProject[project.id] ?? [];
    if (sequence % 10 === 0) {
      console.log('poll:', JSON.stringify({
        state: snapshot?.projects.find((p) => p.id === project.id)?.state,
        tasks: tasks.map((t) => `${t.kind}:${t.status}`),
        executions: (snapshot?.executions ?? []).map((e) => `${e.status}:${e.error ?? ''}`),
        interventions: (snapshot as { interventions?: Array<{ reason: string }> }).interventions
          ?.map((item) => item.reason),
      }));
    }
    const done = tasks.length >= 2 && tasks.every((task) => task.status === 'completed');
    const finished = snapshot?.projects.find((p) => p.id === project.id)?.state === 'finished';
    if (done && finished) break;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  const tasks = snapshot?.tasksByProject[project.id] ?? [];
  check('TODO task completed', tasks.some((t) => t.kind === 'todo' && t.status === 'completed'));
  check('prompt job task completed', tasks.some((t) => t.kind === 'maintenance' && t.status === 'completed'));
  check('project finished', snapshot?.projects.find((p) => p.id === project.id)?.state === 'finished');
  check('executions completed', (snapshot?.executions.length ?? 0) >= 2
    && snapshot!.executions.every((e) => ['completed'].includes(e.status)),
  `${snapshot?.executions.length ?? 0} executions`);

  const log = git(['log', '--format=%s']);
  const newCommits = log.split('\n').filter((line) => line && line !== 'toy: initial').length;
  check('agent committed at least one slice', newCommits >= 1, log.split('\n').join(' | '));
  check('toy work tree clean', git(['status', '--porcelain']) === '');

  socket.close();
} catch (error) {
  check('toy smoke completed without errors', false, error instanceof Error ? error.message : String(error));
} finally {
  server.kill('SIGTERM');
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 800));
  if (server.exitCode === null) server.kill('SIGKILL');
  if (!keep) rmSync(scratch, { recursive: true, force: true });
}

const ok = checks.every((entry) => entry.ok);
console.log(JSON.stringify({ ok, scratch: keep ? scratch : '(removed)', checks }, null, 2));
if (!ok) console.log(`server log tail:\n${serverLog.slice(-2000)}`);
process.exit(ok ? 0 : 1);
