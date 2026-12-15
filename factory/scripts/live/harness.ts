// Shared scaffolding for the manual live-check rigs in this directory.
//
// Each rig boots a throwaway factory server (temp DB + temp git repos +
// scripted opencode stand-in), drives the real dashboard in headless
// Chromium, and asserts on DOM/WS state. These are manual scripts, not
// vitest and not CI (see `./README.md`): run one with
// `pnpm exec tsx scripts/live/verify-*.ts` from `factory/` after
// `pnpm dashboard:build`. Assertions stay loose/behavior-level by design
// (TODO.factory.6 §1).
//
// Typed surface (`.7` P1-11): server messages and snapshot results use
// the shared `@factory/shared` contract types; `call<T>` is generic over
// the result (mirrors `scripts/harness.ts`). Method names stay `string`
// per the shared contract — the backend handler map is not exported as
// a literal-keyed type, so a name union would duplicate the list here
// and drift itself.
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import WebSocket from 'ws';
import type { Snapshot, WsServerMessage } from '@factory/shared';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROMIUM = process.env.FACTORY_LIVE_CHROMIUM ?? '/usr/bin/chromium';

// Standard project config for toy rigs: no verification/review gates, the
// agent commits itself, a few continuations.
export const TOY_CFG = {
  verificationPolicy: 'none',
  reviewPolicy: 'disabled',
  gitPolicy: 'opencode_managed',
  maxContinuations: 3,
};

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

export interface Checker {
  check: (name: string, ok: boolean, detail?: unknown) => void;
  results: CheckResult[];
  finish: () => number;
}

function makeChecker(): Checker {
  const results: CheckResult[] = [];
  const check: Checker['check'] = (name, ok, detail = '') => {
    results.push({ name, ok, detail: String(detail) });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail === '' ? '' : String(detail)}`);
  };
  const finish = () => {
    const failed = results.filter((r) => !r.ok);
    console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed`);
    return failed.length;
  };
  return { check, results, finish };
}

function mkScratch(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

// A committed toy repo (TODO.md + README.md), optionally left with N
// untracked dirty files after the commit.
export function makeRepo(
  scratch: string,
  name: string,
  { dirtyCount = 0, email = 'live@factory.test' }: { dirtyCount?: number; email?: string } = {},
): string {
  const repo = join(scratch, name);
  mkdirSync(repo, { recursive: true });
  const git = (a: string[]) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
  git(['init', '--quiet', '-b', 'main']);
  git(['config', 'user.email', email]);
  git(['config', 'user.name', 'Live Rig']);
  writeFileSync(join(repo, 'TODO.md'), '# plan\n- [ ] slice\n');
  writeFileSync(join(repo, 'README.md'), `# ${name}\n`);
  git(['add', '-A']);
  git(['commit', '--quiet', '-m', 'live: initial']);
  for (let i = 1; i <= dirtyCount; i += 1) {
    writeFileSync(join(repo, `dirty-${String(i).padStart(2, '0')}.txt`), `dirty ${i}\n`);
  }
  return repo;
}

// Scripted opencode stand-ins. `hang` never emits and never exits (silent
// running lane / slot-wait states); `toy` is the repo's own toy agent.
function hangBin(scratch: string): string {
  const path = join(scratch, 'hang-opencode.mjs');
  writeFileSync(path, '#!/usr/bin/env node\nsetTimeout(() => {}, 120_000);\n');
  chmodSync(path, 0o755);
  return path;
}

function toyBin(scratch: string): string {
  const path = join(scratch, 'toy-opencode.mjs');
  copyFileSync(join(ROOT, 'scripts/toy-opencode.mjs'), path);
  chmodSync(path, 0o755);
  return path;
}

function freePort(): Promise<number> {
  return new Promise((ready, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ready(p)); });
    s.on('error', reject);
  });
}

export interface Boot {
  port: number;
  call: <T>(method: string, params?: Record<string, unknown>) => Promise<T>;
  snapshot: () => Promise<Snapshot>;
  poll: <T>(label: string, fn: () => Promise<T | null | undefined>, ms?: number) => Promise<T>;
  stop: () => Promise<void>;
  close: () => void;
  logTail: (n?: number) => string;
}

// Boot a disposable server and connect a WS method caller to it.
async function bootServer({ scratch, bin, extraEnv = {} }: {
  scratch: string;
  bin: string;
  extraEnv?: Record<string, string>;
}): Promise<Boot> {
  const port = await freePort();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DB_PATH: join(scratch, 'factory.db'),
    BACKUP_DIR: join(scratch, 'backups'),
    PORT: String(port),
    HOST: '127.0.0.1',
    FACTORY_TOKEN: '',
    START_PAUSED: 'true',
    DISABLE_PORTFOLIO_SYNC: 'true',
    OPENCODE_BIN: bin,
    FACTORY_MODELS: 'toy/toy-model',
    ...extraEnv,
  };
  const server = spawn('pnpm', ['exec', 'tsx', join(ROOT, 'apps/backend/src/main.ts')], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  });
  let serverLog = '';
  server.stdout?.on('data', (d: Buffer) => { serverLog += d.toString(); });
  server.stderr?.on('data', (d: Buffer) => { serverLog += d.toString(); });
  // Group signals (detached spawn): SIGINT to the pnpm wrapper alone
  // can orphan the tsx child; escalate to a group SIGKILL and await
  // the actual exit, mirroring scripts/harness.ts stop().
  const killGroup = (signal: NodeJS.Signals) => {
    try { if (server.pid) process.kill(-server.pid, signal); else server.kill(signal); }
    catch { server.kill(signal); }
  };
  const waitExit = (ms: number) => Promise.race([
    new Promise((r) => server.once('exit', r)),
    new Promise((r) => setTimeout(r, ms)),
  ]);
  const stop = async () => {
    if (server.exitCode !== null) return;
    killGroup('SIGINT');
    await waitExit(10_000);
    if (server.exitCode !== null) return;
    killGroup('SIGKILL');
    await waitExit(5_000);
  };
  const logTail = (n = 2500) => serverLog.slice(-n);

  try {
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2_000) });
        if (r.status === 200) break;
      } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((ready, reject) => { socket.once('open', ready); socket.once('error', reject); });
    type WsResponseMessage = Extract<WsServerMessage, { kind: 'response' }>;
    const waiters = new Map<string, (value: WsResponseMessage) => void>();
    let resolveHello: (() => void) | undefined;
    let seq = 0;
    socket.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as WsServerMessage;
      if (m.kind === 'ping') { socket.send(JSON.stringify({ kind: 'pong', ts: m.ts })); return; }
      if (m.kind === 'hello') { resolveHello?.(); return; }
      if (m.kind === 'response' && m.id) {
        const w = waiters.get(m.id);
        if (w) { waiters.delete(m.id); w(m); }
        // No waiter: a timed-out call's late response — drop it (ids
        // are monotonic, waiters register before send, no cache needed).
      }
    });
    const call: Boot['call'] = async (method, params = {}) => {
      const id = `r${seq += 1}`;
      const pending = new Promise<WsResponseMessage>((res) => waiters.set(id, res));
      socket.send(JSON.stringify({ kind: 'request', id, method, params }));
      const r = await Promise.race([
        pending,
        new Promise<never>((_, rej) => setTimeout(() => {
          waiters.delete(id);
          rej(new Error(`${method} timeout`));
        }, 15_000).unref()),
      ]);
      if (!r.ok) throw new Error(`${method}: ${r.error?.message ?? 'failed'}`);
      return r.result as never;
    };
    // Wait for the server's hello reply instead of a fixed sleep.
    const helloSeen = new Promise<void>((ready) => { resolveHello = ready; });
    socket.send(JSON.stringify({ kind: 'hello', lastSeq: 0 }));
    await Promise.race([
      helloSeen,
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('WS hello not answered within 15s')), 15_000).unref()),
    ]);
    const snapshot = () => call<Snapshot>('snapshot.get');
    const poll: Boot['poll'] = async (label, fn, ms = 60_000) => {
      const t0 = Date.now();
      let last: unknown;
      while (Date.now() < t0 + ms) {
        last = await fn();
        if (last) return last as never;
        await new Promise((r) => setTimeout(r, 400));
      }
      throw new Error(`poll timeout: ${label}`);
    };
    return { port, call, snapshot, poll, stop, close: () => socket.close(), logTail };
  } catch (e) {
    await stop();
    throw e;
  }
}

export interface RigContext {
  scratch: string;
  boot: Boot;
  check: Checker['check'];
  newPage: (tag?: string) => Promise<Page>;
  gotoHash: (page: Page, hash: string) => Promise<void>;
  waitText: (page: Page, text: string, timeout?: number) => Promise<void>;
}

// One-shot rig runner: scratch dir + scripted bin + booted server +
// headless browser, then `body({ scratch, boot, check, newPage,
// pageErrors })`. Any throw prints the server log tail and counts as a
// failed check; browser/server always close; exits 0/1 by check results.
// `newPage(tag?)` records pageerrors, prefixed with `tag:` when given.
export async function rig(
  { prefix, bin = 'toy', extraEnv }: { prefix?: string; bin?: 'toy' | 'hang'; extraEnv?: Record<string, string> },
  body: (ctx: RigContext) => Promise<void>,
): Promise<void> {
  const { check, results, finish } = makeChecker();
  const scratch = mkScratch(prefix ?? 'factory-live-');
  const boot = await bootServer({
    scratch,
    bin: bin === 'hang' ? hangBin(scratch) : toyBin(scratch),
    extraEnv,
  });
  const pageErrors: string[] = [];
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      executablePath: CHROMIUM,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const newPage = async (tag?: string): Promise<Page> => {
      const page = await browser!.newPage();
      page.on('pageerror', (e) => pageErrors.push(
        `${tag ? `${tag}: ` : ''}${String(e).slice(0, 200)}`,
      ));
      return page;
    };
    const gotoHash = async (page: Page, hash: string) => {
      await page.goto(`http://127.0.0.1:${boot.port}/#${hash}`, { waitUntil: 'domcontentloaded' });
    };
    const waitText = async (page: Page, text: string, timeout = 20_000) => {
      await page.waitForFunction((t) => document.body.innerText.includes(t), text, { timeout });
    };
    await body({ scratch, boot, check, newPage, gotoHash, waitText });
  } catch (e) {
    console.log('ERROR', e instanceof Error ? (e.stack ?? e.message) : e);
    console.log('SERVER LOG TAIL\n', boot.logTail());
    results.push({ name: 'script completed', ok: false, detail: String(e instanceof Error ? e.message : e) });
  } finally {
    await browser?.close().catch(() => {});
    boot.close();
    await boot.stop();
  }
  check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
  process.exit(finish() ? 1 : 0);
}
