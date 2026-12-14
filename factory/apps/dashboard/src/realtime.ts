import type { Snapshot, WsClientMessage, WsServerMessage } from '@factory/shared';
import { useFactoryStore } from './store';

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

function store() {
  return useFactoryStore.getState();
}

function send(message: WsClientMessage) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new Error('websocket is not connected');
  }
  socket.send(JSON.stringify(message));
}

function applySnapshot(snapshot: Snapshot) {
  lastSeq = snapshot.seq;
  store().setSnapshot(snapshot);
}

function scheduleSnapshot() {
  clearTimeout(snapshotTimer);
  snapshotTimer = window.setTimeout(() => {
    void refresh().catch((error: Error) => store().setError(error.message));
  }, 120);
}

function authToken(): string {
  const query = new URLSearchParams(location.search).get('token');
  if (query) localStorage.setItem('factory.token', query);
  return query ?? localStorage.getItem('factory.token') ?? '';
}

function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  store().setConnection('connecting');
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = authToken();
  socket = new WebSocket(
    `${protocol}//${location.host}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`,
  );

  socket.onopen = () => {
    send({ kind: 'hello', lastSeq });
    if (liveExecutionId) send({ kind: 'subscribe', executionId: liveExecutionId });
  };

  socket.onmessage = (message) => {
    const parsed = JSON.parse(message.data) as WsServerMessage;
    switch (parsed.kind) {
      case 'hello':
        applySnapshot(parsed.snapshot);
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
          if (chunk && parsed.entityId) store().appendOutput(parsed.entityId, chunk);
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
    store().setConnection('disconnected');
    clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, 1_500);
  };
  socket.onerror = () => socket?.close();
}

let requestCounter = 0;

export function call<T>(method: string, params: unknown = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      reject(new Error('websocket is not connected'));
      return;
    }
    // crypto.randomUUID is unavailable in non-secure contexts (plain HTTP
    // on a LAN address); request ids only need local uniqueness.
    requestCounter += 1;
    const id = `${Date.now()}-${requestCounter}-${Math.random().toString(36).slice(2)}`;
    const timer = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error(`request timed out: ${method}`));
    }, 15_000);
    pending.set(id, {
      resolve: (value) => resolve(value as T),
      reject,
      timer,
    });
    socket.send(JSON.stringify({ kind: 'request', id, method, params }));
  });
}

export async function refresh() {
  const snapshot = await call<Snapshot>('snapshot.get');
  applySnapshot(snapshot);
  return snapshot;
}

export const realtime = {
  connect,
  call,
  refresh,
  subscribeExecution(executionId?: string) {
    if (executionId === liveExecutionId) return;
    if (socket?.readyState === WebSocket.OPEN) {
      if (liveExecutionId) {
        socket.send(JSON.stringify({ kind: 'unsubscribe', executionId: liveExecutionId }));
      }
      if (executionId) {
        socket.send(JSON.stringify({ kind: 'subscribe', executionId }));
      }
    }
    liveExecutionId = executionId;
  },
};
