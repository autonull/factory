import { WebSocket } from 'ws';
import type { Topic, WsServerMessage } from '@factory/shared';

export interface Client {
  id: string;
  socket: WebSocket;
  topics: Set<Topic>;
  projectId?: string;
  executionId?: string;
  alive: boolean;
}

const clients = new Map<string, Client>();
let heartbeat: NodeJS.Timeout | undefined;

export const wsHub = {
  add(client: Client) {
    clients.set(client.id, client);
  },
  remove(id: string) {
    clients.delete(id);
  },
  size() {
    return clients.size;
  },
  broadcast(message: WsServerMessage) {
    const data = JSON.stringify(message);
    for (const client of clients.values()) {
      if (!interested(client, message)) continue;
      if (client.socket.readyState !== WebSocket.OPEN) continue;
      if (client.socket.bufferedAmount > 8_000_000) {
        client.socket.close(1009, 'backpressure');
        clients.delete(client.id);
        continue;
      }
      if (message.kind === 'event' && message.type === 'execution.output'
          && client.socket.bufferedAmount > 2_000_000) {
        continue;
      }
      client.socket.send(data);
    }
  },
};

export function startHeartbeat() {
  if (heartbeat) return;
  heartbeat = setInterval(() => {
    for (const client of clients.values()) {
      if (!client.alive) {
        client.socket.terminate();
        clients.delete(client.id);
        continue;
      }
      client.alive = false;
      if (client.socket.readyState === WebSocket.OPEN) {
        client.socket.send(JSON.stringify({ kind: 'ping', ts: Date.now() }));
      }
    }
  }, 30_000);
  heartbeat.unref();
}

function interested(client: Client, message: WsServerMessage): boolean {
  if (message.kind !== 'event') return true;
  if (message.projectId && client.projectId && client.projectId !== message.projectId) return false;
  if (message.type === 'execution.output') return client.executionId === message.entityId;
  return client.topics.has(topicOf(message.type));
}

function topicOf(type: string): Topic {
  if (type.startsWith('project.') || type.startsWith('turn.')) return 'projects';
  if (type.startsWith('execution.')) return 'executions';
  if (type.startsWith('verification.')) return 'verification';
  if (type.startsWith('model.') || type.startsWith('provider.')) return 'models';
  if (type.startsWith('intervention.')) return 'interventions';
  return 'system';
}
