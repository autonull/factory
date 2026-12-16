import { BLOCKED_AVAILABILITY } from '@factory/shared';
import type { Model, Project, Provider, Snapshot } from '@factory/shared';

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

/** The model the backend selector would pick next: project model
 * preferences first, then priority, and a preferred (maintenance-job)
 * model ahead of the rest. Mirrors `models/selector.select()`'s
 * ordering; `waitingForSlot` marks every selectable provider at its
 * concurrency cap (a slot wait, not an outage). */
export interface NextModel {
  model?: Model;
  provider?: Provider;
  waitingForSlot: boolean;
}

export function nextAvailableModel(
  snapshot: Snapshot,
  project: Project,
  preferredModelId?: string | null,
  now: number = Date.now(),
): NextModel {
  const providersById = new Map(snapshot.providers.map((provider) => [provider.id, provider]));
  const rows = snapshot.models
    .map((model) => ({ model, provider: providersById.get(model.providerId) }))
    .filter((row): row is { model: Model; provider: Provider } => (
      row.provider !== undefined && isSelectableModel(row.model, row.provider, now)
    ));
  const preferences = project.config.modelPreferences ?? [];
  const rank = (identifier: string) => {
    const index = preferences.indexOf(identifier);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  const ordered = rows.toSorted((left, right) => {
    const byPreference = rank(left.model.identifier) - rank(right.model.identifier);
    return byPreference !== 0 ? byPreference : left.model.priority - right.model.priority;
  });
  if (preferredModelId) {
    const index = ordered.findIndex((row) => row.model.id === preferredModelId);
    if (index > 0) {
      const [preferred] = ordered.splice(index, 1);
      if (preferred) ordered.unshift(preferred);
    }
  }
  const free = ordered.find((row) => row.provider.currentConcurrency < row.provider.maxConcurrency);
  if (free) return { model: free.model, provider: free.provider, waitingForSlot: false };
  const waiting = ordered[0];
  if (waiting) return { model: waiting.model, provider: waiting.provider, waitingForSlot: true };
  return { waitingForSlot: false };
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
