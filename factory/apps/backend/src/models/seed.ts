import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { modelSeeds } from '../config';
import { db } from '../db/client';
import { ensureProviderByName } from '../db/queries';
import * as t from '../db/schema';

export function seedModels() {
  // Seed only into an empty catalog: operator deletions (and any existing
  // catalog) must survive restarts. Add models later via Models page/discovery.
  const existing = db.select({ id: t.models.id }).from(t.models).get();
  if (existing) return;
  for (const seed of modelSeeds) {
    const provider = ensureProviderByName(seed.providerName);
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
