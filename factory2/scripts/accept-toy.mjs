// Toy acceptance: real OpenCode CLI, fresh toy repo, live factory2 server.
// Usage: node --import tsx scripts/accept-toy.mjs [model]
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { PROMPT_PRESETS } from '../packages/core/src/presets.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const model = process.argv[2] ?? process.env.ACCEPT_MODEL ?? 'openscale/deepseek/deepseek-v4.1-flash';
const timeoutMs = Number(process.env.ACCEPT_TIMEOUT_MS ?? 600_000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(message, extra = '') {
  console.error(`✗ ${message}${extra ? `\n${extra}` : ''}`);
  process.exitCode = 1;
}

function call(client, method, params = {}) {
  const promise = new Promise((resolve, reject) => {
    client.pending.set(client.nextId, { resolve, reject });
    client.ws.send(JSON.stringify({ id: client.nextId++, method, params }));
  });
  return promise;
}

function waitFor(client, check, ms = timeoutMs) {
  if (check(client.snapshot)) return Promise.resolve(client.snapshot);
  return new Promise((resolve, reject) => {
    const waiter = { check, resolve };
    client.waiters.push(waiter);
    setTimeout(() => {
      client.waiters = client.waiters.filter((w) => w !== waiter);
      reject(new Error('timed out waiting for task'));
    }, ms).unref();
  });
}

async function connect(port) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      });
      const client = { ws, nextId: 1, pending: new Map(), waiters: [], snapshot: { tasks: [], runs: [], projects: [] } };
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'snapshot') {
          client.snapshot = msg.snapshot;
          for (const waiter of [...client.waiters]) {
            if (waiter.check(client.snapshot)) {
              client.waiters = client.waiters.filter((w) => w !== waiter);
              waiter.resolve(client.snapshot);
            }
          }
        } else if ('id' in msg) {
          const entry = client.pending.get(msg.id);
          if (!entry) return;
          client.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(String(msg.error)));
          else entry.resolve(msg.result);
        }
      });
      return client;
    } catch {
      await sleep(100);
    }
  }
  throw new Error('server did not start');
}

async function main() {
  const toy = execFileSync(process.execPath, ['scripts/new-toy-repo.mjs'], { cwd: root, encoding: 'utf8' })
    .trim().split('\n').at(-1);
  console.log(`toy repo: ${toy}`);
  const templateTodo1 = readFileSync(join(root, 'lab/toy-project/TODO1.md'), 'utf8');
  const git = (...args) => execFileSync('git', args, { cwd: toy, encoding: 'utf8' }).trim();

  const port = 18500 + Math.floor(Math.random() * 500);
  const dir = mkdtempSync(join(tmpdir(), 'factory-accept-'));
  const server = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: join(dir, 'accept.db'),
      FACTORY_MODEL: model,
      OPENCODE_BIN: process.env.OPENCODE_BIN ?? 'opencode',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  let client;
  try {
    client = await connect(port);
    const project = await call(client, 'project.add', { repoPath: toy });
    await call(client, 'project.setModel', { id: project.id, model });
    const preset = PROMPT_PRESETS.find((p) => p.id === 'continue-plan');
    const promptFor = (plan) => preset.template.replaceAll('{{plan}}', plan);

    const runPlan = async (plan) => {
      const task = await call(client, 'task.addPrompt', { projectId: project.id, prompt: promptFor(plan) });
      const snapshot = await waitFor(client, (s) => {
        const row = s.tasks.find((t) => t.id === task.id);
        return row?.status === 'done' || row?.status === 'failed';
      });
      const row = snapshot.tasks.find((t) => t.id === task.id);
      const runs = await call(client, 'run.list', { taskId: task.id });
      const run = await call(client, 'run.get', { id: runs[0].id });
      if (row.status !== 'done') {
        throw new Error(`${plan} run ${row.status}: ${row.error}\noutput tail:\n${run.output.slice(-2000)}`);
      }
      console.log(`✓ ${plan} done in ${Math.round((run.ended_at - run.started_at) / 1000)}s (model ${model})`);
      return run;
    };

    const first = await runPlan('TODO1.md');
    const todo1 = readFileSync(join(toy, 'TODO1.md'), 'utf8');
    const commits = git('log', '--oneline').split('\n');
    const status = git('status', '--porcelain');
    const projectAfter = client.snapshot.projects.find((p) => p.id === project.id);
    console.log(`commits: ${commits.length}, session: ${projectAfter?.session_id ?? 'none'}`);
    if (todo1 === templateTodo1 && !/\[x\]/i.test(todo1)) fail('TODO1.md was not updated');
    if (commits.length < 2) fail('no commit was created by the model');
    if (!projectAfter?.session_id) fail('project session was not stored');
    if (status) fail('toy repo has uncommitted changes', status);

    const second = await runPlan('TODO2.md');
    const projectEnd = client.snapshot.projects.find((p) => p.id === project.id);
    if (projectEnd?.session_id !== first.session_id) fail('project session changed between runs');
    if (second.session_id !== first.session_id) {
      console.log(`note: run sessions differ (${first.session_id} vs ${second.session_id})`);
    } else {
      console.log(`✓ TODO2.md reused session ${second.session_id}`);
    }
    console.log(`toy repo kept for review: ${toy}`);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  } finally {
    client?.ws.close();
    server.kill('SIGTERM');
    await sleep(300);
    server.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  }
  process.exit(process.exitCode ?? 0);
}

main();
