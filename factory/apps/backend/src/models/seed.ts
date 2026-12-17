import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { modelSeeds } from '../config';
import { db } from '../db/client';
import { ensureProviderByName } from '../db/queries';
import * as t from '../db/schema';

export function seedModels() {
  // Always heal config-seeded models: ensure they exist, are enabled,
  // available, and have no cooldown. This runs on every startup so
  // operator disables don't persist across restarts for config models.
  // Also disable any non-seeded (discovered) models — they should start
  // disabled per the syncModels contract.
  const seededIdentifiers = new Set(modelSeeds.map((s) => s.identifier));
  for (const seed of modelSeeds) {
    const provider = ensureProviderByName(seed.providerName);
    if (!provider) continue;

    const model = db.select().from(t.models)
      .where(and(
        eq(t.models.providerId, provider.id),
        eq(t.models.identifier, seed.identifier),
      ))
      .get();
    if (model) {
      db.update(t.models).set({
        enabled: true,
        availability: 'available',
        cooldownUntil: null,
        priority: 100,
        updatedAt: new Date(),
      }).where(eq(t.models.id, model.id)).run();
    } else {
      db.insert(t.models).values({
        id: ulid(),
        providerId: provider.id,
        identifier: seed.identifier,
        displayName: seed.displayName,
        priority: 100,
        availability: 'available',
        enabled: true,
      }).run();
    }
  }
  // Disable all non-seeded models (they were discovered, should start disabled)
  const allModels = db.select().from(t.models).all();
  for (const model of allModels) {
    if (!seededIdentifiers.has(model.identifier) && model.enabled) {
      db.update(t.models).set({
        enabled: false,
        updatedAt: new Date(),
      }).where(eq(t.models.id, model.id)).run();
    }
  }
}
