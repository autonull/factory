import { useState } from 'react';
import type { Model } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { ArmedButton, Badge, ErrorNote, MoveButtons, StatusNote, blurInt, formatTime } from '../../lib';

export function ModelRow({ model, index, ids }: {
  model: Model;
  index: number;
  ids: string[];
}) {
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const armed = useArmed();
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
          <MoveButtons
            label={model.identifier}
            busy={action.busy}
            upDisabled={index === 0}
            downDisabled={index === ids.length - 1}
            onMove={move}
          />
        </div>
      </td>
      <td>{model.identifier}</td>
      <td>
        <input
          type="checkbox"
          aria-label={`Enable ${model.identifier}`}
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
          aria-label={`Priority for ${model.identifier}`}
          type="number"
          min={0}
          defaultValue={model.priority}
          title="Selection priority (lower runs first); saved on blur. Clearing the field reverts instead of sending 0."
          onBlur={blurInt(model.priority, 0, (priority) => {
            setSaved(false);
            void action.run(() => call('model.update', { id: model.id, priority }))
              .then((ok) => { if (ok) setSaved(true); });
          })}
        />
        <div className="cell-note">
          <ErrorNote when={action.error}>{action.error}</ErrorNote>
          <StatusNote when={saved && !action.error}>Saved.</StatusNote>
        </div>
      </td>
      <td><Badge value={model.availability} /></td>
      <td className="muted small">{formatTime(model.cooldownUntil)}</td>
      <td>
        <ArmedButton
          armed={armed}
          busy={action.busy}
          label="Remove"
          confirmLabel="Confirm remove"
          title="Remove this model from the queue"
          confirmTitle="Click again to remove this model from the queue"
          onConfirm={() => void action.run(() => call('model.delete', { id: model.id }))}
        />
      </td>
    </tr>
  );
}
