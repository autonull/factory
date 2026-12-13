import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { ulid } from 'ulid';
import { z } from 'zod';
import { db } from '../db/client';
import * as t from '../db/schema';
import { AppError } from '../errors';
import { parse } from '../validation';

const createModelSchema = z.object({
  providerId: z.string().min(1),
  identifier: z.string().min(1),
  displayName: z.string().min(1).optional(),
  priority: z.number().int().nonnegative().default(100),
  enabled: z.boolean().default(true),
});

const patchModelSchema = z.object({
  displayName: z.string().min(1).optional(),
  priority: z.number().int().nonnegative().optional(),
  enabled: z.boolean().optional(),
  availability: z.enum(['unknown', 'available', 'degraded', 'unavailable', 'cooldown']).optional(),
});

export const modelRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/v1/providers', async () => db.select().from(t.providers).all());

  fastify.get('/api/v1/models', async () => ({
    providers: db.select().from(t.providers).all(),
    models: db.select().from(t.models).all(),
  }));

  fastify.post('/api/v1/models', async (request, reply) => {
    const input = parse(createModelSchema, request.body);
    const provider = db.select({ id: t.providers.id }).from(t.providers)
      .where(eq(t.providers.id, input.providerId))
      .get();
    if (!provider) throw new AppError(400, 'provider not found', 'provider_missing');
    const id = ulid();
    db.insert(t.models).values({
      id,
      providerId: provider.id,
      identifier: input.identifier,
      displayName: input.displayName ?? input.identifier.slice(input.identifier.lastIndexOf('/') + 1),
      priority: input.priority,
      enabled: input.enabled,
    }).run();
    return reply.code(201).send(db.select().from(t.models).where(eq(t.models.id, id)).get());
  });

  fastify.patch<{ Params: { id: string } }>('/api/v1/models/:id', async (request) => {
    const input = parse(patchModelSchema, request.body);
    const model = db.select().from(t.models).where(eq(t.models.id, request.params.id)).get();
    if (!model) throw new AppError(404, 'model not found', 'not_found');
    db.update(t.models).set({
      ...input,
      updatedAt: new Date(),
    }).where(eq(t.models.id, model.id)).run();
    return db.select().from(t.models).where(eq(t.models.id, model.id)).get();
  });

  fastify.delete<{ Params: { id: string } }>('/api/v1/models/:id', async (request, reply) => {
    const model = db.select({ id: t.models.id }).from(t.models)
      .where(eq(t.models.id, request.params.id))
      .get();
    if (!model) throw new AppError(404, 'model not found', 'not_found');
    db.delete(t.models).where(eq(t.models.id, model.id)).run();
    return reply.code(204).send();
  });

  fastify.post('/api/v1/models/discover', async (_request, reply) => {
    return reply.code(501).send({
      discovered: [],
      note: 'automatic discovery is deferred; add models manually',
    });
  });
};
