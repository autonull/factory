import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { Project } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { classifyError } from './classify';

export interface Selection {
  modelId: string;
  providerId: string;
}

export const selector = {
  select(project: Project): Selection | null {
    const rows = db.select({ model: t.models, provider: t.providers })
      .from(t.models)
      .innerJoin(t.providers, eq(t.models.providerId, t.providers.id))
      .where(and(
        eq(t.models.enabled, true),
        sql`${t.models.availability} not in ('unavailable','cooldown')`,
        sql`${t.providers.health} != 'down'`,
        lt(t.providers.currentConcurrency, t.providers.maxConcurrency),
        or(isNull(t.models.cooldownUntil), lt(t.models.cooldownUntil, new Date())),
      ))
      .orderBy(asc(t.models.priority))
      .all();

    const preferences = project.config.modelPreferences ?? [];
    const ordered = rows.toSorted((left, right) => {
      const leftIndex = preferences.indexOf(left.model.identifier);
      const rightIndex = preferences.indexOf(right.model.identifier);
      if (leftIndex !== -1 || rightIndex !== -1) {
        return (leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex)
          - (rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex);
      }
      return left.model.priority - right.model.priority;
    });

    for (const { model, provider } of ordered) {
      const reserved = db.update(t.providers)
        .set({
          currentConcurrency: sql`${t.providers.currentConcurrency} + 1`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(t.providers.id, provider.id),
          lt(t.providers.currentConcurrency, t.providers.maxConcurrency),
        ))
        .returning({ id: t.providers.id })
        .all();
      if (reserved.length === 1) return { modelId: model.id, providerId: provider.id };
    }
    return null;
  },

  releaseForExecution(executionId?: string | null) {
    if (!executionId) return;
    const released = db.update(t.executions)
      .set({ slotReleased: true })
      .where(and(eq(t.executions.id, executionId), eq(t.executions.slotReleased, false)))
      .returning({ providerId: t.executions.providerId })
      .all();
    if (released.length !== 1) return;
    db.update(t.providers)
      .set({
        currentConcurrency: sql`case when ${t.providers.currentConcurrency} > 0
          then ${t.providers.currentConcurrency} - 1 else 0 end`,
        updatedAt: new Date(),
      })
      .where(eq(t.providers.id, released[0]!.providerId))
      .run();
  },

  releaseReservation(providerId: string) {
    db.update(t.providers)
      .set({
        currentConcurrency: sql`case when ${t.providers.currentConcurrency} > 0
          then ${t.providers.currentConcurrency} - 1 else 0 end`,
        updatedAt: new Date(),
      })
      .where(eq(t.providers.id, providerId))
      .run();
  },

  reportFailure(modelId: string, error: string) {
    const kind = classifyError(error);
    if (kind === 'coding') return;
    const cooldownMs = kind === 'rate_limit' ? 5 * 60_000
      : kind === 'network' ? 2 * 60_000 : 10 * 60_000;
    db.update(t.models)
      .set({
        availability: kind === 'rate_limit' || kind === 'network' ? 'degraded' : 'unavailable',
        cooldownUntil: new Date(Date.now() + cooldownMs),
        meta: sql`json_set(coalesce(${t.models.meta}, '{}'), '$.lastFailure', ${
          new Date().toISOString()
        })` as never,
        updatedAt: new Date(),
      })
      .where(eq(t.models.id, modelId))
      .run();
    const model = db.select({ providerId: t.models.providerId }).from(t.models)
      .where(eq(t.models.id, modelId))
      .get();
    if (model) {
      db.update(t.providers)
        .set({ health: kind === 'provider_outage' ? 'down' : 'degraded', updatedAt: new Date() })
        .where(eq(t.providers.id, model.providerId))
        .run();
    }
  },

  recomputeConcurrency() {
    db.update(t.providers).set({ currentConcurrency: 0 }).run();
    const rows = db.select({
      providerId: t.executions.providerId,
      count: sql<number>`count(*)`,
    })
      .from(t.executions)
      .where(sql`${t.executions.status} in ('starting','running')`)
      .groupBy(t.executions.providerId)
      .all();
    for (const row of rows) {
      db.update(t.providers)
        .set({ currentConcurrency: Number(row.count) })
        .where(eq(t.providers.id, row.providerId))
        .run();
    }
  },
};
