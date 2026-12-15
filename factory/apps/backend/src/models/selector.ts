import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { ACTIVE_EXEC_STATUSES, BLOCKED_AVAILABILITY } from '@factory/shared';
import type { Project } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { eventLog } from '../events/log';
import { classifyError } from './classify';

export interface Selection {
  modelId: string;
  providerId: string;
  identifier: string;
}

/** Cooldowns are temporary: expired ones (and legacy permanent-looking
 * 'unavailable' rows whose cooldown has passed) become selectable again. */
function sweepExpiredCooldowns() {
  const now = new Date();
  db.update(t.models)
    .set({ availability: 'available', cooldownUntil: null, updatedAt: now })
    .where(and(
      inArray(t.models.availability, BLOCKED_AVAILABILITY),
      lt(t.models.cooldownUntil, now),
    ))
    .run();
  const downProviders = db.select({ id: t.providers.id }).from(t.providers)
    .where(eq(t.providers.health, 'down'))
    .all();
  for (const provider of downProviders) {
    const stillCooling = db.select({ id: t.models.id }).from(t.models)
      .where(and(
        eq(t.models.providerId, provider.id),
        inArray(t.models.availability, BLOCKED_AVAILABILITY),
        gt(t.models.cooldownUntil, now),
      ))
      .get();
    if (!stillCooling) {
      db.update(t.providers)
        .set({ health: 'healthy', updatedAt: now })
        .where(eq(t.providers.id, provider.id))
        .run();
    }
  }
}

/** Enabled, not cooling/down models joined to their provider —
 * the shared eligibility base for select() and hasCapacityWait(). */
function eligibleRows({ requireCapacity }: { requireCapacity: boolean }) {
  const conditions = [
    eq(t.models.enabled, true),
    sql`${t.models.availability} not in ('unavailable','cooldown')`,
    sql`${t.providers.health} != 'down'`,
    or(isNull(t.models.cooldownUntil), lt(t.models.cooldownUntil, new Date())),
  ];
  if (requireCapacity) {
    conditions.push(lt(t.providers.currentConcurrency, t.providers.maxConcurrency));
  }
  return db.select({ model: t.models, provider: t.providers })
    .from(t.models)
    .innerJoin(t.providers, eq(t.models.providerId, t.providers.id))
    .where(and(...conditions))
    .orderBy(asc(t.models.priority))
    .all();
}

export const selector = {
  select(project: Project, preferredModelId?: string | null): Selection | null {
    sweepExpiredCooldowns();
    const rows = eligibleRows({ requireCapacity: true });

    const preferences = project.config.modelPreferences ?? [];
    const preferenceRank = (identifier: string) => {
      const index = preferences.indexOf(identifier);
      return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };
    const ordered = rows.toSorted((left, right) => {
      const byPreference = preferenceRank(left.model.identifier)
        - preferenceRank(right.model.identifier);
      return byPreference !== 0 ? byPreference : left.model.priority - right.model.priority;
    });
    if (preferredModelId) {
      const index = ordered.findIndex((row) => row.model.id === preferredModelId);
      if (index > 0) {
        const [preferred] = ordered.splice(index, 1);
        if (preferred) ordered.unshift(preferred);
      }
    }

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
      if (reserved.length === 1) {
        return { modelId: model.id, providerId: provider.id, identifier: model.identifier };
      }
    }
    return null;
  },

  /** True when nothing is selectable solely because every otherwise-
   * selectable provider is at its concurrency cap. The lane then stays
   * in `preparing` and the next reconciler tick retries — a full slot
   * is a wait, not an outage. Down/cooling/none-enabled returns false,
   * so those still block with a `no_available_model` intervention. */
  hasCapacityWait() {
    sweepExpiredCooldowns();
    const rows = eligibleRows({ requireCapacity: false });
    return rows.length > 0
      && rows.every(({ provider }) => provider.currentConcurrency >= provider.maxConcurrency);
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
    // Every infrastructure failure is a timed cooldown, never a permanent
    // disable: sweepExpiredCooldowns() restores the model when it passes.
    const cooldownMs = kind === 'rate_limit' ? 5 * 60_000
      : kind === 'network' ? 2 * 60_000 : 10 * 60_000;
    const cooldownUntil = new Date(Date.now() + cooldownMs);
    db.update(t.models)
      .set({
        availability: 'cooldown',
        cooldownUntil,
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
    eventLog.append({
      type: 'model.status.changed',
      level: 'warn',
      payload: {
        modelId,
        kind,
        availability: 'cooldown',
        cooldownUntil: cooldownUntil.toISOString(),
      },
    });
  },

  reportSuccess(modelId: string) {
    const model = db.select().from(t.models).where(eq(t.models.id, modelId)).get();
    if (!model) return;
    if (model.availability !== 'available' || model.cooldownUntil) {
      db.update(t.models)
        .set({
          availability: 'available',
          cooldownUntil: null,
          meta: sql`json_set(coalesce(${t.models.meta}, '{}'), '$.lastSuccess', ${
            new Date().toISOString()
          })` as never,
          updatedAt: new Date(),
        })
        .where(eq(t.models.id, modelId))
        .run();
    }
    db.update(t.providers)
      .set({ health: 'healthy', updatedAt: new Date() })
      .where(and(eq(t.providers.id, model.providerId), eq(t.providers.health, 'down')))
      .run();
  },

  recomputeConcurrency() {
    db.update(t.providers).set({ currentConcurrency: 0 }).run();
    const rows = db.select({
      providerId: t.executions.providerId,
      count: sql<number>`count(*)`,
    })
      .from(t.executions)
      .where(inArray(t.executions.status, ACTIVE_EXEC_STATUSES))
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
