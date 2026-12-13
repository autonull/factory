import { and, desc, eq, gt, like, lt, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { EVENT_LEVELS } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { parse } from '../validation';

const querySchema = z.object({
  projectId: z.string().min(1).optional(),
  executionId: z.string().min(1).optional(),
  type: z.string().min(1).max(120).optional(),
  level: z.enum(EVENT_LEVELS).optional(),
  search: z.string().min(1).max(200).optional(),
  before: z.coerce.number().int().positive().optional(),
  after: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().positive().max(500).default(100),
});

export type EventQuery = z.infer<typeof querySchema>;

export function queryEvents(value: unknown) {
  const input = parse(querySchema, value ?? {});
  const conditions: SQL[] = [];
  if (input.projectId) conditions.push(eq(t.events.projectId, input.projectId));
  if (input.executionId) conditions.push(eq(t.events.executionId, input.executionId));
  if (input.type) conditions.push(like(t.events.type, `%${input.type}%`));
  if (input.level) conditions.push(eq(t.events.level, input.level));
  const before = input.before;
  const after = input.after;
  if (before !== undefined) conditions.push(lt(t.events.id, before));
  if (after !== undefined) conditions.push(gt(t.events.id, after));
  if (input.search) {
    const needle = `%${input.search}%`;
    const match = or(like(t.events.type, needle), like(t.events.payload, needle));
    if (match) conditions.push(match);
  }
  const limit = input.limit ?? 100;
  return db.select().from(t.events)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(t.events.id))
    .limit(limit)
    .all();
}
