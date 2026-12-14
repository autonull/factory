import { useEffect, useState } from 'react';
import type { Snapshot } from '@factory/shared';
import { useAction } from '../../hooks';
import { call } from '../../realtime';
import { ErrorNote } from '../../lib';

export function AddModel({ providers }: { providers: Snapshot['providers'] }) {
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
      <ErrorNote when={providers.length === 0}>
        No providers yet — add a provider first (left panel), or run “Probe &amp; discover” to import them from OpenCode.
      </ErrorNote>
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
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </form>
  );
}
