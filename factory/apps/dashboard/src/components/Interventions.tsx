import { useState } from 'react';
import type { Intervention } from '@factory/shared';
import { useAction } from '../hooks';
import { call } from '../realtime';
import { useFactoryStore } from '../store';
import { formatTime, reasonLabel, taskLabel } from '../lib';

function detailLines(intervention: Intervention): string[] {
  const details = intervention.details ?? {};
  const lines: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (['reason', 'taskId', 'taskPath'].includes(key)) continue;
    if (Array.isArray(value)) {
      if (value.length > 0) lines.push(`${key}: ${value.slice(0, 8).join(', ')}${value.length > 8 ? '…' : ''}`);
    } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      lines.push(`${key}: ${String(value)}`);
    }
    if (lines.length >= 3) break;
  }
  return lines;
}

export function Interventions({
  items,
  title = 'Interventions',
}: {
  items: Intervention[];
  title?: string;
}) {
  const action = useAction();
  const snapshot = useFactoryStore((state) => state.snapshot);
  const [confirmDismissId, setConfirmDismissId] = useState<string>();
  const [confirmResolveId, setConfirmResolveId] = useState<string>();
  if (items.length === 0) return null;
  const resolve = (id: string, status: 'resolved' | 'dismissed') => {
    setConfirmDismissId(undefined);
    setConfirmResolveId(undefined);
    void action.run(() => call('intervention.resolve', { id, status }));
  };
  return (
    <section className="panel">
      <h2>{title}</h2>
      <table>
        <thead><tr><th>Reason</th><th>Project / task</th><th>Created</th><th /></tr></thead>
        <tbody>
          {items.map((intervention) => {
            const project = snapshot?.projects.find((candidate) => candidate.id === intervention.projectId);
            const task = intervention.taskId
              ? snapshot?.tasksByProject[intervention.projectId]?.find(
                (candidate) => candidate.id === intervention.taskId,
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
                  <span className="badge bad">⚠ {reasonLabel(intervention.reason)}</span>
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
                    <a href={`#/projects/${project.id}`} title={`Open ${project.name} lane`}>
                      {project.name}
                    </a>
                  ) : '—'}
                  <span className="muted">
                    {' · '}
                    {task ? taskLabel(task) : String(intervention.details?.taskPath ?? '—')}
                  </span>
                </td>
                <td className="small muted">{formatTime(intervention.createdAt)}</td>
                <td>
                  <div className="row">
                    {confirmResolveId === intervention.id ? (
                      <button
                        className="danger"
                        disabled={action.busy}
                        onClick={() => resolve(intervention.id, 'resolved')}
                      >
                        {isCommitApproval ? 'Confirm approve & commit' : 'Confirm resolve & requeue'}
                      </button>
                    ) : (
                      <button
                        disabled={action.busy}
                        onClick={() => {
                          setConfirmDismissId(undefined);
                          setConfirmResolveId(intervention.id);
                        }}
                      >
                        {isCommitApproval ? 'Approve & commit' : 'Resolve & requeue'}
                      </button>
                    )}
                    {confirmDismissId === intervention.id ? (
                      <button
                        disabled={action.busy}
                        className="danger"
                        onClick={() => resolve(intervention.id, 'dismissed')}
                      >
                        Confirm abandon
                      </button>
                    ) : (
                      <button
                        disabled={action.busy}
                        onClick={() => { setConfirmResolveId(undefined); setConfirmDismissId(intervention.id); }}
                      >
                        Dismiss
                      </button>
                    )}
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
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
    </section>
  );
}
