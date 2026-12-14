import { useState } from 'react';
import type { Model } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { Badge, ErrorNote, StatusNote, formatTime } from '../../lib';

export function ModelRow({ model, index, ids }: {
  model: Model;
  index: number;
  ids: string[];
}) {
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const { isArmed, arm } = useArmed();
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
        <ErrorNote when={action.error}>{action.error}</ErrorNote>
        <StatusNote when={saved && !action.error}>Saved.</StatusNote>
      </td>
      <td><Badge value={model.availability} /></td>
      <td className="muted small">{formatTime(model.cooldownUntil)}</td>
      <td>
        <button
          disabled={action.busy}
          className={isArmed() ? 'danger' : undefined}
          title={isArmed()
            ? 'Click again to remove this model from the queue'
            : 'Remove this model from the queue'}
          onClick={() => arm(() => void action.run(() => call('model.delete', { id: model.id })))}
        >
          {isArmed() ? 'Confirm remove' : 'Remove'}
        </button>
      </td>
    </tr>
  );
}
