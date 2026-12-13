import type { Topic } from './enums';
import type { Snapshot } from './types';

export type WsServerMessage =
  | { kind: 'hello'; serverSeq: number; protocol: 2; snapshot: Snapshot }
  | { kind: 'snapshot'; snapshot: Snapshot; reason?: string }
  | { kind: 'event'; seq: number; type: string; ts: number; projectId?: string; entityId?: string; payload: unknown }
  | { kind: 'response'; id: string; ok: true; result?: unknown }
  | { kind: 'response'; id: string; ok: false; error: { code: string; message: string } }
  | { kind: 'ping'; ts: number };

export type WsClientMessage =
  | { kind: 'hello'; lastSeq?: number }
  | { kind: 'request'; id: string; method: string; params?: unknown }
  | { kind: 'subscribe'; topics?: Topic[]; projectId?: string; executionId?: string }
  | { kind: 'unsubscribe'; topics?: Topic[]; projectId?: string; executionId?: string }
  | { kind: 'pong'; ts: number };
