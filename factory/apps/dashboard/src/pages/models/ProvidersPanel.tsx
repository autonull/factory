import { useState } from 'react';
import { PROVIDER_TYPES, type Model, type Provider } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { ArmedButton, Badge, ErrorNote, StatusNote, blurInt, blurText } from '../../lib';

export function ProvidersPanel({
  providers,
  models,
}: {
  providers: Provider[];
  models: Model[];
}) {
  const action = useAction();
  const [probeNotice, setProbeNotice] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const armed = useArmed();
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
        <ErrorNote when={action.error}>{action.error}</ErrorNote>
        <StatusNote when={savedNotice && !action.error}>{savedNotice}</StatusNote>
        <StatusNote muted when={probeNotice}>{probeNotice}</StatusNote>
      </div>
      {providers.length === 0 ? (
        <div className="empty">No providers.</div>
      ) : (
        <table className="providers-table">
          <thead>
            <tr><th>Name</th><th>Connection</th><th>Type</th><th>Multiplicity</th><th>Health</th><th>Models</th><th aria-label="Actions" /></tr>
          </thead>
          <tbody>
            {providers.map((provider) => {
              const count = models.filter((model) => model.providerId === provider.id).length;
              return (
                <tr key={provider.id}>
                  <td>
                    <input
                      key={provider.name}
                      aria-label={`Provider name for ${provider.name}`}
                      defaultValue={provider.name}
                      title="Saved when the field loses focus"
                      onBlur={blurText(provider.name, (name) => update(provider.id, { name }))}
                    />
                  </td>
                  <td className="small muted">{provider.connection}</td>
                  <td>
                    <select
                      aria-label={`Provider type for ${provider.name}`}
                      value={provider.type}
                      onChange={(event) => update(provider.id, {
                        type: event.target.value as Provider['type'],
                      })}
                    >
                      {PROVIDER_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                    </select>
                  </td>
                  <td>
                    <input
                      key={provider.maxConcurrency}
                      aria-label={`Multiplicity for ${provider.name}`}
                      type="number"
                      min={1}
                      title="Saved when the field loses focus"
                      defaultValue={provider.maxConcurrency}
                      onBlur={blurInt(provider.maxConcurrency, 1, (maxConcurrency) => update(provider.id, { maxConcurrency }))}
                    />
                  </td>
                  <td><Badge value={provider.health} /></td>
                  <td>{count}</td>
                  <td>
                    <ArmedButton
                      armed={armed}
                      armKey={provider.id}
                      busy={action.busy}
                      label="Remove"
                      confirmLabel="Confirm remove"
                      title="Remove this provider (delete its models first)"
                      confirmTitle="Click again to remove this provider"
                      onConfirm={() => void action.run(() => call('provider.delete', { id: provider.id }))}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <AddProviderForm />
    </section>
  );
}

function AddProviderForm() {
  const addAction = useAction();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    connection: 'default',
    type: 'api' as Provider['type'],
    maxConcurrency: 1,
  });
  const updateForm = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="small muted">Add provider</summary>
      <form
        className="form"
        style={{ marginTop: '0.75rem' }}
        onSubmit={(event) => {
          event.preventDefault();
          void addAction.run(() => call('provider.add', form)).then((ok) => {
            if (ok) {
              updateForm({ name: '' });
              setOpen(false);
            }
          });
        }}
      >
        <div className="field-grid two">
          <label>
            Name
            <input
              value={form.name}
              onChange={(event) => updateForm({ name: event.target.value })}
              required
            />
          </label>
          <label>
            Connection
            <input
              value={form.connection}
              onChange={(event) => updateForm({ connection: event.target.value })}
              required
            />
          </label>
          <label>
            Type
            <select
              value={form.type}
              onChange={(event) => updateForm({
                type: event.target.value as Provider['type'],
              })}
            >
              {PROVIDER_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </label>
          <label>
            Max concurrency
            <input
              type="number"
              min={1}
              value={form.maxConcurrency}
              onChange={(event) => updateForm({
                maxConcurrency: Number(event.target.value),
              })}
            />
          </label>
        </div>
        <button disabled={addAction.busy || !form.name.trim() || !form.connection.trim()}>
          Add provider
        </button>
      </form>
      <ErrorNote when={addAction.error}>{addAction.error}</ErrorNote>
    </details>
  );
}
