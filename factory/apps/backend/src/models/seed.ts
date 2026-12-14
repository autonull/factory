import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { env, modelSeeds } from '../config';
import { db } from '../db/client';
import * as t from '../db/schema';

export function seedModels() {
  // Seed only into an empty catalog: operator deletions (and any existing
  // catalog) must survive restarts. Add models later via Models page/discovery.
  const existing = db.select({ id: t.models.id }).from(t.models).get();
  if (existing) return;
  for (const seed of modelSeeds) {
    let provider = db.select().from(t.providers)
      .where(eq(t.providers.name, seed.providerName))
      .get();
    if (!provider) {
      const id = ulid();
      db.insert(t.providers).values({
        id,
        name: seed.providerName,
        connection: 'default',
        type: 'custom',
        maxConcurrency: env.FACTORY_MODEL_CONCURRENCY,
        health: 'unknown',
      }).run();
      provider = db.select().from(t.providers).where(eq(t.providers.id, id)).get();
    }
    if (!provider) continue;

    const model = db.select().from(t.models)
      .where(and(
        eq(t.models.providerId, provider.id),
        eq(t.models.identifier, seed.identifier),
      ))
      .get();
    if (!model) {
      db.insert(t.models).values({
        id: ulid(),
        providerId: provider.id,
        identifier: seed.identifier,
        displayName: seed.displayName,
        priority: 100,
        availability: 'unknown',
      }).run();
    }
  }
}
