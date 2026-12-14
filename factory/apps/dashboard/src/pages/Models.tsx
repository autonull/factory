import { useEffect, useState } from 'react';
import type { Model, Provider, Snapshot } from '@factory/shared';
import { useAction } from '../hooks';
import { call } from '../realtime';
import { Badge, formatTime } from '../lib';

function ProvidersPanel({
  providers,
  models,
}: {
  providers: Provider[];
  models: Model[];
}) {
  const action = useAction();
  const [probeNotice, setProbeNotice] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [armedProviderId, setArmedProviderId] = useState<string>();
  const [form, setForm] = useState({
    name: '',
    connection: 'default',
    type: 'api' as Provider['type'],
    maxConcurrency: 1,
  });
  const update = (id: string, value: Record<string, unknown>) => {
    setSavedNotice('');
    void action.run(() => call('provider.update', { id, ...value }))
      .then((ok) => { if (ok) setSavedNotice('Provider saved.'); });
  };

  return (
    <section className="panel">
      <h2>Providers</h2>
      <div className="queue-add">
        <button
          disabled={action.busy}
          title="Refreshes provider health from `opencode models` and imports any newly discovered providers/models (imported disabled; manual entries are kept)"
          onClick={() => {
            setProbeNotice('');
            void action.run(async () => {
              const result = await call<{
                discovered: number; added: number; healthy: number; updated: number;
              }>('provider.probe');
              setProbeNotice(
                `Probe complete: ${result.discovered} model(s) reported, ${result.added} added, `
                + `${result.healthy} provider(s) healthy, ${result.updated} health update(s).`,
              );
              return result;
            });
          }}
        >
          Import all models from OpenCode
        </button>
        <span className="muted small">Name/slots save when the field loses focus.</span>
        {action.error ? <span className="error small" role="alert">{action.error}</span> : null}
        {savedNotice && !action.error ? <span className="small" role="status">{savedNotice}</span> : null}
        {probeNotice ? <span className="muted small" role="status">{probeNotice}</span> : null}
      </div>
      {providers.length === 0 ? (
        <div className="empty">No providers.</div>
      ) : (
        <table>
          <thead>
            <tr><th>Name</th><th>Connection</th><th>Type</th><th>Slots</th><th>Health</th><th>Models</th><th /></tr>
          </thead>
          <tbody>
            {providers.map((provider) => {
              const count = models.filter((model) => model.providerId === provider.id).length;
              return (
                <tr key={provider.id}>
                  <td>
                    <input
                      key={provider.name}
                      defaultValue={provider.name}
                      title="Saved when the field loses focus"
                      onBlur={(event) => {
                        const name = event.target.value.trim();
                        if (!name) {
                          event.target.value = provider.name;
                          return;
                        }
                        if (name !== provider.name) update(provider.id, { name });
                      }}
                    />
                  </td>
                  <td className="small muted">{provider.connection}</td>
                  <td>
                    <select
                      value={provider.type}
                      onChange={(event) => update(provider.id, {
                        type: event.target.value as Provider['type'],
                      })}
                    >
                      <option value="api">api</option>
                      <option value="local">local</option>
                      <option value="openrouter">openrouter</option>
                      <option value="custom">custom</option>
                    </select>
                  </td>
                  <td>
                    <input
                      key={provider.maxConcurrency}
                      type="number"
                      min={1}
                      title="Saved when the field loses focus"
                      defaultValue={provider.maxConcurrency}
                      onBlur={(event) => {
                        const raw = event.target.value.trim();
                        const maxConcurrency = Number(raw);
                        if (raw === '' || !Number.isInteger(maxConcurrency) || maxConcurrency < 1) {
                          event.target.value = String(provider.maxConcurrency);
                          return;
                        }
                        if (maxConcurrency !== provider.maxConcurrency) {
                          update(provider.id, { maxConcurrency });
                        }
                      }}
                    />
                  </td>
                  <td><Badge value={provider.health} /></td>
                  <td>{count}</td>
                  <td>
                    <button
                      disabled={action.busy}
                      className={armedProviderId === provider.id ? 'danger' : undefined}
                      title={armedProviderId === provider.id
                        ? 'Click again to remove this provider'
                        : 'Remove this provider (delete its models first)'}
                      onClick={() => {
                        if (armedProviderId !== provider.id) {
                          setArmedProviderId(provider.id);
                          return;
                        }
                        setArmedProviderId(undefined);
                        void action.run(() => call('provider.delete', { id: provider.id }));
                      }}
                    >
                      {armedProviderId === provider.id ? 'Confirm remove' : 'Remove'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () => {
            await call('provider.add', form);
            setForm({ ...form, name: '' });
          });
        }}
      >
        <h2>Add provider</h2>
        <label>
          Name
          <input
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            required
          />
        </label>
        <label>
          Connection
          <input
            value={form.connection}
            onChange={(event) => setForm({ ...form, connection: event.target.value })}
            required
          />
        </label>
        <label>
          Type
          <select
            value={form.type}
            onChange={(event) => setForm({
              ...form,
              type: event.target.value as Provider['type'],
            })}
          >
            <option value="api">api</option>
            <option value="local">local</option>
            <option value="openrouter">openrouter</option>
            <option value="custom">custom</option>
          </select>
        </label>
        <label>
          Max concurrency
          <input
            type="number"
            min={1}
            value={form.maxConcurrency}
            onChange={(event) => setForm({
              ...form,
              maxConcurrency: Number(event.target.value),
            })}
          />
        </label>
        <button disabled={action.busy || !form.name.trim() || !form.connection.trim()}>
          Add provider
        </button>
      </form>
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
    </section>
  );
}

function AddModel({ providers }: { providers: Snapshot['providers'] }) {
  const action = useAction();
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '');
  const [identifier, setIdentifier] = useState('');

  useEffect(() => {
    if (!providerId && providers[0]) setProviderId(providers[0].id);
  }, [providerId, providers]);

  return (
    <form
      className="panel form"
      onSubmit={(event) => {
        event.preventDefault();
        void action.run(async () => {
          await call('model.add', { providerId, identifier });
          setIdentifier('');
        });
      }}
    >
      <h2>Add model</h2>
      {providers.length === 0 ? (
        <p className="error small" role="alert">
          No providers yet — add a provider first (left panel), or run “Probe &amp; discover” to import them from OpenCode.
        </p>
      ) : null}
      <label>
        Provider
        <select value={providerId} onChange={(event) => setProviderId(event.target.value)}>
          {providers.map((provider) => (
            <option key={provider.id} value={provider.id}>{provider.name}</option>
          ))}
        </select>
      </label>
      <label>
        Model identifier
        <input
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          placeholder="kilo/~anthropic/claude-sonnet-latest"
          required
        />
      </label>
      <button disabled={action.busy || !identifier || !providerId}>Add model</button>
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
    </form>
  );
}

function ModelRow({ model, index, ids }: {
  model: Model;
  index: number;
  ids: string[];
}) {
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const [armed, setArmed] = useState(false);
  const move = (delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target]!, next[index]!];
    void action.run(() => call('model.reorder', { ids: next }));
  };

  return (
    <tr>
      <td>
        <div className="row">
          <span className="muted small">{index + 1}</span>
          <button disabled={action.busy || index === 0} onClick={() => move(-1)}>↑</button>
          <button disabled={action.busy || index === ids.length - 1} onClick={() => move(1)}>↓</button>
        </div>
      </td>
      <td>{model.identifier}</td>
      <td>
        <input
          type="checkbox"
          checked={model.enabled}
          onChange={(event) => void action.run(() => call('model.update', {
            id: model.id,
            enabled: event.target.checked,
          }))}
        />
      </td>
      <td>
        <input
          key={`${model.id}:${model.priority}`}
          type="number"
          min={0}
          defaultValue={model.priority}
          title="Selection priority (lower runs first); saved on blur. Clearing the field reverts instead of sending 0."
          onBlur={(event) => {
            const raw = event.target.value.trim();
            const priority = Number(raw);
            if (raw === '' || !Number.isInteger(priority) || priority < 0) {
              event.target.value = String(model.priority);
              return;
            }
            if (priority !== model.priority) {
              setSaved(false);
              void action.run(() => call('model.update', { id: model.id, priority }))
                .then((ok) => { if (ok) setSaved(true); });
            }
          }}
        />
        {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
        {saved && !action.error ? <div className="small" role="status">Saved.</div> : null}
      </td>
      <td><Badge value={model.availability} /></td>
      <td className="muted small">{formatTime(model.cooldownUntil)}</td>
      <td>
        <button
          disabled={action.busy}
          className={armed ? 'danger' : undefined}
          title={armed
            ? 'Click again to remove this model from the queue'
            : 'Remove this model from the queue'}
          onClick={() => {
            if (!armed) {
              setArmed(true);
              return;
            }
            setArmed(false);
            void action.run(() => call('model.delete', { id: model.id }));
          }}
        >
          {armed ? 'Confirm remove' : 'Remove'}
        </button>
      </td>
    </tr>
  );
}

export function ModelsPage({ snapshot }: { snapshot: Snapshot }) {
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [enabledOnly, setEnabledOnly] = useState(false);
  const sorted = snapshot.models.toSorted((left, right) => left.priority - right.priority);
  const needle = search.trim().toLowerCase();
  const providerName = (id: string) => snapshot.providers.find((p) => p.id === id)?.name ?? '';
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
  const [armedDisable, setArmedDisable] = useState(false);
  // A filter change redefines what "filtered" means — never let an
  // armed confirm land on a different set than the one armed.
  useEffect(() => { setArmedDisable(false); }, [search, providerFilter, enabledOnly]);
  const enableCount = filtered.filter(({ model }) => !model.enabled).length;
  const disableCount = filtered.length - enableCount;
  const bulkSetEnabled = (enabled: boolean) => {
    setArmedDisable(false);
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
          available). Imported models start disabled: tick Enabled to queue one, or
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
          <button
            disabled={action.busy || enableCount === 0}
            title="Enable every disabled model matching the current filter"
            onClick={() => bulkSetEnabled(true)}
          >
            Enable {enableCount} filtered
          </button>
          <button
            disabled={action.busy || disableCount === 0}
            className={armedDisable ? 'danger' : undefined}
            title={armedDisable
              ? 'Click again to disable every enabled model matching the filter'
              : 'Disable every enabled model matching the filter — queued runs block if no enabled, available model remains'}
            onClick={() => {
              if (!armedDisable) { setArmedDisable(true); return; }
              bulkSetEnabled(false);
            }}
          >
            {armedDisable ? `Confirm disable ${disableCount}` : `Disable ${disableCount} filtered`}
          </button>
          <span className="muted small" role="status">
            Showing {filtered.length} of {sorted.length} · {enabledCount} enabled
          </span>
        </div>
        {action.error ? <div className="error small" role="alert">Enable/disable filtered failed: {action.error}</div> : null}
        {bulkNotice && !action.error ? <div className="small" role="status">{bulkNotice}</div> : null}
        <table>
          <thead>
            <tr><th>Order</th><th>Identifier</th><th>Enabled</th><th>Priority</th><th>Availability</th><th>Cooldown</th><th /></tr>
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
                ids={sorted.map((row) => row.id)}
              />
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
