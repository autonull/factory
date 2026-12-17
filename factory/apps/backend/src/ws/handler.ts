import { asc, gt } from 'drizzle-orm';
import type { WebSocket } from 'ws';
import { ulid } from 'ulid';
import {
  errorMessage, PROJECT_TOPICS, type Topic, type WsClientMessage, type WsServerMessage,
} from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { eventLog } from '../events/log';
import { buildSnapshot } from '../system/snapshot';
import { wsHub, type Client } from './hub';
import { callMethod } from './methods';
import { log } from '../system/logger';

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

    const handleMessage = async (raw: unknown) => {
      let message: WsClientMessage;
      try {
        message = JSON.parse((raw as Buffer).toString()) as WsClientMessage;
      } catch {
        socket.close(1003, 'bad json');
        return;
      }

      switch (message.kind) {
        case 'hello': {
          send({
            kind: 'hello',
            serverSeq: eventLog.maxSeq(),
            protocol: 2,
            snapshot: buildSnapshot(),
          });
          if (Number.isInteger(message.lastSeq) && (message.lastSeq as number) >= 0) {
            await replay(socket, message.lastSeq as number);
          }
          break;
        }
        case 'request':
          try {
            const result = await callMethod(message.method, message.params);
            send({ kind: 'response', id: message.id, ok: true, result });
          } catch (error) {
            const code = (error as { code?: string }).code;
            send({
              kind: 'response',
              id: message.id,
              ok: false,
              error: { code: code ?? 'request_failed', message: errorMessage(error) },
            });
          }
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
        case 'pong':
          client.alive = true;
          break;
      }
    };

    // A malformed message (or a throwing snapshot/replay) must never become
    // an unhandled rejection that terminates the server. Messages are
    // serialized per client: a Resume sent while a Pause is still stopping
    // an execution must apply after it, not race ahead of it.
    let chain: Promise<void> = Promise.resolve();
    socket.on('message', (raw) => {
      chain = chain.then(() => handleMessage(raw)).catch((error) => {
        log.error('websocket message failed', { clientId: client.id, err: error });
        try {
          socket.close(1011, 'internal error');
        } catch {
          // Socket already gone.
        }
      });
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
      kind: 'snapshot',
      snapshot: buildSnapshot(),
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
