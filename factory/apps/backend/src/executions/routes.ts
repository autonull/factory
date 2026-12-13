import { readFileSync } from 'node:fs';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { parse } from '../validation';
import { executions } from './service';

const stopSchema = z.object({ reason: z.string().min(1).default('requested') });

export const executionRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/v1/executions', async () => {
    return db.select().from(t.executions)
      .orderBy(desc(t.executions.startedAt))
      .limit(100)
      .all();
  });

  fastify.get<{ Params: { id: string } }>('/api/v1/executions/:id', async (request) => {
    const execution = db.select().from(t.executions)
      .where(eq(t.executions.id, request.params.id))
      .get();
    if (!execution) throw new AppError(404, 'execution not found', 'not_found');
    return execution;
  });

  fastify.get<{ Params: { id: string }; Querystring: { after?: string } }>(
    '/api/v1/executions/:id/events',
    async (request) => {
      const after = Number(request.query.after ?? 0);
      return db.select().from(t.events)
        .where(and(
          eq(t.events.executionId, request.params.id),
          gt(t.events.id, Number.isFinite(after) ? after : 0),
        ))
        .orderBy(t.events.id)
        .limit(1000)
        .all();
    },
  );

  fastify.get<{ Params: { id: string } }>('/api/v1/executions/:id/output', async (request) => {
    const execution = db.select().from(t.executions)
      .where(eq(t.executions.id, request.params.id))
      .get();
    if (!execution) throw new AppError(404, 'execution not found', 'not_found');
    if (execution.outputRef) {
      try {
        return { output: readFileSync(execution.outputRef, 'utf8').slice(0, 2_000_000) };
      } catch {
        return { output: '' };
      }
    }
    const rows = db.select({ payload: t.events.payload }).from(t.events)
      .where(and(
        eq(t.events.executionId, execution.id),
        eq(t.events.type, 'execution.output'),
      ))
      .orderBy(t.events.id)
      .all();
    const output = rows
      .map((row) => (row.payload as { chunk?: string } | null)?.chunk ?? '')
      .join('')
      .slice(0, 2_000_000);
    return { output };
  });

  fastify.post<{ Params: { id: string } }>('/api/v1/executions/:id/stop', async (request) => {
    const input = parse(stopSchema, request.body ?? {});
    const execution = db.select().from(t.executions)
      .where(eq(t.executions.id, request.params.id))
      .get();
    if (!execution) throw new AppError(404, 'execution not found', 'not_found');
    if (['starting', 'running'].includes(execution.status)) {
      await executions.stop(execution.id, input.reason ?? 'requested');
    }
    return db.select().from(t.executions).where(eq(t.executions.id, execution.id)).get();
  });

  fastify.get('/api/v1/executions/active', async () => {
    return db.select().from(t.executions)
      .where(sql`${t.executions.status} in ('starting','running')`)
      .all();
  });
};
