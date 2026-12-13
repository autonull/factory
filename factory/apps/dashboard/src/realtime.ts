import type { WsServerMessage } from '@factory/shared';

type EventMessage = Extract<WsServerMessage, { kind: 'event' }>;
type Status = 'connecting' | 'connected' | 'disconnected';

const eventListeners = new Set<(event: EventMessage) => void>();
const statusListeners = new Set<(status: Status) => void>();
const pending = new Map<string, {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: number;
}>();

let socket: WebSocket | null = null;
let lastSeq = 0;
let liveExecutionId: string | undefined;
let reconnectTimer: number | undefined;

function status(value: Status) {
  for (const listener of statusListeners) listener(value);
}

function resync() {
  window.dispatchEvent(new CustomEvent('factory:resync'));
}

function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  status('connecting');
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${protocol}//${location.host}/ws`);

  socket.onopen = () => {
    status('connected');
    socket?.send(JSON.stringify({ kind: 'hello', lastSeq }));
    socket?.send(JSON.stringify({
      kind: 'subscribe',
      topics: ['projects', 'executions', 'verification', 'models', 'interventions', 'system'],
    }));
  };

  socket.onmessage = (message) => {
    const parsed = JSON.parse(message.data) as WsServerMessage;
    switch (parsed.kind) {
      case 'event':
        if (parsed.seq <= lastSeq) return;
        if (parsed.seq !== lastSeq + 1) {
          resync();
          return;
        }
        lastSeq = parsed.seq;
        for (const listener of eventListeners) listener(parsed);
        break;
      case 'ping':
        socket?.send(JSON.stringify({ kind: 'pong', ts: parsed.ts }));
        break;
      case 'resync':
        resync();
        break;
      case 'reply': {
        const entry = pending.get(parsed.requestId);
        if (!entry) return;
        pending.delete(parsed.requestId);
        clearTimeout(entry.timer);
        if (parsed.ok) entry.resolve(parsed.result);
        else entry.reject(new Error(`${parsed.error.code}: ${parsed.error.message}`));
        break;
      }
      default:
        break;
    }
  };

  const disconnect = () => {
    status('disconnected');
    socket = null;
    clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, 1_500);
  };
  socket.onclose = disconnect;
  socket.onerror = () => socket?.close();
}

export const realtime = {
  connect,
  setLastSeq(seq: number) {
    if (seq > lastSeq) lastSeq = seq;
  },
  onEvent(listener: (event: EventMessage) => void) {
    eventListeners.add(listener);
    return () => eventListeners.delete(listener);
  },
  onStatus(listener: (status: Status) => void) {
    statusListeners.add(listener);
    return () => statusListeners.delete(listener);
  },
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
  command<T>(command: string, payload: unknown = {}): Promise<T> {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('websocket is not connected'));
    }
    const requestId = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pending.delete(requestId);
        reject(new Error('command timed out'));
      }, 15_000);
      pending.set(requestId, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });
      socket?.send(JSON.stringify({ kind: 'command', requestId, command, payload }));
    });
  },
};
