import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import WebSocket from 'ws';
import { createDb } from '../packages/core/src/store.js';

const root = resolve(import.meta.dirname, '..');
const port = 18000 + Math.floor(Math.random() * 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Project {
  id: string;
  name: string;
  repo_path: string;
  session_id: string | null;
}
interface Task {
  id: string;
  project_id: string;
  kind: 'plan' | 'prompt';
  path: string | null;
  prompt: string | null;
  plan_path?: string | null;
  source_prompt?: string | null;
  iteration?: number;
  dispatch: 'continue' | 'fresh' | 'fork';
  status: 'pending' | 'queued' | 'running' | 'done' | 'failed' | 'stopped';
  error: string | null;
}
interface Run {
  id: string;
  task_id: string;
  project_id: string;
  status: 'running' | 'done' | 'failed' | 'stopped' | 'yielded';
  session_id: string | null;
  pid: number | null;
  error: string | null;
  model: string | null;
  context_tokens?: number | null;
  context_window?: number | null;
  started_at: number;
  ended_at: number | null;
}
interface Model {
  id: string;
  identifier: string;
  enabled: boolean;
  priority: number;
  cooldown_until: number | null;
  created_at: number;
}
interface Snapshot {
  projects: Project[];
  tasks: Task[];
  runs: Run[];
  model: string;
  models: Model[];
}
interface EventRow {
  id: number;
  project_id: string | null;
  task_id: string | null;
  run_id: string | null;
  type: string;
  level: string;
  payload: unknown;
}

const FAKE = `#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);

// Handle 'opencode api GET /api/model?providerID=...' for context window lookup - DON'T LOG THIS
if (args[0] === 'api' && args[1] === 'GET' && args[2]?.startsWith('/api/model')) {
  const provider = args[2].split('=')[1]?.split('&')[0];
  if (provider === 'cacheprov') process.exit(1);
  const ids = ['model', 'spare', 'third', 'primary', 'secondary'];
  console.log(JSON.stringify({ data: ids.map((id) => ({ providerID: provider, modelID: id, id, limit: { context: 10000 } })) }));
  process.exit(0);
}
if (args[0] === '--version') {
  console.log('1.0.0');
  process.exit(0);
}

if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\\n');

const prompt = args.at(-1) ?? '';
const sessionIndex = args.indexOf('-s');
const session = sessionIndex >= 0 ? args[sessionIndex + 1] : undefined;
const fork = args.includes('--fork');
const sessionID = session ? (fork ? session + '-fork' : session) : 'ses_new_1';
const modelArg = args[args.indexOf('--model') + 1] ?? '';

if (prompt.includes('failprimary') && modelArg.includes('primary')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'primary model unavailable' } }));
  process.exit(1);
}

if (prompt.includes('failalways')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'simulated failure' } }));
  process.exit(1);
}

if (prompt.includes('Wrap it up')) {
  writeFileSync('wrapped.txt', 'done\\n');
  try {
    execFileSync('git', ['add', '-A'], { stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '-m', 'wrap up'], { stdio: 'ignore' });
  } catch { /* nothing to commit */ }
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'wrapped; Plan progress: 100%' } }));
  console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop' } }));
  process.exit(0);
}
if (prompt.includes('failonce')) {
  const marker = process.env.FAKE_DIR + '/failed-once-' + modelArg.replace(/[^a-z0-9]/gi, '_');
  if (!existsSync(marker)) {
    writeFileSync(marker, '1');
    console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'simulated failure' } }));
    process.exit(1);
  }
}
const TRANSIENT_PROVIDER_ERROR = "Function '8c5526a6-7ce6-4d65-b5d6-62c72144cf15': Not found for account 'FipA8j5jawFUlKSqYuL6I14HGN8B04oU4ZMCHTE5XvQ'";
if (prompt.includes('flakyalways')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: TRANSIENT_PROVIDER_ERROR } }));
  process.exit(1);
}
if (prompt.includes('flakyprovider')) {
  const marker = process.env.FAKE_DIR + '/flaky-provider-' + modelArg.replace(/[^a-z0-9]/gi, '_');
  if (!existsSync(marker)) {
    writeFileSync(marker, '1');
    console.log(JSON.stringify({ type: 'error', sessionID, error: { message: TRANSIENT_PROVIDER_ERROR } }));
    process.exit(1);
  }
}
if (prompt.includes('contextoverflow') && args.includes('-s')) {
  console.log(JSON.stringify({ type: 'error', sessionID, error: { message: 'context length exceeded: input is too long' } }));
  process.exit(1);
}
if (prompt.includes('with-tool')) {
  console.log(JSON.stringify({ type: 'reasoning', sessionID, part: { type: 'reasoning', text: 'checking the file' } }));
  console.log(JSON.stringify({ type: 'tool_use', sessionID, part: { type: 'tool', tool: 'read', state: { status: 'completed', input: { path: '/tmp/example.md' }, output: 'Read file\\n1: hello' } } }));
}
const bump = (name) => {
  const file = process.env.FAKE_DIR + '/loop-' + name;
  let n = 0;
  try { n = Number(readFileSync(file, 'utf8')) || 0; } catch {
    // Counter file does not exist yet; start at 0.
  }
  n += 1;
  writeFileSync(file, String(n));
  return n;
};
if (prompt.includes('loop-progress') || prompt === 'continue' || prompt.startsWith('Continue the plan')) {
  const n = bump('progress');
  const finish = (tokens) => console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'worked ' + n + '; Plan progress: ' + (n >= 2 ? 100 : 50) + '%' } }));
  finish({ input: 2000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } });
} else if (prompt.includes('loop-fresh')) {
  const n = bump('fresh');
  const finish = (tokens) => console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'worked ' + n + '; Plan progress: ' + (n >= 2 ? 100 : 50) + '%' } }));
  finish({ input: 6000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } });
} else if (prompt.includes('yieldable')) {
  const n = bump('yield');
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'yield attempt ' + n } }));
  console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens: { input: 1000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } } } }));
  if (n === 1) {
    process.on('SIGTERM', () => process.exit(0));
    setInterval(() => {}, 1000);
  }
} else if (prompt.includes('holdthen')) {
  if (args.includes('-s')) {
    console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'continued after stop' } }));
    console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop' } }));
  } else {
    console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'holding' } }));
    process.on('SIGTERM', () => {});
    setInterval(() => console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: ' holding' } })), 300);
  }
} else if (prompt.includes('splitline')) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const events = [
    { type: 'step_start', sessionID: 'ses_split', part: { type: 'step-start' } },
    { type: 'text', sessionID: 'ses_split', part: { type: 'text', text: 'héllo ✓ world' } },
    { type: 'step_finish', sessionID: 'ses_split', part: { type: 'step-finish', reason: 'stop' } },
  ];
  for (const event of events) {
    const line = Buffer.from(JSON.stringify(event) + '\\n');
    const cut = event.part.type === 'text'
      ? line.indexOf(Buffer.from('✓')) + 1
      : Math.floor(line.length / 2);
    process.stdout.write(line.subarray(0, cut));
    await wait(40);
    process.stdout.write(line.subarray(cut));
  }
} else if (prompt.includes('sleep')) {
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'sleeping' } }));
  console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', tokens: { input: 3000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } } } }));
  process.on('SIGTERM', () => {});
  setInterval(() => console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: ' still here' } })), 300);
} else if (prompt.includes('silent')) {
  setInterval(() => {}, 1000);
} else if (prompt.includes('stall')) {
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'starting' } }));
  setInterval(() => {}, 1000);
} else {
  console.log(JSON.stringify({ type: 'step_start', sessionID, part: { type: 'step-start' } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: (session ? 'continued' : 'hello') + ' ' } }));
  console.log(JSON.stringify({ type: 'text', sessionID, part: { type: 'text', text: 'world' } }));
  console.log(JSON.stringify({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop' } }));
}
`;

class Client {
  private nextId = 1;
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private waiters: Array<{
    check: (snapshot: Snapshot) => boolean;
    resolve: (snapshot: Snapshot) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  snapshot: Snapshot = { projects: [], tasks: [], runs: [], model: '', models: [] };
  contexts: Array<{ runId: string; contextTokens: number; contextWindow: number; source?: string }> = [];

  constructor(private ws: WebSocket) {
    ws.on('message', (data) => {
      const message = JSON.parse(String(data)) as Record<string, unknown>;
      if (message.type === 'snapshot') {
        this.snapshot = message.snapshot as Snapshot;
        for (const waiter of [...this.waiters]) {
          if (waiter.check(this.snapshot)) {
            this.waiters.splice(this.waiters.indexOf(waiter), 1);
            clearTimeout(waiter.timer);
            waiter.resolve(this.snapshot);
          }
        }
      } else if (message.type === 'context') {
        this.contexts.push({
          runId: String(message.runId),
          contextTokens: Number(message.contextTokens),
          contextWindow: Number(message.contextWindow),
          ...(message.source ? { source: String(message.source) } : {}),
        });
      } else if (typeof message.id === 'number') {
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        if (message.error) entry.reject(new Error(String(message.error)));
        else entry.resolve(message.result);
      }
    });
  }

  call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  waitFor(check: (snapshot: Snapshot) => boolean, timeoutMs = 15_000): Promise<Snapshot> {
    if (check(this.snapshot)) return Promise.resolve(this.snapshot);
    return new Promise((resolve, reject) => {
      const waiter = {
        check,
        resolve: (snapshot: Snapshot) => { clearTimeout(waiter.timer); resolve(snapshot); },
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== waiter);
          reject(new Error(`timed out waiting for snapshot: ${JSON.stringify(this.snapshot.tasks)}`));
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  close() {
    this.ws.close();
  }
}

async function connect(targetPort = port): Promise<Client> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${targetPort}/ws`);
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });
      return new Client(ws);
    } catch {
      await sleep(100);
    }
  }
  throw new Error('server did not start');
}

const argsLog = (file: string): string[][] => readFileSync(file, 'utf8').trim().split('\n')
  .filter(Boolean).map((line) => JSON.parse(line) as string[]);

describe('factory2', () => {
  let server: ChildProcess;
  let client: Client;
  let dir: string;
  let repo: string;
  let logFile: string;
  let projectId: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'factory2-'));
    const fake = join(dir, 'fake-opencode.mjs');
    writeFileSync(fake, FAKE);
    chmodSync(fake, 0o755);
    repo = join(dir, 'repo');
    mkdirSync(repo);
    writeFileSync(join(repo, 'TODO.md'), '# TODO\n');
    writeFileSync(join(repo, 'TODO2.md'), '# TODO2\n');
    writeFileSync(join(repo, 'TODO10.md'), '# TODO10\n');
    writeFileSync(join(repo, 'TODO-failonce.md'), '# TODO failonce\n');
    writeFileSync(join(repo, 'TODO-sleep.md'), '# TODO sleep\n');
    writeFileSync(join(repo, 'TODO-done.md'), '# Done\n- [x] first\n- [x] second\n');
    writeFileSync(join(repo, 'notes.md'), 'notes\n');
    execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--allow-empty', '-m', 'init'], {
      cwd: repo, stdio: 'ignore',
    });
    logFile = join(dir, 'fake.log');
    const modelsCache = join(dir, 'models.json');
    writeFileSync(modelsCache, JSON.stringify({
      cacheprov: { models: { model: { limit: { context: 20000 } } } },
    }));
    server = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(port),
        DB_PATH: join(dir, 'factory2.db'),
        OPENCODE_BIN: fake,
        FAKE_DIR: dir,
        FAKE_LOG: logFile,
        FACTORY_EVENT_LOG: join(dir, 'events.jsonl'),
        FACTORY_MODEL: 'fake/model',
        FACTORY_FALLBACK_MODELS: 'fake/spare',
        FACTORY_COOLDOWN_MS: '10',
        FACTORY_CONTINUE_GAP_MS: '20',
        FACTORY_CONTEXT_WINDOW_TOKENS: '10000',
        FACTORY_MODELS_DEV_CACHE: modelsCache,
        FACTORY_CONTEXT_THRESHOLD: '30',
        FACTORY_FIRST_OUTPUT_TIMEOUT_MS: '1500',
        FACTORY_STALL_TIMEOUT_MS: '1500',
      },
      stdio: 'ignore',
    });
    client = await connect();
    const project = await client.call<Project>('project.add', { repoPath: repo });
    projectId = project.id;
  }, 30_000);

  afterAll(() => {
    client?.close();
    server?.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  });

  it('runs a queued plan: streams text output, saves the session, marks done', async () => {
    const task = await client.call<Task>('task.add', { projectId, path: 'TODO.md' });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done');
    const row = snapshot.tasks.find((t) => t.id === task.id)!;
    expect(row.error).toBeNull();
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.status).toBe('done');
    expect(runs[0]!.session_id).toBe('ses_new_1');
    const run = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(run.output).toContain('[run.started]');
    expect(run.output).toContain('[step] started');
    expect(run.output).toContain('hello world');
    expect(run.output).toContain('[run.done]');
    expect(snapshot.projects.find((p) => p.id === projectId)!.session_id).toBe('ses_new_1');
  });

  it('marks a failed run with the error text', async () => {
    const task = await client.call<Task>('task.add', { projectId, path: 'TODO-failalways.md' });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'failed');
    const row = snapshot.tasks.find((t) => t.id === task.id)!;
    expect(row.error).toBe('simulated failure');
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs[0]!.error).toBe('simulated failure');
    const run = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(run.output).toContain('[run.failed] simulated failure');
  });

  it('retries a failed task in the same OpenCode session', async () => {
    const task = await client.call<Task>('task.add', { projectId, path: 'TODO-failonce.md' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'failed');
    await sleep(20);
    await client.call('task.retry', { id: task.id });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done');
    expect(snapshot.tasks.find((t) => t.id === task.id)!.error).toBeNull();
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs).toHaveLength(2);
    expect(runs[0]!.status).toBe('done');
    expect(runs[0]!.session_id).toBe('ses_new_1');
    const run = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(run.output).toContain('continued');
    const last = argsLog(logFile).at(-1)!;
    expect(last[last.indexOf('--model') + 1]).toBe('fake/model');
    expect(last[last.indexOf('-s') + 1]).toBe('ses_new_1');
    expect(last).not.toContain('--fork');
  });

  it('auto-retries a transient provider failure instead of failing the task', async () => {
    const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'flakyprovider please' });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done');
    expect(snapshot.tasks.find((t) => t.id === task.id)!.error).toBeNull();
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs).toHaveLength(2);
    expect(runs[1]!.status).toBe('failed');
    expect(runs[1]!.error).toContain('Not found for account');
    expect(runs[0]!.status).toBe('done');
  }, 20_000);

  it('gives up after bounded transient retries and keeps the prior session', async () => {
    const before = (await client.call<Snapshot>('snapshot.get')).projects.find((p) => p.id === projectId)!.session_id;
    const task = await client.call<Task>('task.addPrompt', {
      projectId, prompt: 'flakyalways please', dispatch: 'fresh',
    });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'failed');
    expect(snapshot.tasks.find((t) => t.id === task.id)!.error).toContain('Not found for account');
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs).toHaveLength(3);
    expect(runs.every((r) => r.status === 'failed')).toBe(true);
    const after = snapshot.projects.find((p) => p.id === projectId)!.session_id;
    expect(after).toBe(before);
  }, 20_000);

  it('fresh dispatch starts a new session (no -s) and continue reuses it', async () => {
    const fresh = await client.call<Task>('task.add', { projectId, path: 'TODO.md', dispatch: 'fresh' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === fresh.id)?.status === 'done');
    const freshArgs = argsLog(logFile).at(-1)!;
    expect(freshArgs).not.toContain('-s');

    const next = await client.call<Task>('task.add', { projectId, path: 'TODO2.md' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === next.id)?.status === 'done');
    const nextArgs = argsLog(logFile).at(-1)!;
    expect(nextArgs[nextArgs.indexOf('-s') + 1]).toBe('ses_new_1');
  });

  it('fork dispatch branches the session (--fork) and adopts the forked id', async () => {
    const task = await client.call<Task>('task.add', { projectId, path: 'TODO2.md', dispatch: 'fork' });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done');
    const forkArgs = argsLog(logFile).at(-1)!;
    expect(forkArgs[forkArgs.indexOf('-s') + 1]).toBe('ses_new_1');
    expect(forkArgs).toContain('--fork');
    expect(snapshot.projects.find((p) => p.id === projectId)!.session_id).toBe('ses_new_1-fork');
  });

  it('queues a prompt task: the prompt text is what opencode receives', async () => {
    const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'Try something specific' });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done');
    expect(snapshot.tasks.find((t) => t.id === task.id)!.kind).toBe('prompt');
    expect(argsLog(logFile).at(-1)!.at(-1)).toBe('Try something specific');
    expect(await client.call<string>('task.prompt', { id: task.id })).toBe('Try something specific');
  });

  it('streams tool activity as output lines', async () => {
    const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'with-tool summary' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done');
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    const run = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(run.output).toContain('[thinking] checking the file');
    expect(run.output).toContain('[read] /tmp/example.md');
    expect(run.output).toContain('  1: hello');
    expect(run.output).toContain('world');
  });

  it('continues a plan in the same session with "continue" until it reports 100%', async () => {
    const task = await client.call<Task>('task.addPrompt', {
      projectId, prompt: 'loop-progress demo', planPath: 'TODO1.md',
    });
    const snapshot = await client.waitFor((s) => {
      const rows = s.tasks.filter((t) => t.plan_path === 'TODO1.md');
      return rows.length === 2 && rows.every((t) => t.status === 'done')
        && s.tasks.find((t) => t.id === task.id)?.status === 'done';
    }, 20_000);
    const rows = snapshot.tasks.filter((t) => t.plan_path === 'TODO1.md');
    const cont = rows.find((t) => t.iteration === 2)!;
    expect(cont.prompt).toBe('continue');
    expect(cont.dispatch).toBe('continue');
    const firstRuns = await client.call<Run[]>('run.list', { taskId: task.id });
    const contRuns = await client.call<Run[]>('run.list', { taskId: cont.id });
    expect(contRuns[0]!.session_id).toBe(firstRuns[0]!.session_id);
    const contArgs = argsLog(logFile).filter((a) => a.at(-1) === 'continue').at(-1)!;
    expect(contArgs[contArgs.indexOf('-s') + 1]).toBe(firstRuns[0]!.session_id);
    const events = await client.call<EventRow[]>('event.list', { limit: 500 });
    const contEvent = events.find((e) => e.type === 'plan.continue')!;
    expect(JSON.stringify(contEvent.payload)).toContain('TODO1.md');
    expect(JSON.stringify(contEvent.payload)).toContain('"fresh":false');
    expect(events.some((e) => e.type === 'plan.complete')).toBe(true);
  }, 20_000);

  it('starts a fresh session with the full prompt when context exceeds the threshold', async () => {
    const task = await client.call<Task>('task.addPrompt', {
      projectId, prompt: 'loop-fresh demo', planPath: 'TODO2.md',
    });
    const snapshot = await client.waitFor((s) => {
      const cont = s.tasks.find((t) => t.plan_path === 'TODO2.md' && t.iteration === 2);
      return cont?.status === 'done' && s.tasks.find((t) => t.id === task.id)?.status === 'done';
    }, 20_000);
    const cont = snapshot.tasks.find((t) => t.plan_path === 'TODO2.md' && t.iteration === 2)!;
    expect(cont.prompt).toBe('loop-fresh demo');
    expect(cont.dispatch).toBe('fresh');
    const contArgs = argsLog(logFile).filter((a) => a.at(-1) === 'loop-fresh demo').at(-1)!;
    expect(contArgs).not.toContain('-s');
    const events = await client.call<EventRow[]>('event.list', { limit: 500 });
    const contEvent = events.find((e) => e.type === 'plan.continue' && JSON.stringify(e.payload).includes('TODO2.md'))!;
    expect(JSON.stringify(contEvent.payload)).toContain('"fresh":true');
  }, 20_000);

  it('records output message and byte counts on run.done and run.failed', async () => {
    const doneTask = await client.call<Task>('task.addPrompt', { projectId, prompt: 'measure output done' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === doneTask.id)?.status === 'done');
    const run = (await client.call<Run[]>('run.list', { taskId: doneTask.id }))[0]!;
    const full = await client.call<Run & { output: string }>('run.get', { id: run.id });
    let events = await client.call<EventRow[]>('event.list', { limit: 500 });
    const doneEvent = events.find((e) => e.type === 'run.done' && e.task_id === doneTask.id)!;
    const donePayload = doneEvent.payload as Record<string, unknown>;
    expect(donePayload.outputMessages).toBeGreaterThan(0);
    expect(donePayload.outputBytes).toBe(Buffer.byteLength(full.output, 'utf8'));

    const failTask = await client.call<Task>('task.addPrompt', { projectId, prompt: 'failalways measure' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === failTask.id)?.status === 'failed');
    events = await client.call<EventRow[]>('event.list', { limit: 500 });
    const failEvent = events.find((e) => e.type === 'run.failed' && e.task_id === failTask.id)!;
    const failPayload = failEvent.payload as Record<string, unknown>;
    expect(failPayload.outputMessages).toBeGreaterThan(0);
    expect(failPayload.outputBytes).toBeGreaterThan(0);
  }, 20_000);

  it('falls back to the models cache when the api probe fails', async () => {
    const apiTask = await client.call<Task>('task.addPrompt', { projectId, prompt: 'api window probe' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === apiTask.id)?.status === 'done');
    const apiRuns = await client.call<Run[]>('run.list', { taskId: apiTask.id });
    expect(apiRuns[0]!.context_window).toBe(10000);
    const apiEvents = await client.call<EventRow[]>('event.list', { limit: 2000 });
    const apiDone = apiEvents.find((e) => e.type === 'run.done' && e.task_id === apiTask.id)!;
    expect((apiDone.payload as Record<string, unknown>).contextWindowSource).toBe('api');

    await client.call('project.setModel', { id: projectId, model: 'cacheprov/model' });
    try {
      const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'cache window probe' });
      await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done');
      const runs = await client.call<Run[]>('run.list', { taskId: task.id });
      expect(runs[0]!.context_window).toBe(20000);
      const events = await client.call<EventRow[]>('event.list', { limit: 2000 });
      const done = events.find((e) => e.type === 'run.done' && e.task_id === task.id)!;
      expect((done.payload as Record<string, unknown>).contextWindowSource).toBe('cache');
    } finally {
      await client.call('project.setModel', { id: projectId, model: null });
    }
  }, 20_000);

  it('retries a context-overflow failure once with a fresh session', async () => {
    const seed = await client.call<Task>('task.addPrompt', { projectId, prompt: 'seed a session' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === seed.id)?.status === 'done');
    const seeded = await client.call<Snapshot>('snapshot.get');
    expect(seeded.projects.find((project) => project.id === projectId)!.session_id).toBeTruthy();

    const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'contextoverflow retry' });
    const done = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
    expect(done.tasks.find((t) => t.id === task.id)!.error).toBeNull();
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs).toHaveLength(2);
    expect(runs.find((run) => run.status === 'done')).toBeTruthy();
    const failed = runs.find((run) => run.status === 'failed')!;
    expect(failed).toBeTruthy();
    expect(failed.error).toMatch(/context/i);
    const last = argsLog(logFile).at(-1)!;
    expect(last).not.toContain('-s');
    expect(last.at(-1)).toBe('contextoverflow retry');
    const events = await client.call<EventRow[]>('event.list', { limit: 500 });
    expect(events.some((entry) =>
      entry.type === 'run.failed' && JSON.stringify(entry.payload).includes('context'))).toBe(true);
  }, 20_000);

  it('completes a plan from all-checked boxes without a progress line', async () => {
    const task = await client.call<Task>('task.add', { projectId, path: 'TODO-done.md' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done');
    const snapshot = await client.call<Snapshot>('snapshot.get');
    expect(snapshot.tasks.filter((t) => t.plan_path === 'TODO-done.md')).toHaveLength(1);
    const events = await client.call<EventRow[]>('event.list', { limit: 500 });
    const complete = events.find((entry) =>
      entry.type === 'plan.complete' && JSON.stringify(entry.payload).includes('TODO-done.md'))!;
    expect(complete).toBeTruthy();
    expect(JSON.stringify(complete.payload)).toContain('"progress":100');
    expect(JSON.stringify(complete.payload)).toContain('"planProgress":100');
  });

  it('does not link a free-form prompt to AGENTS.md or other docs', async () => {
    const task = await client.call<Task>('task.addPrompt', {
      projectId,
      prompt: 'Perform refactoring/cleanup throughout the codebase. Apply `AGENTS.md` guidelines.',
    });
    expect(task.plan_path).toBeNull();
    await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done');

    const linked = await client.call<Task>('task.addPrompt', {
      projectId,
      prompt: 'Continue implementing the `TODO.md` plan',
    });
    expect(linked.plan_path).toBe('TODO.md');
    await client.waitFor((s) => s.tasks.find((t) => t.id === linked.id)?.status === 'done');
  }, 20_000);

  it('exposes the manual-workflow prompt presets', async () => {
    const presets = await client.call<Array<{ id: string; name: string; needsPlan: boolean; template: string }>>('prompt.presets');
    const ids = presets.map((preset) => preset.id);
    expect(ids).toContain('continue-plan');
    expect(ids).toContain('refactor');
    expect(ids).toContain('ui-ux');
    const cont = presets.find((preset) => preset.id === 'continue-plan')!;
    expect(cont.needsPlan).toBe(true);
    expect(cont.template).toContain('{{plan}}');
    expect(cont.template).toContain('git commit');
    expect(cont.template).toContain('Plan progress: <N>%');
  });

  it('project.info lists TODO files in sequence order and the git branch', async () => {
    const info = await client.call<{
      todoFiles: string[]; branch: string | null; dirty: boolean; head: string | null;
    }>('project.info', { id: projectId });
    expect(info.todoFiles).toEqual(['TODO.md', 'TODO2.md', 'TODO10.md']);
    expect(info.branch).toBe('main');
    expect(info.dirty).toBe(true);
    expect(info.head).toMatch(/^[0-9a-f]{40}$/);
  });

  it('event.list records queued/started/done lifecycle events', async () => {
    const events = await client.call<EventRow[]>('event.list', { limit: 500 });
    const types = new Set(events.map((entry) => entry.type));
    expect(types.has('project.added')).toBe(true);
    expect(types.has('task.queued')).toBe(true);
    expect(types.has('run.started')).toBe(true);
    expect(types.has('run.done')).toBe(true);
    expect(types.has('run.failed')).toBe(true);
    expect(types.has('plan.progressMissing')).toBe(true);
    const failed = events.find((entry) =>
      entry.type === 'run.failed' && JSON.stringify(entry.payload).includes('simulated failure'))!;
    expect(failed.level).toBe('error');
    expect(JSON.stringify(failed.payload)).toContain('simulated failure');
    const logged = readFileSync(join(dir, 'events.jsonl'), 'utf8').trim().split('\n')
      .map((line) => JSON.parse(line) as { type: string });
    expect(logged.some((entry) => entry.type === 'run.done')).toBe(true);
    expect(logged.some((entry) => entry.type === 'run.failed')).toBe(true);
  });

  it('emits a startup preflight event without pausing the queue', async () => {
    const events = await client.call<EventRow[]>('event.list', { limit: 2000 });
    const preflight = events.find((entry) => entry.type === 'system.preflight')!;
    expect(preflight).toBeTruthy();
    const payload = JSON.stringify(preflight.payload);
    expect(payload).toContain('"git"');
    expect(payload).toContain('"opencode"');
    expect(payload).toContain('"disk"');
    expect(payload).toContain('"models"');
    const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'preflight queue check' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done');
  });

  it('never logs the context-window api probe as a run', () => {
    const calls = argsLog(logFile);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((args) => args[0] === 'run')).toBe(true);
  });

  it('runs queued tasks one at a time', async () => {
    const a = await client.call<Task>('task.add', { projectId, path: 'TODO.md' });
    const b = await client.call<Task>('task.add', { projectId, path: 'TODO2.md' });
    await client.waitFor((s) => [a, b].every((t) => s.tasks.find((x) => x.id === t.id)?.status === 'done'), 20_000);
    const ra = (await client.call<Run[]>('run.list', { taskId: a.id }))[0]!;
    const rb = (await client.call<Run[]>('run.list', { taskId: b.id }))[0]!;
    expect(ra.ended_at!).toBeLessThanOrEqual(rb.started_at);
  });

  it('pauses the queue, runs tasks in reordered priority, and cancels all queued (WP4.1)', async () => {
    expect((await client.call<{ paused: boolean }>('queue.state')).paused).toBe(false);
    await client.call('queue.pause');
    try {
      expect((await client.call<{ paused: boolean }>('queue.state')).paused).toBe(true);
      const first = await client.call<Task>('task.addPrompt', { projectId, prompt: 'order alpha' });
      const second = await client.call<Task>('task.addPrompt', { projectId, prompt: 'order beta' });
      const third = await client.call<Task>('task.addPrompt', { projectId, prompt: 'order gamma' });
      await sleep(250);
      const held = await client.call<Snapshot>('snapshot.get');
      for (const task of [first, second, third]) {
        expect(held.tasks.find((row) => row.id === task.id)?.status).toBe('queued');
      }
      await client.call('task.reorder', { projectId, ids: [third.id, first.id, second.id] });
      await client.call('queue.resume');
      await client.waitFor((s) =>
        [first, second, third].every((task) => s.tasks.find((row) => row.id === task.id)?.status === 'done'), 20_000);
      const prompts = argsLog(logFile).slice(-3).map((args) => args.at(-1));
      expect(prompts).toEqual(['order gamma', 'order alpha', 'order beta']);

      await client.call('queue.pause');
      const cancelA = await client.call<Task>('task.addPrompt', { projectId, prompt: 'cancel alpha' });
      const cancelB = await client.call<Task>('task.addPrompt', { projectId, prompt: 'cancel beta' });
      await sleep(200);
      expect(await client.call<number>('task.cancelAll', { projectId })).toBe(2);
      const cancelled = await client.call<Snapshot>('snapshot.get');
      for (const task of [cancelA, cancelB]) {
        expect(cancelled.tasks.find((row) => row.id === task.id)?.status).toBe('stopped');
      }
      expect((await client.call<{ paused: boolean; queued: number }>('queue.state')).queued).toBe(0);
      const events = await client.call<EventRow[]>('event.list', { limit: 500 });
      expect(events.some((event) => event.type === 'queue.cancelled')).toBe(true);
    } finally {
      await client.call('queue.resume').catch(() => {});
    }
  }, 30_000);

  it('uses the per-project model and falls back when it fails', async () => {
    await client.call('project.setModel', { id: projectId, model: 'fake/primary' });
    const first = await client.call<Task>('task.addPrompt', { projectId, prompt: 'use the project model' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === first.id)?.status === 'done');
    const firstArgs = argsLog(logFile).at(-1)!;
    expect(firstArgs[firstArgs.indexOf('--model') + 1]).toBe('fake/primary');

    const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'failprimary please' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done');
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    const run = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(run.output).toContain('world');
    const fallbackArgs = argsLog(logFile).at(-1)!;
    expect(fallbackArgs[fallbackArgs.indexOf('--model') + 1]).toBe('fake/model');
    const events = await client.call<EventRow[]>('event.list', { limit: 500 });
    const fallback = events.find((entry) => entry.type === 'run.fallback')!;
    expect(JSON.stringify(fallback.payload)).toContain('fake/primary');
    await client.call('project.setModel', { id: projectId, model: null });
  }, 20_000);

  it('explains first-output and stall timeouts', async () => {
    const silent = await client.call<Task>('task.addPrompt', { projectId, prompt: 'be silent' });
    const silentSnap = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === silent.id)?.status === 'failed', 20_000);
    expect(silentSnap.tasks.find((t) => t.id === silent.id)!.error).toMatch(/timeout/);

    const stall = await client.call<Task>('task.addPrompt', { projectId, prompt: 'stall please' });
    const stallSnap = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === stall.id)?.status === 'failed', 20_000);
    expect(stallSnap.tasks.find((t) => t.id === stall.id)!.error).toMatch(/stall|timeout/);
  }, 30_000);

  it('watchdog fairness: periodic stdout resets stall timer (no false stall)', async () => {
    // holdthen outputs to stdout every 300ms; stall timeout is 1500ms
    // Should complete without stall timeout
    const hold = await client.call<Task>('task.addPrompt', { projectId, prompt: 'holdthen' });
    const holdSnap = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === hold.id)?.status === 'done', 20_000);
    expect(holdSnap.tasks.find((t) => t.id === hold.id)!.error).toBeNull();
    const holdRuns = await client.call<Run[]>('run.list', { taskId: hold.id });
    expect(holdRuns[0]!.status).toBe('done');
  }, 20_000);

  it('watchdog fairness: periodic stderr resets stall timer (no false stall)', async () => {
    // stderr-hold outputs to stderr every 300ms; stall timeout is 1500ms
    // Should complete without stall timeout
    const hold = await client.call<Task>('task.addPrompt', { projectId, prompt: 'stderr-hold' });
    const holdSnap = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === hold.id)?.status === 'done', 20_000);
    expect(holdSnap.tasks.find((t) => t.id === hold.id)!.error).toBeNull();
    const holdRuns = await client.call<Run[]>('run.list', { taskId: hold.id });
    expect(holdRuns[0]!.status).toBe('done');
  }, 20_000);

  it('model queue: reorder and disable select the next available model', async () => {
    const before = await client.call<Snapshot>('snapshot.get');
    expect(before.models.map((model) => model.identifier)).toEqual(['fake/model', 'fake/spare']);
    expect(before.models.every((model) => model.enabled)).toBe(true);
    const third = await client.call<Model>('model.add', { identifier: 'fake/third' });
    try {
      const models = (await client.call<Snapshot>('snapshot.get')).models;
      await client.call('model.reorder', {
        ids: [third.id, ...models.filter((model) => model.id !== third.id).map((model) => model.id)],
      });
      const ordered = (await client.call<Snapshot>('snapshot.get')).models.map((model) => model.identifier);
      expect(ordered[0]).toBe('fake/third');

      const first = await client.call<Task>('task.addPrompt', { projectId, prompt: 'model queue order' });
      await client.waitFor((s) => s.tasks.find((t) => t.id === first.id)?.status === 'done');
      const firstArgs = argsLog(logFile).at(-1)!;
      expect(firstArgs[firstArgs.indexOf('--model') + 1]).toBe('fake/third');
      const firstRuns = await client.call<Run[]>('run.list', { taskId: first.id });
      expect(firstRuns[0]!.model).toBe('fake/third');

      await client.call('model.setEnabled', { id: third.id, enabled: false });
      const second = await client.call<Task>('task.addPrompt', { projectId, prompt: 'model queue skip disabled' });
      await client.waitFor((s) => s.tasks.find((t) => t.id === second.id)?.status === 'done');
      const secondArgs = argsLog(logFile).at(-1)!;
      expect(secondArgs[secondArgs.indexOf('--model') + 1]).toBe('fake/model');
    } finally {
      await client.call('model.setEnabled', { id: third.id, enabled: false }).catch(() => {});
      await client.call('model.remove', { id: third.id }).catch(() => {});
    }
    const restored = await client.call<Snapshot>('snapshot.get');
    expect(restored.models.map((model) => model.identifier)).toEqual(['fake/model', 'fake/spare']);
  }, 20_000);

  it('holds the queue while no model is enabled, then runs when one is enabled', async () => {
    const snap = await client.call<Snapshot>('snapshot.get');
    try {
      for (const model of snap.models) {
        await client.call('model.setEnabled', { id: model.id, enabled: false });
      }
      const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'wait for a model' });
      await sleep(400);
      const held = await client.call<Snapshot>('snapshot.get');
      expect(held.tasks.find((t) => t.id === task.id)?.status).toBe('queued');
      expect(held.runs.some((run) => run.task_id === task.id)).toBe(false);
      const events = await client.call<EventRow[]>('event.list', { limit: 500 });
      expect(events.some((entry) => entry.type === 'model.wait')).toBe(true);

      await client.call('model.setEnabled', { id: snap.models[0]!.id, enabled: true });
      const done = await client.waitFor((s) =>
        s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
      expect(done.tasks.find((t) => t.id === task.id)!.error).toBeNull();
    } finally {
      for (const model of snap.models) {
        await client.call('model.setEnabled', { id: model.id, enabled: true }).catch(() => {});
      }
    }
  }, 20_000);

  it('stops a held pending task before it starts and can retry it', async () => {
    const snap = await client.call<Snapshot>('snapshot.get');
    try {
      for (const model of snap.models) {
        await client.call('model.setEnabled', { id: model.id, enabled: false });
      }
      const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'stop while held' });
      await sleep(400);
      expect(await client.call<boolean>('task.stop', { id: task.id })).toBe(true);
      const stopped = await client.call<Snapshot>('snapshot.get');
      expect(stopped.tasks.find((t) => t.id === task.id)?.status).toBe('stopped');
      expect(stopped.runs.some((run) => run.task_id === task.id)).toBe(false);
      const events = await client.call<EventRow[]>('event.list', { limit: 1000 });
      expect(events.some((entry) => entry.type === 'task.stopped')).toBe(true);

      await client.call('task.retry', { id: task.id });
      await client.call('model.setEnabled', { id: snap.models[0]!.id, enabled: true });
      await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
      const runs = await client.call<Run[]>('run.list', { taskId: task.id });
      expect(runs).toHaveLength(1);
    } finally {
      for (const model of snap.models) {
        await client.call('model.setEnabled', { id: model.id, enabled: true }).catch(() => {});
      }
    }
  }, 20_000);

  it('project.remove stops the active run before deleting its rows', async () => {
    const otherRepo = join(dir, 'remove-repo');
    mkdirSync(otherRepo);
    writeFileSync(join(otherRepo, 'TODO-sleep.md'), '# TODO sleep\n');
    writeFileSync(join(otherRepo, 'TODO.md'), '# TODO queued\n');
    execFileSync('git', ['init', '-b', 'main'], { cwd: otherRepo, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--allow-empty', '-m', 'init'], {
      cwd: otherRepo, stdio: 'ignore',
    });
    const other = await client.call<Project>('project.add', { repoPath: otherRepo });
    const sleepTask = await client.call<Task>('task.add', { projectId: other.id, path: 'TODO-sleep.md' });
    const snapshot = await client.waitFor((s) => {
      const row = s.tasks.find((t) => t.id === sleepTask.id);
      return row?.status === 'running' && (s.runs.find((r) => r.task_id === sleepTask.id)?.pid ?? 0) > 0;
    });
    const pid = snapshot.runs.find((r) => r.task_id === sleepTask.id)!.pid!;
    await client.call<Task>('task.add', { projectId: other.id, path: 'TODO.md' });
    expect(await client.call<boolean>('project.remove', { id: other.id })).toBe(true);
    let alive = true;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        process.kill(pid, 0);
        await sleep(50);
      } catch {
        alive = false;
        break;
      }
    }
    expect(alive).toBe(false);
    const after = await client.call<Snapshot>('snapshot.get');
    expect(after.projects.some((project) => project.id === other.id)).toBe(false);
    expect(after.tasks.some((task) => task.project_id === other.id)).toBe(false);
  }, 20_000);

  it('server stays up after an orphaned queued task loses its project', async () => {
    const orphanRepo = join(dir, 'orphan-repo');
    mkdirSync(orphanRepo);
    writeFileSync(join(orphanRepo, 'TODO-sleep.md'), '# TODO sleep\n');
    writeFileSync(join(orphanRepo, 'TODO.md'), '# TODO queued\n');
    execFileSync('git', ['init', '-b', 'main'], { cwd: orphanRepo, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--allow-empty', '-m', 'init'], {
      cwd: orphanRepo, stdio: 'ignore',
    });
    const orphan = await client.call<Project>('project.add', { repoPath: orphanRepo });
    const sleepTask = await client.call<Task>('task.add', { projectId: orphan.id, path: 'TODO-sleep.md' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === sleepTask.id)?.status === 'running');
    await client.call<Task>('task.add', { projectId: orphan.id, path: 'TODO.md' });
    await client.call('project.remove', { id: orphan.id });
    await sleep(300);
    expect((await client.call<Snapshot>('snapshot.get')).projects.some((p) => p.id === orphan.id)).toBe(false);

    const freshRepo = join(dir, 'fresh-repo');
    mkdirSync(freshRepo);
    writeFileSync(join(freshRepo, 'TODO.md'), '# TODO fresh\n');
    execFileSync('git', ['init', '-b', 'main'], { cwd: freshRepo, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--allow-empty', '-m', 'init'], {
      cwd: freshRepo, stdio: 'ignore',
    });
    const fresh = await client.call<Project>('project.add', { repoPath: freshRepo });
    const task = await client.call<Task>('task.add', { projectId: fresh.id, path: 'TODO.md' });
    const done = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
    expect(done.tasks.find((t) => t.id === task.id)!.error).toBeNull();
  }, 30_000);

  it('retries a task stopped before its run unwinds', async () => {
    const stopRepo = join(dir, 'stop-repo');
    mkdirSync(stopRepo);
    execFileSync('git', ['init', '-b', 'main'], { cwd: stopRepo, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--allow-empty', '-m', 'init'], {
      cwd: stopRepo, stdio: 'ignore',
    });
    const project = await client.call<Project>('project.add', { repoPath: stopRepo });
    const task = await client.call<Task>('task.addPrompt', { projectId: project.id, prompt: 'holdthen until stopped' });
    await client.waitFor((s) => {
      const row = s.tasks.find((t) => t.id === task.id);
      return row?.status === 'running' && (s.runs.find((r) => r.task_id === task.id)?.pid ?? 0) > 0;
    });
    const firstRun = (await client.call<Run[]>('run.list', { taskId: task.id }))[0]!;
    let held = '';
    for (let attempt = 0; attempt < 40 && !held.includes('holding'); attempt += 1) {
      held = (await client.call<Run & { output: string }>('run.get', { id: firstRun.id })).output;
      if (!held.includes('holding')) await sleep(50);
    }
    expect(held).toContain('holding');
    expect(await client.call<boolean>('task.stop')).toBe(true);
    await client.call('task.retry', { id: task.id });
    const done = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
    expect(done.tasks.find((t) => t.id === task.id)!.error).toBeNull();
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs).toHaveLength(2);
    expect(runs.map((run) => run.status).sort()).toEqual(['done', 'stopped']);
    const finished = runs.find((run) => run.status === 'done')!;
    const run = await client.call<Run & { output: string }>('run.get', { id: finished.id });
    expect(run.output).toContain('continued after stop');
  }, 30_000);

  it('keeps text and session id when a line spans chunks', async () => {
    const task = await client.call<Task>('task.addPrompt', { projectId, prompt: 'splitline demo' });
    const snapshot = await client.waitFor((s) =>
      s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
    expect(snapshot.tasks.find((t) => t.id === task.id)!.error).toBeNull();
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs[0]!.session_id).toBe('ses_split');
    const run = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(run.output).toContain('[step] started');
    expect(run.output).toContain('héllo ✓ world');
    expect(run.output).not.toContain('{"type"');
  });

  it('stops the active run and kills its process', async () => {
    const task = await client.call<Task>('task.add', { projectId, path: 'TODO-sleep.md' });
    const snapshot = await client.waitFor((s) => {
      const row = s.tasks.find((t) => t.id === task.id);
      return row?.status === 'running' && (s.runs.find((r) => r.task_id === task.id)?.pid ?? 0) > 0;
    });
    const run = snapshot.runs.find((r) => r.task_id === task.id)!;
    const pid = run.pid!;
    let liveOutput = '';
    for (let attempt = 0; attempt < 40 && !liveOutput.includes('sleeping'); attempt += 1) {
      liveOutput = (await client.call<Run & { output: string }>('run.get', { id: run.id })).output;
      if (!liveOutput.includes('sleeping')) await sleep(50);
    }
    expect(liveOutput).toContain('sleeping');
    let liveContext = client.contexts.find((c) => c.runId === run.id);
    for (let attempt = 0; attempt < 40 && !liveContext; attempt += 1) {
      await sleep(50);
      liveContext = client.contexts.find((c) => c.runId === run.id);
    }
    expect(liveContext?.contextTokens).toBeGreaterThanOrEqual(3000);
    const raw = new Database(join(dir, 'factory2.db'), { readonly: true });
    try {
      let persisted = '';
      for (let attempt = 0; attempt < 40 && !persisted.includes('sleeping'); attempt += 1) {
        const row = raw.prepare('SELECT output FROM runs WHERE id = ?').get(run.id) as { output?: string } | undefined;
        persisted = row?.output ?? '';
        if (!persisted.includes('sleeping')) await sleep(50);
      }
      expect(persisted).toContain('sleeping');
    } finally {
      raw.close();
    }
    expect(await client.call<boolean>('task.stop')).toBe(true);
    await client.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'stopped');
    await client.waitFor((s) => Boolean(s.runs.find((r) => r.task_id === task.id)?.session_id));
    const runs = await client.call<Run[]>('run.list', { taskId: task.id });
    expect(runs[0]!.status).toBe('stopped');
    expect(runs[0]!.session_id).toBeTruthy();
    const stopped = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(stopped.output).toContain('[run.stopped]');
    expect(stopped.context_tokens).toBeGreaterThan(0);
    let alive = true;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        process.kill(pid, 0);
        await sleep(50);
      } catch {
        alive = false;
        break;
      }
    }
    expect(alive).toBe(false);
  }, 20_000);

  it('does not re-enqueue a task whose old agent may still be alive', async () => {
    const secondPort = port + 1200 + Math.floor(Math.random() * 100);
    const secondDb = join(dir, 'recovery.db');
    const seed = createDb(secondDb);
    const now = Date.now();
    seed.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)')
      .run('p-recover', 'recover', repo, now);
    const insertTask = seed.prepare(`INSERT INTO tasks
      (id, project_id, kind, path, prompt, dispatch, status, plan_path, source_prompt, iteration, created_at, updated_at)
      VALUES (?, 'p-recover', ?, ?, ?, 'continue', 'running', ?, ?, 1, ?, ?)`);
    insertTask.run('t-held', 'plan', 'TODO.md', null, 'TODO.md', null, now, now);
    insertTask.run('t-normal', 'prompt', null, 'hello after restart', null, 'hello after restart', now, now);
    const insertRun = seed.prepare(`INSERT INTO runs
      (id, task_id, project_id, status, pid, started_at) VALUES (?, ?, 'p-recover', 'running', ?, ?)`);
    const sleepChild = spawn('sleep', ['60'], { stdio: 'ignore' });
    insertRun.run('r-held', 't-held', sleepChild.pid ?? 0, now);
    insertRun.run('r-normal', 't-normal', 999_999, now - 1000);
    seed.close();

    const second = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(secondPort),
        DB_PATH: secondDb,
        OPENCODE_BIN: join(dir, 'fake-opencode.mjs'),
        FAKE_DIR: dir,
        FAKE_LOG: join(dir, 'recovery.log'),
        FACTORY_MODEL: 'fake/model',
        FACTORY_FALLBACK_MODELS: '',
        FACTORY_CONTINUE_GAP_MS: '20',
        FACTORY_AUTO_CONTINUE: '0',
      },
      stdio: 'ignore',
    });
    let secondClient: Client | undefined;
    try {
      secondClient = await connect(secondPort);
      const snapshot = await secondClient.waitFor((s) => {
        const held = s.tasks.find((t) => t.id === 't-held');
        const normal = s.tasks.find((t) => t.id === 't-normal');
        return held?.status === 'failed' && normal?.status === 'done';
      }, 20_000);
      const held = snapshot.tasks.find((t) => t.id === 't-held')!;
      expect(held.error).toContain('recovered after restart');
      expect(held.error).toContain('not the agent');
      const heldRuns = await secondClient.call<Run[]>('run.list', { taskId: 't-held' });
      expect(heldRuns.map((r) => r.id)).toEqual(['r-held']);
      expect(heldRuns[0]!.status).toBe('failed');
      const normalRuns = await secondClient.call<Run[]>('run.list', { taskId: 't-normal' });
      expect(normalRuns).toHaveLength(2);
      expect(normalRuns.some((r) => r.status === 'done')).toBe(true);
      const events = await secondClient.call<EventRow[]>('event.list', { limit: 200 });
      expect(events.some((e) => e.type === 'run.recoverySkipped'
        && JSON.stringify(e.payload).includes('does not look like the agent'))).toBe(true);
    } finally {
      secondClient?.close();
      second.kill('SIGKILL');
      sleepChild.kill('SIGKILL');
      await new Promise((resolve) => second.once('exit', resolve));
    }
  }, 30_000);

  it('builds a delta continuation prompt when FACTORY_CONTINUE_MODE=delta', async () => {
    const deltaPort = port + 1400 + Math.floor(Math.random() * 100);
    const deltaDb = join(dir, 'delta.db');
    createDb(deltaDb).close();
    const deltaPlan = join(repo, 'TODO-delta.md');
    writeFileSync(deltaPlan, '# Delta plan\n- [ ] first unchecked item\n');
    try { rmSync(join(dir, 'loop-progress')); } catch { /* fresh counter */ }
    const delta = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(deltaPort),
        DB_PATH: deltaDb,
        OPENCODE_BIN: join(dir, 'fake-opencode.mjs'),
        FAKE_DIR: dir,
        FAKE_LOG: join(dir, 'delta.log'),
        FACTORY_MODEL: 'fake/model',
        FACTORY_FALLBACK_MODELS: '',
        FACTORY_CONTINUE_GAP_MS: '20',
        FACTORY_CONTINUE_MODE: 'delta',
        FACTORY_MODELS_DEV_CACHE: join(dir, 'models.json'),
      },
      stdio: 'ignore',
    });
    let deltaClient: Client | undefined;
    try {
      deltaClient = await connect(deltaPort);
      const project = await deltaClient.call<Project>('project.add', { repoPath: repo });
      const task = await deltaClient.call<Task>('task.addPrompt', {
        projectId: project.id, prompt: 'loop-progress delta', planPath: 'TODO-delta.md',
      });
      const snapshot = await deltaClient.waitFor((s) => {
        const rows = s.tasks.filter((t) => t.plan_path === 'TODO-delta.md');
        return rows.length === 2 && rows.every((t) => t.status === 'done')
          && s.tasks.find((t) => t.id === task.id)?.status === 'done';
      }, 20_000);
      const rows = snapshot.tasks.filter((t) => t.plan_path === 'TODO-delta.md');
      const cont = rows.find((t) => t.iteration === 2)!;
      expect(cont.prompt).not.toBe('continue');
      expect(cont.prompt).toContain('TODO-delta.md');
      expect(cont.prompt).toContain('first unchecked item');
      expect(cont.prompt).toContain('Branch: main');
      expect(cont.prompt).toContain('Remaining: 1 item');
      expect(cont.prompt).toContain('Plan progress: <N>%');
      const deltaArgs = argsLog(join(dir, 'delta.log')).filter((a) => a.at(-1) === cont.prompt);
      expect(deltaArgs.length).toBeGreaterThan(0);
      expect(deltaArgs.at(-1)).toContain('-s');
      const events = await deltaClient.call<EventRow[]>('event.list', { limit: 500 });
      expect(events.some((e) => e.type === 'plan.complete'
        && JSON.stringify(e.payload).includes('TODO-delta.md'))).toBe(true);
    } finally {
      deltaClient?.close();
      delta.kill('SIGKILL');
      await new Promise((resolve) => delta.once('exit', resolve));
      rmSync(deltaPlan, { force: true });
    }
  }, 30_000);

  it('prunes old runs, expires events, and caps run.list on startup', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const retentionPort = port + 1600 + Math.floor(Math.random() * 100);
    const retentionDb = join(dir, 'retention.db');
    const seed = createDb(retentionDb);
    seed.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)')
      .run('p-ret', 'ret', repo, now);
    const task = seed.prepare(`INSERT INTO tasks
      (id, project_id, kind, prompt, dispatch, status, source_prompt, iteration, created_at, updated_at)
      VALUES (?, 'p-ret', 'prompt', 'x', 'continue', 'done', 'x', 1, ?, ?)`);
    for (const id of ['t-old', 't-fresh', 't-limit']) task.run(id, now, now);
    const run = seed.prepare(`INSERT INTO runs
      (id, task_id, project_id, status, output, started_at, ended_at)
      VALUES (?, ?, 'p-ret', 'done', ?, ?, ?)`);
    run.run('r-old', 't-old', 'old output', now - 40 * DAY, now - 40 * DAY);
    run.run('r-latest', 't-old', 'latest output', now - 35 * DAY, now - 35 * DAY);
    run.run('r-fresh', 't-fresh', 'fresh output', now - 1 * DAY, now - 1 * DAY);
    run.run('r-new1', 't-limit', 'newer output', now - 2 * DAY, now - 2 * DAY);
    run.run('r-new2', 't-limit', 'newest output', now - 1 * DAY, now - 1 * DAY);
    const event = seed.prepare('INSERT INTO events (type, level, payload, ts) VALUES (?, ?, ?, ?)');
    event.run('old.event', 'info', null, now - 40 * DAY);
    event.run('fresh.event', 'info', null, now - 1 * DAY);
    seed.close();

    const retention = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(retentionPort),
        DB_PATH: retentionDb,
        OPENCODE_BIN: join(dir, 'fake-opencode.mjs'),
        FAKE_DIR: dir,
        FAKE_LOG: join(dir, 'retention.log'),
        FACTORY_MODEL: 'fake/model',
        FACTORY_FALLBACK_MODELS: '',
        FACTORY_RUN_RETENTION_DAYS: '30',
        FACTORY_RUN_LIST_LIMIT: '1',
      },
      stdio: 'ignore',
    });
    let retentionClient: Client | undefined;
    try {
      retentionClient = await connect(retentionPort);
      const events = await retentionClient.call<EventRow[]>('event.list', { limit: 500 });
      const retentionEvent = events.find((e) => e.type === 'system.retention')!;
      expect(retentionEvent).toBeTruthy();
      expect(retentionEvent.payload).toMatchObject({ runsDeleted: 1, eventsDeleted: 1, kept: 4 });
      expect(events.some((e) => e.type === 'old.event')).toBe(false);
      expect(events.some((e) => e.type === 'fresh.event')).toBe(true);
      const oldRuns = await retentionClient.call<Run[]>('run.list', { taskId: 't-old' });
      expect(oldRuns.map((r) => r.id)).toEqual(['r-latest']);
      const limited = await retentionClient.call<Run[]>('run.list', { taskId: 't-limit' });
      expect(limited.map((r) => r.id)).toEqual(['r-new2']);
      const fresh = await retentionClient.call<Run[]>('run.list', { taskId: 't-fresh' });
      expect(fresh.map((r) => r.id)).toEqual(['r-fresh']);
      await expect(retentionClient.call('run.get', { id: 'r-old' })).rejects.toThrow('run not found');
    } finally {
      retentionClient?.close();
      retention.kill('SIGKILL');
      await new Promise((resolve) => retention.once('exit', resolve));
    }
  }, 30_000);

  it('flags a missing project repo in preflight without pausing the queue', async () => {
    const preflightPort = port + 1800 + Math.floor(Math.random() * 100);
    const preflightDb = join(dir, 'preflight.db');
    const seed = createDb(preflightDb);
    const now = Date.now();
    const insert = seed.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)');
    insert.run('p-good', 'good', repo, now);
    insert.run('p-missing', 'missing', '/nonexistent/factory2-missing-repo', now);
    seed.close();

    const preflight = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(preflightPort),
        DB_PATH: preflightDb,
        OPENCODE_BIN: join(dir, 'fake-opencode.mjs'),
        FAKE_DIR: dir,
        FAKE_LOG: join(dir, 'preflight.log'),
        FACTORY_MODEL: 'fake/model',
        FACTORY_FALLBACK_MODELS: '',
      },
      stdio: 'ignore',
    });
    let preflightClient: Client | undefined;
    try {
      preflightClient = await connect(preflightPort);
      const task = await preflightClient.call<Task>('task.addPrompt', {
        projectId: 'p-good', prompt: 'runs beside a missing project',
      });
      await preflightClient.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
      const events = await preflightClient.call<EventRow[]>('event.list', { limit: 200 });
      const entry = events.find((e) => e.type === 'system.preflight')!;
      const payload = entry.payload as {
        ok: boolean;
        checks: Array<{ name: string; ok: boolean; critical: boolean; detail: string }>;
      };
      for (const name of ['repos', 'datadir', 'sqlite', 'disk-projection']) {
        expect(payload.checks.some((check) => check.name === name)).toBe(true);
      }
      const repos = payload.checks.find((check) => check.name === 'repos')!;
      expect(repos.ok).toBe(false);
      expect(repos.critical).toBe(false);
      expect(repos.detail).toContain('factory2-missing-repo');
      expect(payload.checks.find((check) => check.name === 'datadir')!.ok).toBe(true);
      expect(payload.checks.find((check) => check.name === 'sqlite')!.ok).toBe(true);
      expect(payload.ok).toBe(true);
    } finally {
      preflightClient?.close();
      preflight.kill('SIGKILL');
      await new Promise((resolve) => preflight.once('exit', resolve));
    }
  }, 30_000);

  it('refuses a second backend on the same database', async () => {
    const second = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(port + 1),
        DB_PATH: join(dir, 'factory2.db'),
        FACTORY_MODEL: 'fake/model',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    second.stderr.on('data', (chunk) => { stderr += String(chunk); });
    const code = await new Promise<number | null>((resolve) => second.once('exit', resolve));
    expect(code).toBe(1);
    expect(stderr).toContain('another instance');
  }, 20_000);

  it('runs a wrap-up prompt in the lane session and commits (WP5.4)', async () => {
    const wrapRepo = join(dir, 'wrap-repo');
    mkdirSync(wrapRepo);
    writeFileSync(join(wrapRepo, 'TODO-wrap.md'), '# Wrap\n- [ ] finish\n');
    execFileSync('git', ['init', '-b', 'main'], { cwd: wrapRepo, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '--allow-empty', '-m', 'init'], {
      cwd: wrapRepo, stdio: 'ignore',
    });
    const project = await client.call<Project>('project.add', { repoPath: wrapRepo });
    const seed = await client.call<Task>('task.addPrompt', { projectId: project.id, prompt: 'seed wrap session' });
    await client.waitFor((s) => s.tasks.find((t) => t.id === seed.id)?.status === 'done', 20_000);
    const seeded = await client.call<Snapshot>('snapshot.get');
    const session = seeded.projects.find((row) => row.id === project.id)!.session_id;
    expect(session).toBeTruthy();

    const wrap = await client.call<Task>('task.addPrompt', {
      projectId: project.id,
      prompt: 'Wrap it up — finish the TODO-wrap.md plan. Complete any remaining items, verify the changes, and commit.',
      planPath: 'TODO-wrap.md',
      dispatch: 'continue',
    });
    await client.waitFor((s) => s.tasks.find((t) => t.id === wrap.id)?.status === 'done', 20_000);
    const runs = await client.call<Run[]>('run.list', { taskId: wrap.id });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.session_id).toBe(session);
    const run = await client.call<Run & { output: string }>('run.get', { id: runs[0]!.id });
    expect(run.output).toContain('wrapped');
    expect(existsSync(join(wrapRepo, 'wrapped.txt'))).toBe(true);
    const subject = execFileSync('git', ['log', '-1', '--pretty=%s'], { cwd: wrapRepo, encoding: 'utf8' }).trim();
    expect(subject).toBe('wrap up');
  }, 30_000);

  it('serves JSON and Prometheus text metrics (WP5.6)', async () => {
    const base = `http://127.0.0.1:${port}/metrics`;
    const json = await (await fetch(base)).json() as Record<string, unknown>;
    expect(typeof json.tasks_total).toBe('number');
    expect(typeof json.tasks_queued).toBe('number');

    const prom = await fetch(`${base}?format=prometheus`);
    expect(prom.headers.get('content-type')).toContain('text/plain');
    const text = await prom.text();
    expect(text).toContain('# TYPE factory2_tasks_queued gauge');
    expect(text).toMatch(/factory2_tasks_queued \d+/);
    expect(text).toContain('factory2_memory_rss_bytes');

    const negotiated = await fetch(base, { headers: { accept: 'text/plain' } });
    expect(await negotiated.text()).toContain('factory2_projects');
  });

  it('kills the child process on shutdown', async () => {
    const task = await client.call<Task>('task.add', { projectId, path: 'TODO-sleep.md' });
    const snapshot = await client.waitFor((s) => {
      const row = s.tasks.find((t) => t.id === task.id);
      return row?.status === 'running' && (s.runs.find((r) => r.task_id === task.id)?.pid ?? 0) > 0;
    });
    const pid = snapshot.runs.find((r) => r.task_id === task.id)!.pid!;
    expect(pid).toBeGreaterThan(0);
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill('SIGTERM');
    await exited;
    let alive = true;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        process.kill(pid, 0);
        await sleep(50);
      } catch {
        alive = false;
        break;
      }
    }
    expect(alive).toBe(false);
  }, 20_000);

  it('yields a long run so queued tasks finish first, then resumes it (WP5.2)', async () => {
    const fairPort = port + 1700 + Math.floor(Math.random() * 100);
    const fairDb = join(dir, 'fairness.db');
    createDb(fairDb).close();
    try { rmSync(join(dir, 'loop-yield')); } catch { /* fresh counter */ }
    const fair = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(fairPort),
        DB_PATH: fairDb,
        OPENCODE_BIN: join(dir, 'fake-opencode.mjs'),
        FAKE_DIR: dir,
        FAKE_LOG: join(dir, 'fairness.log'),
        FACTORY_MODEL: 'fake/model',
        FACTORY_FALLBACK_MODELS: '',
        FACTORY_AUTO_CONTINUE: '0',
        FACTORY_MAX_RUN_TIME_MS: '800',
        FACTORY_CONTINUE_GAP_MS: '20',
        FACTORY_FIRST_OUTPUT_TIMEOUT_MS: '30000',
        FACTORY_STALL_TIMEOUT_MS: '30000',
      },
      stdio: 'ignore',
    });
    let fairClient: Client | undefined;
    try {
      fairClient = await connect(fairPort);
      const project = await fairClient.call<Project>('project.add', { repoPath: repo });
      const long = await fairClient.call<Task>('task.addPrompt', { projectId: project.id, prompt: 'yieldable long' });
      await fairClient.waitFor((s) => s.tasks.find((t) => t.id === long.id)?.status === 'running');
      const shorts: Task[] = [];
      for (const path of ['TODO.md', 'TODO2.md', 'TODO10.md', 'TODO.md']) {
        shorts.push(await fairClient.call<Task>('task.add', { projectId: project.id, path }));
      }
      await fairClient.waitFor((s) =>
        s.tasks.find((t) => t.id === long.id)?.status === 'done'
        && shorts.every((task) => s.tasks.find((t) => t.id === task.id)?.status === 'done'), 30_000);

      const longRuns = await fairClient.call<Run[]>('run.list', { taskId: long.id });
      expect(longRuns.map((run) => run.status).sort()).toEqual(['done', 'yielded']);
      const yielded = longRuns.find((run) => run.status === 'yielded')!;
      const resumed = longRuns.find((run) => run.status === 'done')!;
      for (const task of shorts) {
        const run = (await fairClient.call<Run[]>('run.list', { taskId: task.id }))[0]!;
        expect(run.started_at).toBeGreaterThanOrEqual(yielded.ended_at!);
        expect(run.ended_at!).toBeLessThanOrEqual(resumed.started_at);
      }
      const events = await fairClient.call<EventRow[]>('event.list', { limit: 500 });
      expect(events.filter((event) => event.type === 'run.yielded')).toHaveLength(1);
      expect(events.find((event) => event.type === 'run.yielded')!.payload).toMatchObject({ resumed: true });
    } finally {
      fairClient?.close();
      fair.kill('SIGKILL');
      await new Promise((resolve) => fair.once('exit', resolve));
    }
  }, 40_000);

  it('cools a failing primary model and completes on the fallback (WP5.3)', async () => {
    const fallbackPort = port + 1800 + Math.floor(Math.random() * 100);
    const fallbackDb = join(dir, 'fallback.db');
    createDb(fallbackDb).close();
    const fallback = spawn(process.execPath, ['--import', 'tsx', 'apps/backend/src/main.ts'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(fallbackPort),
        DB_PATH: fallbackDb,
        OPENCODE_BIN: join(dir, 'fake-opencode.mjs'),
        FAKE_DIR: dir,
        FAKE_LOG: join(dir, 'fallback.log'),
        FACTORY_MODEL: 'fake/model',
        FACTORY_FALLBACK_MODELS: 'fake/spare',
        FACTORY_COOLDOWN_MS: '60000',
        FACTORY_AUTO_CONTINUE: '0',
      },
      stdio: 'ignore',
    });
    let fallbackClient: Client | undefined;
    try {
      fallbackClient = await connect(fallbackPort);
      const project = await fallbackClient.call<Project>('project.add', { repoPath: repo });
      await fallbackClient.call('model.add', { identifier: 'fake/primary' });
      await fallbackClient.call('project.setModel', { id: project.id, model: 'fake/primary' });
      const task = await fallbackClient.call<Task>('task.addPrompt', { projectId: project.id, prompt: 'failprimary please' });
      await fallbackClient.waitFor((s) => s.tasks.find((t) => t.id === task.id)?.status === 'done', 20_000);
      const runs = await fallbackClient.call<Run[]>('run.list', { taskId: task.id });
      expect(runs).toHaveLength(1);
      expect(runs[0]!.status).toBe('done');
      expect(runs[0]!.model).toBe('fake/model');

      const cooled = await fallbackClient.call<Snapshot>('snapshot.get');
      const primary = cooled.models.find((model) => model.identifier === 'fake/primary')!;
      expect(primary.cooldown_until).toBeGreaterThan(Date.now());
      const events = await fallbackClient.call<EventRow[]>('event.list', { limit: 200 });
      const fallbackEvent = events.find((event) => event.type === 'run.fallback')!;
      expect(fallbackEvent.payload).toMatchObject({ from: 'fake/primary', to: 'fake/model', waiting: false });

      const next = await fallbackClient.call<Task>('task.addPrompt', { projectId: project.id, prompt: 'after cooldown' });
      await fallbackClient.waitFor((s) => s.tasks.find((t) => t.id === next.id)?.status === 'done', 20_000);
      const nextArgs = argsLog(join(dir, 'fallback.log')).at(-1)!;
      expect(nextArgs[nextArgs.indexOf('--model') + 1]).toBe('fake/model');
    } finally {
      fallbackClient?.close();
      fallback.kill('SIGKILL');
      await new Promise((resolve) => fallback.once('exit', resolve));
    }
  }, 30_000);
});
