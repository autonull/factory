import type { Topic } from './enums';

export type WsServerMessage =
  | { kind: 'event'; seq: number; type: string; ts: number; projectId?: string; entityId?: string; payload: unknown }
  | { kind: 'hello'; serverSeq: number; protocol: 1 }
  | { kind: 'reply'; requestId: string; ok: true; result?: unknown }
  | { kind: 'reply'; requestId: string; ok: false; error: { code: string; message: string } }
  | { kind: 'resync'; snapshotUrl: string; reason: string }
  | { kind: 'ping'; ts: number };

export type WsClientMessage =
  | { kind: 'hello'; lastSeq?: number; token?: string }
  | { kind: 'subscribe'; topics?: Topic[]; projectId?: string; executionId?: string }
  | { kind: 'unsubscribe'; topics?: Topic[]; projectId?: string; executionId?: string }
  | { kind: 'command'; requestId: string; command: string; payload?: unknown }
  | { kind: 'pong'; ts: number };
