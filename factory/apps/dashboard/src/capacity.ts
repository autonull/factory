import { BLOCKED_AVAILABILITY } from '@factory/shared';
import type { Snapshot } from '@factory/shared';

/** Presentational mirror of the backend selector's capacity test:
 * true when every otherwise-selectable provider is at its concurrency
 * cap, so a `preparing` lane is waiting for a slot (the reconciler
 * retries automatically) rather than stuck or out of models. */
export function hasCapacityWait(snapshot: Snapshot, now: number = Date.now()): boolean {
  const providersById = new Map(snapshot.providers.map((provider) => [provider.id, provider]));
  const selectable = snapshot.models.filter((model) => {
    const provider = providersById.get(model.providerId);
    const until = model.cooldownUntil ? new Date(model.cooldownUntil).getTime() : null;
    // The backend sweeps expired cooldowns/unavailable rows back to
    // available before selecting; mirror that outcome on snapshot data.
    const blockedByAvailability = BLOCKED_AVAILABILITY.includes(model.availability)
      && (until === null || until > now);
    return model.enabled
      && !blockedByAvailability
      && (until === null || until <= now)
      && provider?.health !== 'down';
  });
  return selectable.length > 0 && selectable.every((model) => {
    const provider = providersById.get(model.providerId);
    return provider !== undefined && provider.currentConcurrency >= provider.maxConcurrency;
  });
}
