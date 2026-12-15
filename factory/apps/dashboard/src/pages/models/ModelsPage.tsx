import { useEffect, useState } from 'react';
import type { Snapshot } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { ArmedButton, ErrorNote, StatusNote } from '../../lib';
import { ProvidersPanel } from './ProvidersPanel';
import { AddModel } from './AddModel';
import { ModelRow } from './ModelRow';

export function ModelsPage({ snapshot }: { snapshot: Snapshot }) {
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [enabledOnly, setEnabledOnly] = useState(false);
  const sorted = snapshot.models.toSorted((left, right) => left.priority - right.priority);
  const needle = search.trim().toLowerCase();
  const providerNames = new Map(snapshot.providers.map((p) => [p.id, p.name]));
  const providerName = (id: string) => providerNames.get(id) ?? '';
  const sortedIds = sorted.map((row) => row.id);
  const filtered = sorted
    .map((model, index) => ({ model, index }))
    .filter(({ model }) => (!providerFilter || model.providerId === providerFilter)
      && (!enabledOnly || model.enabled)
      && (!needle || `${providerName(model.providerId)}/${model.identifier}`.toLowerCase().includes(needle)));
  const enabledCount = sorted.filter((model) => model.enabled).length;
  const action = useAction();
  const [bulkNotice, setBulkNotice] = useState('');
  // Bulk-disable is armed (house destructive convention): it can leave
  // zero enabled models, which blocks queued runs. Bulk-enable is
  // additive and reversible, so it fires immediately.
  const { isArmed: disableArmed, arm: armDisable, disarm: disarmDisable } = useArmed();
  // A filter change redefines what "filtered" means — never let an
  // armed confirm land on a different set than the one armed.
  useEffect(() => { disarmDisable(); }, [search, providerFilter, enabledOnly, disarmDisable]);
  const enableCount = filtered.filter(({ model }) => !model.enabled).length;
  const disableCount = filtered.length - enableCount;
  const bulkSetEnabled = (enabled: boolean) => {
    disarmDisable();
    setBulkNotice('');
    void action.run(async () => {
      const result = await call<{ updated: number; total: number }>('model.setEnabled', {
        ids: filtered.map(({ model }) => model.id),
        enabled,
      });
      const already = result.total - result.updated;
      setBulkNotice(enabled
        ? `Enabled ${result.updated} model(s) (${already} already enabled).`
        : `Disabled ${result.updated} model(s) (${already} already disabled).`);
      return result;
    });
  };
  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Models</h1>
          <p className="muted">Providers, slots, availability, and selection priority.</p>
        </div>
      </header>
      <div className="overview-grid">
        <ProvidersPanel providers={snapshot.providers} models={snapshot.models} />
        <AddModel providers={snapshot.providers} />
      </div>
      <section className="panel">
        <h2>Models</h2>
        <p className="muted small">
          Top to bottom is the selection queue (enabled models only — jobs use the first
          available). Order ↑↓ and the Priority number set the same queue (lower runs
          first). Imported models start disabled: tick Enabled to queue one, or
          filter (e.g. by provider) and use Enable filtered for the whole set.
        </p>
        <div className="queue-add activity-filters">
          <input
            placeholder="Search identifier or provider"
            aria-label="Search models"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select
            aria-label="Provider filter"
            value={providerFilter}
            onChange={(event) => setProviderFilter(event.target.value)}
          >
            <option value="">all providers</option>
            {snapshot.providers.map((provider) => (
              <option key={provider.id} value={provider.id}>{provider.name}</option>
            ))}
          </select>
          <label className="row" style={{ alignSelf: 'center' }}>
            <input
              type="checkbox"
              checked={enabledOnly}
              onChange={(event) => setEnabledOnly(event.target.checked)}
            />
            Enabled only
          </label>
          {enableCount > 0 ? (
            <button
              disabled={action.busy}
              title="Enable every disabled model matching the current filter"
              onClick={() => bulkSetEnabled(true)}
            >
              Enable {enableCount} filtered
            </button>
          ) : null}
          {disableCount > 0 ? (
            <ArmedButton
              armed={{ isArmed: disableArmed, arm: armDisable }}
              busy={action.busy}
              label={`Disable ${disableCount} filtered`}
              confirmLabel={`Confirm disable ${disableCount}`}
              title="Disable every enabled model matching the filter — queued runs block if no enabled, available model remains"
              confirmTitle="Click again to disable every enabled model matching the filter"
              onConfirm={() => bulkSetEnabled(false)}
            />
          ) : null}
          <span className="muted small" role="status">
            Showing {filtered.length} of {sorted.length} · {enabledCount} enabled
          </span>
        </div>
        <ErrorNote when={action.error}>Enable/disable filtered failed: {action.error}</ErrorNote>
        <StatusNote when={bulkNotice && !action.error}>{bulkNotice}</StatusNote>
        <table>
          <thead>
            <tr><th>Order</th><th>Identifier</th><th>Enabled</th><th>Priority</th><th>Availability</th><th>Cooldown</th><th aria-label="Actions" /></tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr><td colSpan={7} className="empty">
                No models yet — add one above or import all models from OpenCode.
                Until a model is enabled and available, queued runs will block.
              </td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="empty">No models match the filter.</td></tr>
            ) : null}
            {filtered.map(({ model, index }) => (
              <ModelRow
                key={model.id}
                model={model}
                index={index}
                ids={sortedIds}
              />
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
