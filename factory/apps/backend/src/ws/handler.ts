import { asc, gt } from 'drizzle-orm';
import type { WebSocket } from 'ws';
import { ulid } from 'ulid';
import {
  PROJECT_TOPICS, type Topic, type WsClientMessage, type WsServerMessage,
} from '@factory/shared';
import { env } from '../config';
import { db } from '../db/client';
import * as t from '../db/schema';
import { eventLog } from '../events/log';
import { executeCommand } from './commands';
import { wsHub, type Client } from './hub';

const topics = new Set<string>(PROJECT_TOPICS);

export function createWsHandler() {
  return (socket: WebSocket) => {
    const client: Client = {
      id: ulid(),
      socket,
      topics: new Set(PROJECT_TOPICS),
      alive: true,
    };
    wsHub.add(client);

    const send = (message: WsServerMessage) => {
      if (socket.readyState === 1) socket.send(JSON.stringify(message));
    };

    socket.on('message', async (raw) => {
      let message: WsClientMessage;
      try {
        message = JSON.parse(raw.toString()) as WsClientMessage;
      } catch {
        socket.close(1003, 'bad json');
        return;
      }

      switch (message.kind) {
        case 'hello':
          if (env.WS_TOKEN && message.token !== env.WS_TOKEN) {
            socket.close(1008, 'unauthorized');
            return;
          }
          send({ kind: 'hello', serverSeq: eventLog.maxSeq(), protocol: 1 });
          if (message.lastSeq != null) await replay(socket, message.lastSeq);
          break;
        case 'subscribe':
          for (const topic of message.topics ?? []) {
            if (topics.has(topic)) client.topics.add(topic as Topic);
          }
          if (message.projectId) client.projectId = message.projectId;
          if (message.executionId) client.executionId = message.executionId;
          break;
        case 'unsubscribe':
          for (const topic of message.topics ?? []) client.topics.delete(topic as Topic);
          if (message.projectId && message.projectId === client.projectId) {
            client.projectId = undefined;
          }
          if (message.executionId && message.executionId === client.executionId) {
            client.executionId = undefined;
          }
          break;
        case 'command':
          try {
            const result = await executeCommand(message.command, message.payload ?? {});
            send({ kind: 'reply', requestId: message.requestId, ok: true, result });
          } catch (error) {
            const failure = error as Error & { code?: string };
            send({
              kind: 'reply',
              requestId: message.requestId,
              ok: false,
              error: { code: failure.code ?? 'command_failed', message: failure.message },
            });
          }
          break;
        case 'pong':
          client.alive = true;
          break;
      }
    });

    socket.on('pong', () => {
      client.alive = true;
    });
    socket.on('close', () => wsHub.remove(client.id));
    socket.on('error', () => wsHub.remove(client.id));
  };
}

async function replay(socket: WebSocket, lastSeq: number) {
  const rows = db.select().from(t.events)
    .where(gt(t.events.id, lastSeq))
    .orderBy(asc(t.events.id))
    .limit(1001)
    .all();
  if (rows.length > 1000) {
    socket.send(JSON.stringify({
      kind: 'resync',
      snapshotUrl: '/api/v1/snapshot',
      reason: 'backlog',
    }));
    return;
  }
  for (const event of rows) {
    socket.send(JSON.stringify({
      kind: 'event',
      seq: event.id,
      type: event.type,
      ts: event.ts?.getTime() ?? Date.now(),
      projectId: event.projectId ?? undefined,
      entityId: event.executionId ?? undefined,
      payload: event.payload,
    }));
  }
}
