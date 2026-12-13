import { sql } from 'drizzle-orm';
import type { EventLevel } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';

type Broadcast = (message: {
  kind: 'event';
  seq: number;
  type: string;
  ts: number;
  projectId?: string;
  entityId?: string;
  payload: unknown;
}) => void;

let broadcast: Broadcast = () => {};

export function setBroadcaster(fn: Broadcast) {
  broadcast = fn;
}

export interface AppendEventInput {
  projectId?: string | null;
  executionId?: string | null;
  type: string;
  level?: EventLevel;
  payload?: unknown;
}

export const eventLog = {
  append(input: AppendEventInput): number {
    const row = db.insert(t.events).values({
      projectId: input.projectId ?? null,
      executionId: input.executionId ?? null,
      type: input.type,
      level: input.level ?? 'info',
      payload: input.payload ?? null,
    }).returning({ id: t.events.id }).all()[0];
    if (!row) throw new Error('event insert returned no row');
    broadcast({
      kind: 'event',
      seq: row.id,
      type: input.type,
      ts: Date.now(),
      projectId: input.projectId ?? undefined,
      entityId: input.executionId ?? undefined,
      payload: input.payload,
    });
    return row.id;
  },

  maxSeq(): number {
    const row = db.select({ max: sql<number>`coalesce(max(${t.events.id}), 0)` })
      .from(t.events)
      .get();
    return Number(row?.max ?? 0);
  },
};
