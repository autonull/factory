import { desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { db } from '../db/client';
import * as t from '../db/schema';
import { parse } from '../validation';
import { resolveIntervention } from './service';

const resolveSchema = z.object({
  status: z.enum(['resolved', 'dismissed']).default('resolved'),
  resolution: z.string().optional(),
});

export const interventionRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/v1/interventions', async (request) => {
    const status = (request.query as { status?: string }).status;
    const query = db.select().from(t.interventions);
    return (status
      ? query.where(eq(t.interventions.status, status as 'open' | 'resolved' | 'dismissed'))
      : query)
      .orderBy(desc(t.interventions.createdAt))
      .all();
  });

  fastify.get<{ Params: { id: string } }>('/api/v1/projects/:id/interventions', async (request) => {
    return db.select().from(t.interventions)
      .where(eq(t.interventions.projectId, request.params.id))
      .orderBy(desc(t.interventions.createdAt))
      .all();
  });

  fastify.post<{ Params: { id: string } }>('/api/v1/interventions/:id/resolve', async (request) => {
    const input = parse(resolveSchema, request.body ?? {});
    return resolveIntervention(request.params.id, input.status ?? 'resolved', input.resolution);
  });
};
