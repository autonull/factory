import { eq } from 'drizzle-orm';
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

export function listCatalog() {
  return {
    providers: db.select().from(t.providers).all(),
    models: db.select().from(t.models).all(),
  };
}

export function listProviders() {
  return db.select().from(t.providers).all();
}

export function addModel(value: unknown) {
  const input = parse(createModelSchema, value);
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
  return db.select().from(t.models).where(eq(t.models.id, id)).get();
}

export function updateModel(id: string, value: unknown) {
  const input = parse(patchModelSchema, value);
  const model = db.select().from(t.models).where(eq(t.models.id, id)).get();
  if (!model) throw new AppError(404, 'model not found', 'not_found');
  db.update(t.models).set({
    ...input,
    updatedAt: new Date(),
  }).where(eq(t.models.id, id)).run();
  return db.select().from(t.models).where(eq(t.models.id, id)).get();
}

export function deleteModel(id: string) {
  const model = db.select({ id: t.models.id }).from(t.models)
    .where(eq(t.models.id, id))
    .get();
  if (!model) throw new AppError(404, 'model not found', 'not_found');
  db.delete(t.models).where(eq(t.models.id, id)).run();
}

export function discoverModels(): never {
  throw new AppError(501, 'automatic discovery is deferred; add models manually', 'not_implemented');
}
