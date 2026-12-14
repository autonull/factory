import { useState } from 'react';
import { PROVIDER_TYPES, type Model, type Provider } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { Badge, ErrorNote, StatusNote } from '../../lib';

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
  const { isArmed, arm } = useArmed();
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
        <ErrorNote when={action.error}>{action.error}</ErrorNote>
        <StatusNote when={savedNotice && !action.error}>{savedNotice}</StatusNote>
        <StatusNote muted when={probeNotice}>{probeNotice}</StatusNote>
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
                      {PROVIDER_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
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
                      className={isArmed(provider.id) ? 'danger' : undefined}
                      title={isArmed(provider.id)
                        ? 'Click again to remove this provider'
                        : 'Remove this provider (delete its models first)'}
                      onClick={() => arm(
                        () => void action.run(() => call('provider.delete', { id: provider.id })),
                        provider.id,
                      )}
                    >
                      {isArmed(provider.id) ? 'Confirm remove' : 'Remove'}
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
            {PROVIDER_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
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
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </section>
  );
}
