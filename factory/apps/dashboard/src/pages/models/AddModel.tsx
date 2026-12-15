import { useState } from 'react';
import type { Snapshot } from '@factory/shared';
import { useAction } from '../../hooks';
import { call } from '../../realtime';
import { ErrorNote } from '../../lib';

export function AddModel({ providers }: { providers: Snapshot['providers'] }) {
  const action = useAction();
  const [picked, setPicked] = useState('');
  const providerId = picked || providers[0]?.id || '';
  const providerName = providers.find((provider) => provider.id === providerId)?.name;
  const [identifier, setIdentifier] = useState('');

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
      <ErrorNote when={providers.length === 0}>
        No providers yet — add a provider first (left panel), or run “Probe &amp; discover” to import them from OpenCode.
      </ErrorNote>
      <label>
        Provider
        <select value={providerId} onChange={(event) => setPicked(event.target.value)}>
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
          placeholder={providerName ? `${providerName}/<model-id>` : 'provider/<model-id>'}
          required
        />
      </label>
      <p className="muted small">
        Full id as <code>opencode models</code> prints it, prefix included — the prefix must match the Provider above.
      </p>
      <button disabled={action.busy || !identifier || !providerId}>Add model</button>
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </form>
  );
}
