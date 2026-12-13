import { desc, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';

export const verificationRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get<{ Params: { id: string } }>('/api/v1/verification/:id', async (request) => {
    const run = db.select().from(t.verificationRuns)
      .where(eq(t.verificationRuns.id, request.params.id))
      .get();
    if (!run) throw new AppError(404, 'verification run not found', 'not_found');
    return run;
  });

  fastify.get('/api/v1/verification', async () => {
    return db.select().from(t.verificationRuns)
      .orderBy(desc(t.verificationRuns.startedAt))
      .limit(100)
      .all();
  });
};
