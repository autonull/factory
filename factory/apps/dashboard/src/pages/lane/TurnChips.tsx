import { ACTIVE_TURN_STATUSES, type Project, type Turn } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { ArmedButton, Badge, ErrorNote, MoveButtons, turnLabel } from '../../lib';

/**
 * Queue list (`.10` R8 queue management): waiting tasks in dispatch
 * order with reorder + armed remove, plus attention-needing tasks with
 * Retry/Remove. Renders inside the Queue panel; plan starters and new
 * prompts live in the PromptLine below it.
 */
export function TurnChips({ project, turns }: { project: Project; turns: Turn[] }) {
  const action = useAction();
  const armed = useArmed();
  const pending = turns.filter((turn) => turn.status === 'pending')
    .toSorted((a, b) => a.queuePosition - b.queuePosition);
  const attention = turns.filter((turn) =>
    ['blocked', 'failed', 'paused', 'skipped'].includes(turn.status));
  if (pending.length === 0 && attention.length === 0) return null;

  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, params));
  };
  const reorder = (turnId: string, position: number) => {
    control('turn.reorder', { projectId: project.id, turnId, position });
  };
  const remove = (turn: Turn) => {
    void action.run(() => call('turn.delete', { id: turn.id }));
  };

  return (
    <div className="stack turn-chips" aria-label="Queued tasks">
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
      {pending.length > 0 ? (
        <div className="queue-group">
          <div className="muted small queue-group-label">Waiting ({pending.length})</div>
          {pending.map((turn, index) => (
            <div className="queue-item" key={turn.id}>
              <span className="queue-item-pos muted small">#{index + 1}</span>
              <span className="turn-chip-label" title={turnLabel(turn)}>{turnLabel(turn)}</span>
              <MoveButtons
                label={turnLabel(turn)}
                busy={action.busy}
                upDisabled={index <= 0}
                downDisabled={index >= pending.length - 1}
                onMove={(delta) => reorder(turn.id, index + delta)}
              />
              <ArmedButton
                armed={armed}
                armKey={`delete:${turn.id}`}
                busy={action.busy}
                className="small-btn"
                label="Remove"
                confirmLabel="Confirm remove"
                title="Remove this queued task"
                onConfirm={() => remove(turn)}
              />
            </div>
          ))}
        </div>
      ) : null}
      {attention.map((turn) => (
        <div className="queue-item queue-attention" key={turn.id}>
          <Badge value={turn.status} />
          <span className="turn-chip-label" title={turnLabel(turn)}>{turnLabel(turn)}</span>
          {['blocked', 'failed', 'skipped'].includes(turn.status) ? (
            <button type="button" disabled={action.busy} onClick={() => control('turn.retry', { id: turn.id })}>Retry</button>
          ) : null}
          {!ACTIVE_TURN_STATUSES.includes(turn.status) && !turn.currentExecutionId ? (
            <ArmedButton
              armed={armed}
              armKey={`delete:${turn.id}`}
              busy={action.busy}
              className="small-btn"
              label="Remove"
              confirmLabel="Confirm remove"
              title="Remove this task"
              onConfirm={() => remove(turn)}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}
