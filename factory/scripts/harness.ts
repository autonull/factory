// Shared scaffolding for the disposable-data smoke scripts
// (toy-smoke.ts, pilot-rehearsal.ts): both boot a real factory server
// subprocess on a scratch DB/repo and drive it over the WS API.
// The browser live rigs under scripts/live/ have their own .mjs harness.

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import type { Snapshot } from '@factory/shared';

import { killProcessGroup, pidAlive } from '../apps/backend/src/system/process';

export { pidAlive };

export const factoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const sleep = (ms: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

interface Check { name: string; ok: boolean; detail?: string }

export function createChecks() {
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, detail?: string) => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  };
  return { checks, check };
}

export function gitIn(repo: string, args: string[]): string {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

export function makeRepo(
  scratch: string,
  name: string,
  files: Record<string, string>,
  identity: { branch: string; email: string; user: string; message: string },
): string {
  const repo = join(scratch, name);
  mkdirSync(repo, { recursive: true });
  gitIn(repo, ['init', '--quiet', '-b', identity.branch]);
  gitIn(repo, ['config', 'user.email', identity.email]);
  gitIn(repo, ['config', 'user.name', identity.user]);
  for (const [file, content] of Object.entries(files)) {
    const path = join(repo, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  gitIn(repo, ['add', '-A']);
  gitIn(repo, ['commit', '--quiet', '-m', identity.message]);
  return repo;
}

/** Snapshot accessors shared by the toy/pilot drivers. */
export const projectOf = (snap: Snapshot, id: string) => snap.projects.find((p) => p.id === id);
export const tasksOf = (snap: Snapshot, id: string) => snap.tasksByProject[id] ?? [];
export const executionsOf = (snap: Snapshot, taskId: string) =>
  snap.executions.filter((e) => e.taskId === taskId);

/** Poll `read` until it returns a truthy value or the deadline passes. */
export async function waitForPoll<T>(
  label: string,
  read: () => Promise<T | null | undefined | false>,
  opts?: { timeoutMs?: number; intervalMs?: number },
): Promise<T> {
  const deadline = Date.now() + (opts?.timeoutMs ?? 120_000);
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await sleep(opts?.intervalMs ?? 400);
  }
  throw new Error(`timed out waiting for ${label}`);
}
/** Env for a scratch factory server (bare client: never inherit the operator token). */
export function scratchServerEnv(
  scratch: string,
  port: number,
  extra: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    ...process.env,
    DB_PATH: join(scratch, 'factory.db'),
    BACKUP_DIR: join(scratch, 'backups'),
    PORT: String(port),
    HOST: '127.0.0.1',
    FACTORY_TOKEN: '',
    START_PAUSED: 'true',
    DISABLE_PORTFOLIO_SYNC: 'true',
    ...extra,
  };
}
export async function freePort(): Promise<number> {
  return new Promise((ready, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => ready(typeof address === 'object' && address ? address.port : 0));
    });
    server.on('error', reject);
  });
}

function newestMtime(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) newest = Math.max(newest, newestMtime(path));
    else if (entry.isFile()) newest = Math.max(newest, statSync(path).mtimeMs);
  }
  return newest;
}

export function ensureDashboardBuilt(root: string = factoryRoot): void {
  // The toy/pilot drivers serve a real dashboard: build it when this
  // clone never has, or when sources newer than dist exist (same
  // freshness predicate as run.sh, shared package included).
  const dist = join(root, 'apps/dashboard/dist/index.html');
  const stale = !existsSync(dist) || [
    'apps/dashboard/src', 'packages/shared/src', 'apps/dashboard/index.html',
    'apps/dashboard/vite.config.ts', 'apps/dashboard/package.json', 'apps/dashboard/tsconfig.json',
  ].some((rel) => {
    const input = join(root, rel);
    if (!existsSync(input)) return false;
    const mtime = statSync(input).isDirectory() ? newestMtime(input) : statSync(input).mtimeMs;
    return mtime > statSync(dist).mtimeMs;
  });
  if (stale) {
    execFileSync('pnpm', ['dashboard:build'], { cwd: root, stdio: 'inherit' });
  }
}

export function toyBinPath(root: string = factoryRoot): string {
  const bin = join(root, 'scripts', 'toy-opencode.mjs');
  chmodSync(bin, 0o755);
  return bin;
}

export interface ServerHandle {
  proc: ChildProcess;
  log: () => string;
  stop: (signal?: NodeJS.Signals) => Promise<void>;
}

export function spawnFactoryServer(
  env: Record<string, string | undefined>,
  opts: { detached?: boolean } = {},
): ServerHandle {
  const proc = spawn(
    'pnpm',
    ['exec', 'tsx', join(factoryRoot, 'apps/backend/src/main.ts')],
    { cwd: factoryRoot, env, stdio: ['ignore', 'pipe', 'pipe'], detached: opts.detached ?? false },
  );
  let text = '';
  proc.stdout?.on('data', (chunk) => { text += chunk; });
  proc.stderr?.on('data', (chunk) => { text += chunk; });
  const signalGroup = (signal: NodeJS.Signals) => killProcessGroup(proc, signal);
  return {
    proc,
    log: () => text,
    stop: async (signal: NodeJS.Signals = 'SIGTERM') => {
      if (proc.exitCode !== null) return;
      signalGroup(signal);
      await Promise.race([
        new Promise((resolvePromise) => proc.once('exit', resolvePromise)),
        sleep(10_000),
      ]);
      if (proc.exitCode === null) {
        signalGroup('SIGKILL');
        await Promise.race([
          new Promise((resolvePromise) => proc.once('exit', resolvePromise)),
          sleep(5_000),
        ]);
      }
    },
  };
}

function fetchRoot(port: number): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: '/' }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolvePromise({ status: response.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    // Per-request timeout: a hung fetch must not bypass the caller's deadline.
    req.setTimeout(2_000, () => req.destroy(new Error('fetchRoot timed out')));
    req.end();
  });
}

export async function waitForServer(
  port: number,
  server: ServerHandle,
  accept: (status: number, body: string) => boolean,
  timeoutMs = 30_000,
): Promise<{ status: number; body: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.proc.exitCode !== null) {
      throw new Error(`server exited early (${server.proc.exitCode})\n${server.log().slice(-1500)}`);
    }
    try {
      const result = await fetchRoot(port);
      if (accept(result.status, result.body)) return result;
    } catch { /* not up yet */ }
    await sleep(400);
  }
  throw new Error(`server did not come up within ${timeoutMs / 1000}s\n${server.log().slice(-1500)}`);
}

export interface WsClient {
  call: <T>(method: string, params?: Record<string, unknown>) => Promise<T>;
  close: () => void;
}

interface WsResponse {
  kind?: string;
  id?: string;
  ok?: boolean;
  result?: unknown;
  error?: { message?: string };
  ts?: number;
}

export async function connectWsClient(port: number, timeoutMs = 20_000): Promise<WsClient> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise<void>((ready, reject) => {
    socket.once('open', ready);
    socket.once('error', reject);
  });
  const waiters = new Map<string, (value: never) => void>();
  let resolveHello: (() => void) | undefined;
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString()) as WsResponse;
    if (message.kind === 'ping') {
      socket.send(JSON.stringify({ kind: 'pong', ts: message.ts }));
      return;
    }
    if (message.kind === 'hello') {
      resolveHello?.();
      return;
    }
    if (message.kind === 'response' && message.id) {
      const waiter = waiters.get(message.id);
      if (waiter) {
        waiters.delete(message.id);
        waiter(message as never);
      }
      // A response with no waiter belongs to a timed-out call: drop it.
      // (Ids are monotonic and waiters register before send, so no
      // early-response cache is needed.)
    }
  });
  let sequence = 0;
  const call = async <T>(method: string, params: Record<string, unknown> = {}): Promise<T> => {
    const id = `r${sequence += 1}`;
    const pending = new Promise<never>((ready) => waiters.set(id, ready));
    socket.send(JSON.stringify({ kind: 'request', id, method, params }));
    const response = await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        setTimeout(() => {
          waiters.delete(id);
          reject(new Error(`${method}: no response within ${timeoutMs / 1000}s`));
        }, timeoutMs).unref();
      }),
    ]) as WsResponse;
    if (!response.ok) throw new Error(`${method}: ${response.error?.message ?? 'failed'}`);
    return response.result as T;
  };
  // Wait for the server's hello reply instead of a fixed sleep: the
  // server answers synchronously, and a blind 300ms races slow hosts.
  const helloSeen = new Promise<void>((ready) => { resolveHello = ready; });
  socket.send(JSON.stringify({ kind: 'hello', lastSeq: 0 }));
  await Promise.race([
    helloSeen,
    sleep(timeoutMs).then(() => {
      throw new Error(`WS hello not answered within ${timeoutMs / 1000}s`);
    }),
  ]);
  return { call, close: () => socket.close() };
}
