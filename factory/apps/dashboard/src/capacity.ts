import { BLOCKED_AVAILABILITY } from '@factory/shared';
import type { Model, Provider, Snapshot } from '@factory/shared';

/**
 * One model's selectable test, mirroring the backend selector: enabled,
 * provider not down, cooldown expired (or none). The backend sweeps
 * expired cooldowns/unavailable rows back to available before selecting;
 * mirror that outcome here — a blocked availability with no cooldown
 * timestamp stays unselectable, one whose cooldown has passed selects.
 */
export function isSelectableModel(
  model: Model,
  provider: Provider | undefined,
  now: number = Date.now(),
): boolean {
  if (!model.enabled || !provider || provider.health === 'down') return false;
  const until = model.cooldownUntil ? new Date(model.cooldownUntil).getTime() : null;
  if (until !== null) return until <= now;
  return !BLOCKED_AVAILABILITY.includes(model.availability);
}

/** True when at least one model could be selected right now. */
export function hasSelectableModel(snapshot: Snapshot, now: number = Date.now()): boolean {
  const providersById = new Map(snapshot.providers.map((provider) => [provider.id, provider]));
  return snapshot.models.some((model) => isSelectableModel(model, providersById.get(model.providerId), now));
}

/** Presentational mirror of the backend selector's capacity test:
 * true when every otherwise-selectable provider is at its concurrency
 * cap, so a `preparing` lane is waiting for a slot (the reconciler
 * retries automatically) rather than stuck or out of models. */
export function hasCapacityWait(snapshot: Snapshot, now: number = Date.now()): boolean {
  const providersById = new Map(snapshot.providers.map((provider) => [provider.id, provider]));
  const selectable = snapshot.models.filter(
    (model) => isSelectableModel(model, providersById.get(model.providerId), now),
  );
  return selectable.length > 0 && selectable.every((model) => {
    const provider = providersById.get(model.providerId);
    return provider !== undefined && provider.currentConcurrency >= provider.maxConcurrency;
  });
}
