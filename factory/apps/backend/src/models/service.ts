import { spawnSync } from 'node:child_process';
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { z } from 'zod';
import { db } from '../db/client';
import * as t from '../db/schema';
import { env } from '../config';
import { AppError } from '../errors';
import { childEnv } from '../executions/adapter';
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
    models: db.select().from(t.models)
      .orderBy(t.models.priority)
      .all(),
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

export function reorderModels(ids: string[]) {
  const known = new Set(db.select({ id: t.models.id }).from(t.models).all().map((row) => row.id));
  if (ids.some((id) => !known.has(id))) {
    throw new AppError(400, 'model list contains an unknown id', 'unknown_model');
  }
  ids.forEach((id, index) => {
    db.update(t.models).set({
      priority: (index + 1) * 10,
      updatedAt: new Date(),
    }).where(eq(t.models.id, id)).run();
  });
  return listCatalog();
}

export function discoverModels(): { discovered: number; added: number } {
  const result = spawnSync(env.OPENCODE_BIN, ['models'], {
    encoding: 'utf8',
    env: childEnv(),
    timeout: 15_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new AppError(
      502,
      (result.stderr || result.error?.message || 'model discovery failed').trim(),
      'discovery_failed',
    );
  }

  let added = 0;
  const identifiers = [...new Set(parseModelList(result.stdout ?? ''))];
  for (const identifier of identifiers) {
    const providerName = identifier.slice(0, identifier.indexOf('/'));
    let provider = db.select().from(t.providers)
      .where(eq(t.providers.name, providerName))
      .get();
    if (!provider) {
      const providerId = ulid();
      db.insert(t.providers).values({
        id: providerId,
        name: providerName,
        connection: 'default',
        type: 'custom',
        maxConcurrency: env.FACTORY_MODEL_CONCURRENCY,
        health: 'unknown',
      }).run();
      provider = db.select().from(t.providers).where(eq(t.providers.id, providerId)).get();
    }
    if (!provider) continue;
    const existing = db.select({ id: t.models.id }).from(t.models)
      .where(eq(t.models.identifier, identifier))
      .get();
    if (existing) continue;
    db.insert(t.models).values({
      id: ulid(),
      providerId: provider.id,
      identifier,
      displayName: identifier.slice(identifier.lastIndexOf('/') + 1),
      priority: 100,
      availability: 'unknown',
    }).run();
    added += 1;
  }
  return { discovered: identifiers.length, added };
}

export function parseModelList(output: string): string[] {
  return output.split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[\w.@~-]+\/[\w./@:~-]+$/.test(line));
}
