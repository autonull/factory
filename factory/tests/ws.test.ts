import { afterEach, describe, expect, it } from 'vitest';
import type { WsServerMessage } from '@factory/shared';
import { createRepo, loadModules, testDbPath, waitFor, type Harness } from './harness';

process.env.DB_PATH = testDbPath();

// Teardown on the failure path too (egress.test.ts pattern): a failed
// expect must not leak the Fastify app into the next test in the file.
const closers: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (closers.length > 0) await closers.pop()?.();
});

type Hello = Extract<WsServerMessage, { kind: 'hello' }>;
type Response = Extract<WsServerMessage, { kind: 'response' }>;

async function message<T extends WsServerMessage>(
  messages: WsServerMessage[],
  predicate: (message: WsServerMessage) => boolean,
): Promise<T> {
  return waitFor(() => messages.find(predicate)) as Promise<T>;
}

type App = Awaited<ReturnType<Harness['buildServer']>>;
/** Connect a message-collecting WS client; hello/request await their responses. */
async function connectWs(app: App) {
  const socket = await app.injectWS('/ws');
  const messages: WsServerMessage[] = [];
  socket.on('message', (raw) => {
    messages.push(JSON.parse(raw.toString()) as WsServerMessage);
  });
  return {
    messages,
    async hello(lastSeq: unknown = 0) {
      socket.send(JSON.stringify({ kind: 'hello', lastSeq }));
      return message<Hello>(messages, (entry) => entry.kind === 'hello');
    },
    async request(id: string, method: string, params?: unknown) {
      socket.send(JSON.stringify({ kind: 'request', id, method, params }));
      return message<Response>(messages, (entry) => entry.kind === 'response' && entry.id === id);
    },
    close: () => socket.close(),
  };
}

describe('websocket control plane', () => {
  it('serves a snapshot, registers a project, and returns a fresh snapshot', async () => {
    const harness = await loadModules();
    const app = await harness.buildServer();
    closers.push(() => app.close());
    await app.ready();

    const ws = await connectWs(app);
    closers.push(() => ws.close());
    const hello = await ws.hello();
    expect(hello.protocol).toBe(2);
    expect(hello.snapshot.projects).toEqual([]);

    const repo = createRepo({ 'TODO.md': '# Turn\n- [ ] do\n' });
    const registered = await ws.request('register', 'project.register', { repoPath: repo });
    if (!registered.ok) throw new Error(registered.error.message);

    const fresh = await ws.request('snapshot', 'snapshot.get');
    if (!fresh.ok) throw new Error(fresh.error.message);
    const snapshot = fresh.result as { projects: Array<{ id: string }> };
    expect(snapshot.projects).toHaveLength(1);

    ws.close();
  }, 15_000);

  it('emits system.paused/system.resumed events so other dashboards refresh', async () => {
    const harness = await loadModules();
    const broadcast: WsServerMessage[] = [];
    harness.setBroadcaster((message) => broadcast.push(message));

    const paused = await harness.methods.callMethod('system.pause', {}) as { paused: boolean };
    expect(paused.paused).toBe(true);
    const resumed = await harness.methods.callMethod('system.resume', {}) as { paused: boolean };
    expect(resumed.paused).toBe(false);

    const types = broadcast
      .filter((entry) => entry.kind === 'event')
      .map((entry) => entry.type);
    expect(types).toContain('system.paused');
    expect(types).toContain('system.resumed');
  }, 15_000);

  it('survives a malformed hello instead of crashing the server', async () => {
    const harness = await loadModules();
    const app = await harness.buildServer();
    closers.push(() => app.close());
    await app.ready();

    const ws = await connectWs(app);
    closers.push(() => ws.close());
    const hello = await ws.hello('bogus');
    expect(hello.protocol).toBe(2);
    const after = await ws.request('after', 'snapshot.get');
    expect(after.ok).toBe(true);
    ws.close();
  }, 15_000);

  it('emits snapshot.changed for silent mutations, without duplicating evented ones', async () => {
    const harness = await loadModules();
    const broadcast: WsServerMessage[] = [];
    harness.setBroadcaster((message) => broadcast.push(message));
    const types = () => broadcast
      .filter((entry) => entry.kind === 'event')
      .map((entry) => entry.type);
    const changed = () => types().filter((type) => type === 'snapshot.changed').length;

    // provider.add appends no event of its own: other dashboards would
    // never refresh without the fallback (B4 class, generalized).
    await harness.methods.callMethod('provider.add', { name: 'snapshot-changed-test' });
    expect(types()).toContain('snapshot.changed');
    const afterAdd = changed();

    // Read-only methods stay silent.
    await harness.methods.callMethod('snapshot.get', {});
    expect(changed()).toBe(afterAdd);

    // system.pause already appends system.paused: no duplicate fallback.
    await harness.methods.callMethod('system.pause', {});
    expect(types()).toContain('system.paused');
    expect(changed()).toBe(afterAdd);
    await harness.methods.callMethod('system.resume', {});
  }, 15_000);
});
