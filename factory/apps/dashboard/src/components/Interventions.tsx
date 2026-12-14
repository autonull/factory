import type { Intervention } from '@factory/shared';
import { useAction } from '../hooks';
import { call } from '../realtime';
import { Badge, formatTime } from '../lib';

export function Interventions({
  items,
  title = 'Interventions',
}: {
  items: Intervention[];
  title?: string;
}) {
  const action = useAction();
  if (items.length === 0) return null;
  return (
    <section className="panel">
      <h2>{title}</h2>
      <table>
        <thead><tr><th>Reason</th><th>Task</th><th>Created</th><th /></tr></thead>
        <tbody>
          {items.map((intervention) => (
            <tr key={intervention.id}>
              <td><Badge value={intervention.reason} /></td>
              <td className="small muted">{intervention.taskId ?? '—'}</td>
              <td className="small muted">{formatTime(intervention.createdAt)}</td>
              <td>
                <button
                  disabled={action.busy}
                  onClick={() => void action.run(() => call('intervention.resolve', {
                    id: intervention.id,
                    status: 'resolved',
                  }))}
                >
                  Resolve
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {action.error ? <div className="error small">{action.error}</div> : null}
    </section>
  );
}
