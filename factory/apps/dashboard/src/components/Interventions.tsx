import type { Intervention, InterventionDecision } from '@factory/shared';
import { useAction, useArmed } from '../hooks';
import { call } from '../realtime';
import { useFactoryStore } from '../store';
import { ArmedButton, Badge, ErrorNote, formatTime, laneHref, reasonLabel, turnLabel } from '../lib';

function detailLines(intervention: Intervention): string[] {
  const details = intervention.details ?? {};
  const lines: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (['reason', 'turnId', 'taskPath'].includes(key)) continue;
    if (Array.isArray(value)) {
      if (value.length > 0) lines.push(`${key}: ${value.slice(0, 8).join(', ')}${value.length > 8 ? '…' : ''}`);
    } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      lines.push(`${key}: ${String(value)}`);
    }
    if (lines.length >= 3) break;
  }
  return lines;
}

export function Interventions({ items }: { items: Intervention[] }) {
  const action = useAction();
  const snapshot = useFactoryStore((state) => state.snapshot);
  const armed = useArmed();
  if (items.length === 0) return null;
  // No explicit disarm needed: useArmed.arm disarms before invoking
  // the confirm action, and resolve is only called from ArmedButtons.
  const resolve = (id: string, status: InterventionDecision) => {
    void action.run(() => call('intervention.resolve', { id, status }));
  };
  return (
    <section className="panel">
      <h2>Interventions</h2>
      <table className="stack-table">
        <thead><tr><th>Reason</th><th>Project / task</th><th className="hide-mobile">Created</th><th aria-label="Actions" /></tr></thead>
        <tbody>
          {items.map((intervention) => {
            const project = snapshot?.projects.find((candidate) => candidate.id === intervention.projectId);
            const task = intervention.turnId
              ? snapshot?.turnsByProject[intervention.projectId]?.find(
                (candidate) => candidate.id === intervention.turnId,
              )
              : undefined;
            // Dirty-worktree blocks name the exact files to clean: show
            // the full stored list inline (backend caps it at 50), not
            // the generic 8-file truncation in detailLines.
            const dirtyFiles = intervention.reason === 'dirty_worktree'
              && Array.isArray(intervention.details?.dirtyFiles)
              ? intervention.details.dirtyFiles.filter(
                (file): file is string => typeof file === 'string',
              )
              : [];
            const lines = dirtyFiles.length > 0
              ? detailLines(intervention).filter((line) => !line.startsWith('dirtyFiles:'))
              : detailLines(intervention);
            const isCommitApproval = intervention.reason === 'commit_approval_required';
            return (
              <tr key={intervention.id}>
                <td>
                  <Badge value="blocked" label={reasonLabel(intervention.reason)} />
                  {lines.length > 0 ? (
                    <div className="small muted">{lines.join(' · ')}</div>
                  ) : null}
                  {dirtyFiles.length > 0 ? (
                    <div className="small dirty-file-list">
                      <span className="muted">
                        {dirtyFiles.length} dirty file{dirtyFiles.length === 1 ? '' : 's'} — clean these, then resolve:
                      </span>
                      <ul>
                        {dirtyFiles.map((file, index) => (
                          <li key={`${file}-${index}`}><code>{file}</code></li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </td>
                <td className="small">
                  {project ? (
                    <a href={laneHref(project.id)} title={`Open ${project.name} lane`}>
                      {project.name}
                    </a>
                  ) : '—'}
                  <span className="muted">
                    {' · '}
                    {task ? turnLabel(task) : String(intervention.details?.taskPath ?? '—')}
                  </span>
                </td>
                <td className="small muted hide-mobile">{formatTime(intervention.createdAt)}</td>
                <td>
                  <div className="row">
                    <ArmedButton
                      armed={armed}
                      armKey={`resolve:${intervention.id}`}
                      busy={action.busy}
                      label={isCommitApproval ? 'Approve & commit' : 'Resolve & requeue'}
                      confirmLabel={isCommitApproval ? 'Confirm approve & commit' : 'Confirm resolve & requeue'}
                      onConfirm={() => resolve(intervention.id, 'resolved')}
                    />
                    <ArmedButton
                      armed={armed}
                      armKey={`dismiss:${intervention.id}`}
                      busy={action.busy}
                      label="Dismiss"
                      confirmLabel="Confirm abandon"
                      onConfirm={() => resolve(intervention.id, 'dismissed')}
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">
        Resolve re-queues the task as pending (clean the work tree first if a dirty
        tree is the cause). Dismiss abandons the task — Retry it from the lane Queue
        to run it again.
      </p>
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </section>
  );
}
