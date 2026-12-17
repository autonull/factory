import type { Snapshot, WsClientMessage, WsServerMessage } from '@factory/shared';
import { useFactoryStore } from './store';
import { readLocal, writeLocal } from './storage';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: number;
}

let socket: WebSocket | null = null;
let reconnectTimer: number | undefined;
let snapshotTimer: number | undefined;
let lastSeq = 0;
let liveExecutionId: string | undefined;
const pending = new Map<string, Pending>();

// Batch streamed chunks into one store update per flush window instead of
// re-rendering the whole terminal buffer per 250ms server event (and far
// more often when the server coalescer flushes several executions).
const outputChunks = new Map<string, string[]>();
let outputFlushTimer: number | undefined;

function flushOutputChunks() {
  outputFlushTimer = undefined;
  for (const [executionId, chunks] of outputChunks) {
    store().appendOutput(executionId, chunks.join(''));
  }
  outputChunks.clear();
}

function queueOutputChunk(executionId: string, chunk: string) {
  const existing = outputChunks.get(executionId);
  if (existing) existing.push(chunk);
  else outputChunks.set(executionId, [chunk]);
  if (outputFlushTimer === undefined) {
    outputFlushTimer = window.setTimeout(flushOutputChunks, 75);
  }
}

function store() {
  return useFactoryStore.getState();
}

function send(message: WsClientMessage) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new Error('websocket is not connected');
  }
  socket.send(JSON.stringify(message));
}

export function applySnapshot(snapshot: Snapshot, force = false): boolean {
  // A snapshot built before newer events were applied must not regress
  // state: events at/below lastSeq are dropped, so a regressed snapshot
  // would sit stale until some later event triggered a refetch (B4
  // caveat). Reconnect passes force: the hello snapshot is authoritative
  // even when the server DB was restored to an older backup (lower seq).
  if (!force && snapshot.seq < lastSeq) return false;
  lastSeq = snapshot.seq;
  store().setError(undefined);
  store().setSnapshot(snapshot);
  return true;
}

function scheduleSnapshot() {
  clearTimeout(snapshotTimer);
  snapshotTimer = window.setTimeout(() => {
    void refresh().catch((error: Error) => store().setError(error.message));
  }, 120);
}

function authToken(): string {
  const query = new URLSearchParams(location.search).get('token');
  if (query) {
    writeLocal('factory.token', query);
    // Don't leave the credential in the address bar / browser history.
    const url = new URL(location.href);
    url.searchParams.delete('token');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }
  return query ?? readLocal('factory.token') ?? '';
}

let lastInboundAt = 0;
let reconnectAttempts = 0;
let watchdogTimer: number | undefined;

function startWatchdog() {
  if (watchdogTimer !== undefined) return;
  watchdogTimer = window.setInterval(() => {
    // The server pings every 30s. Silence far beyond that means a
    // half-open socket (laptop slept, network dropped): the browser
    // still reports OPEN, so force-close to trigger reconnect instead
    // of showing hours-old state as "connected".
    if (socket && socket.readyState === WebSocket.OPEN
      && lastInboundAt > 0 && Date.now() - lastInboundAt > 90_000) {
      socket.close();
    }
  }, 10_000);
}

function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  startWatchdog();
  store().setConnection('connecting');
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = authToken();
  socket = new WebSocket(
    `${protocol}//${location.host}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`,
  );

  socket.onopen = () => {
    lastInboundAt = Date.now();
    send({ kind: 'hello', lastSeq });
    if (liveExecutionId) send({ kind: 'subscribe', executionId: liveExecutionId });
  };

  socket.onmessage = (message) => {
    lastInboundAt = Date.now();
    const parsed = JSON.parse(message.data) as WsServerMessage;
    switch (parsed.kind) {
      case 'hello':
        reconnectAttempts = 0;
        store().setAuthFailed(false);
        applySnapshot(parsed.snapshot, true);
        store().setConnection('connected');
        break;
      case 'snapshot':
        applySnapshot(parsed.snapshot);
        store().setConnection('connected');
        break;
      case 'event':
        if (parsed.seq <= lastSeq) return;
        if (parsed.seq !== lastSeq + 1) {
          scheduleSnapshot();
          return;
        }
        lastSeq = parsed.seq;
        if (parsed.type === 'execution.output') {
          const chunk = (parsed.payload as { chunk?: string } | null)?.chunk;
          if (chunk && parsed.entityId) queueOutputChunk(parsed.entityId, chunk);
        } else {
          scheduleSnapshot();
        }
        break;
      case 'ping':
        send({ kind: 'pong', ts: parsed.ts });
        break;
      case 'response': {
        const entry = pending.get(parsed.id);
        if (!entry) return;
        pending.delete(parsed.id);
        clearTimeout(entry.timer);
        if (parsed.ok) entry.resolve(parsed.result);
        else entry.reject(new Error(`${parsed.error.code}: ${parsed.error.message}`));
        break;
      }
    }
  };

  socket.onclose = () => {
    socket = null;
    // Buffered chunks for the dead socket are dropped; the lane refetches
    // execution.output on reconnect (its effect keys on connection).
    outputChunks.clear();
    if (outputFlushTimer !== undefined) {
      window.clearTimeout(outputFlushTimer);
      outputFlushTimer = undefined;
    }
    store().setConnection('disconnected');
    // Fail fast instead of hanging to the 15s timeout: the server may have
    // applied these mutations before the drop, so say so explicitly.
    const lost = new Error(
      'connection lost — the action may have applied; check the result before retrying',
    );
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(lost);
    }
    pending.clear();
    // Repeated failures without ever reaching hello usually mean a
    // rotated/stale saved token: surface a recovery action instead of
    // looping "Connecting…" forever. Back off so an overnight tab does
    // not hammer a down server every 1.5s.
    reconnectAttempts += 1;
    if (reconnectAttempts >= 4) store().setAuthFailed(true);
    const delay = Math.min(1_500 * 2 ** Math.min(reconnectAttempts - 1, 4), 30_000);
    clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, delay);
  };
  socket.onerror = () => socket?.close();
}

// Allow manual reconnect trigger from the banner button
if (typeof window !== 'undefined') {
  window.addEventListener('factory:reconnect', () => {
    if (socket?.readyState === WebSocket.OPEN) return;
    reconnectAttempts = 0;
    store().setAuthFailed(false);
    clearTimeout(reconnectTimer);
    connect();
  });
}

let requestCounter = 0;

const DEFAULT_CALL_TIMEOUT_MS = 30_000;
// Some operations legitimately outlast the default budget: snapshot.get
// can wait behind another client's synchronous git call (30s server-side
// per command) — the same applies to the git-read calls below and to a
// preflight re-run (two 5s spawns plus per-project git checks) —
// registration/inspect run several git inspections, model discovery /
// provider probe wait on an async-spawned `opencode models` (15s
// server-side cap, queued behind any server stall), and backup /
// stop-all are sequential. A false client timeout invites a duplicate
// retry of an operation that may already have applied.
const LONG_CALL_TIMEOUTS: Record<string, number> = {
  'snapshot.get': 60_000,
  'system.preflight': 60_000,
  'project.git': 60_000,
  'project.commits': 60_000,
  'provider.probe': 60_000,
  'model.discover': 60_000,
  'project.register': 120_000,
  'project.inspect': 120_000,
  'system.backup': 120_000,
  'system.stopExecutions': 120_000,
};

export function callTimeoutMs(method: string): number {
  return LONG_CALL_TIMEOUTS[method] ?? DEFAULT_CALL_TIMEOUT_MS;
}

export function call<T>(method: string, params: unknown = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // crypto.randomUUID is unavailable in non-secure contexts (plain HTTP
    // on a LAN address); request ids only need local uniqueness.
    requestCounter += 1;
    const id = `${Date.now()}-${requestCounter}-${Math.random().toString(36).slice(2)}`;
    const timer = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error(
        `request timed out: ${method} after ${Math.round(callTimeoutMs(method) / 1000)}s `
        + '(it may have applied — check before retrying)',
      ));
    }, callTimeoutMs(method));
    pending.set(id, {
      resolve: (value) => resolve(value as T),
      reject,
      timer,
    });
    try {
      send({ kind: 'request', id, method, params });
    } catch (failure) {
      clearTimeout(timer);
      pending.delete(id);
      reject(failure instanceof Error ? failure : new Error(String(failure)));
    }
  });
}

let refreshInFlight: Promise<Snapshot> | undefined;
let staleRefreshes = 0;

// Coalesce overlapping refreshes (scheduled on events + after actions):
// one snapshot.get in flight at a time per client. If events advanced
// lastSeq past the in-flight snapshot while it was outstanding, the
// seq guard in applySnapshot ignores it and we fetch the trailing
// state — bounded, so a server DB restored behind our seq cannot loop
// here (the hello snapshot on reconnect resyncs that case).
export function refresh(): Promise<Snapshot> {
  refreshInFlight ??= (async () => {
    try {
      const snapshot = await call<Snapshot>('snapshot.get');
      if (applySnapshot(snapshot)) {
        staleRefreshes = 0;
      } else if (staleRefreshes < 3) {
        staleRefreshes += 1;
        scheduleSnapshot();
      } else {
        staleRefreshes = 0;
        applySnapshot(snapshot, true);
      }
      return snapshot;
    } finally {
      refreshInFlight = undefined;
    }
  })();
  return refreshInFlight;
}

export const realtime = {
  connect,
  refresh,
  subscribeExecution(executionId?: string) {
    if (executionId === liveExecutionId) return;
    if (socket?.readyState === WebSocket.OPEN) {
      try {
        if (liveExecutionId) send({ kind: 'unsubscribe', executionId: liveExecutionId });
        if (executionId) send({ kind: 'subscribe', executionId });
      } catch { /* socket dropped mid-call; reconnect resubscribes */ }
    }
    liveExecutionId = executionId;
  },
};
