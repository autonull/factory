import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { Topic, WsServerMessage } from '@factory/shared';
import { wsHub, type Client } from '../apps/backend/src/ws/hub';

interface FakeSocket {
  readyState: number;
  bufferedAmount: number;
  sent: string[];
  closed?: { code: number; reason: string };
  send: (data: string) => void;
  close: (code: number, reason: string) => void;
}

function client(id: string, bufferedAmount: number): { client: Client; socket: FakeSocket } {
  const socket: FakeSocket = {
    readyState: WebSocket.OPEN,
    bufferedAmount,
    sent: [],
    send(data: string) {
      this.sent.push(data);
    },
    close(code: number, reason: string) {
      this.closed = { code, reason };
    },
  };
  return {
    client: {
      id,
      socket: socket as unknown as WebSocket,
      topics: new Set(['executions', 'system'] as Topic[]),
      executionId: 'exec-1',
      alive: true,
    },
    socket,
  };
}

function output(): WsServerMessage {
  return {
    kind: 'event',
    seq: 1,
    type: 'execution.output',
    ts: Date.now(),
    projectId: 'p1',
    entityId: 'exec-1',
    payload: { chunk: 'x' },
  };
}

describe('ws backpressure', () => {
  it('drops output above 2 MB and closes clients above 8 MB', () => {
    const slow = client('slow-output', 3_000_000);
    const stuck = client('stuck', 9_000_000);
    const fast = client('fast', 0);
    wsHub.add(slow.client);
    wsHub.add(stuck.client);
    wsHub.add(fast.client);

    wsHub.broadcast(output());

    expect(slow.socket.sent).toHaveLength(0);
    expect(fast.socket.sent).toHaveLength(1);
    expect(stuck.socket.closed).toEqual({ code: 1009, reason: 'backpressure' });
    expect(wsHub.size()).toBe(2);

    wsHub.remove(slow.client.id);
    wsHub.remove(fast.client.id);
  });
});
