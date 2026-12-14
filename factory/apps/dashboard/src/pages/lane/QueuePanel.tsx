import { useRef, useState } from 'react';
import { ACTIVE_TASK_STATUSES, type Project, type Task } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { Badge, taskLabel } from '../../lib';

export function QueuePanel({
  project,
  tasks,
  candidates,
  candidatesError,
}: {
  project: Project;
  tasks: Task[];
  candidates: string[];
  candidatesError?: string;
}) {
  const action = useAction();
  const [path, setPath] = useState('');
  const [dragTaskId, setDragTaskId] = useState<string>();
  const [overTaskId, setOverTaskId] = useState<string>();
  const pending = tasks.filter((task) => task.status === 'pending')
    .toSorted((a, b) => a.queuePosition - b.queuePosition);
  const active = tasks.filter((task) => !['pending', 'completed', 'skipped'].includes(task.status));
  const history = tasks.filter((task) => task.status === 'completed')
    .toSorted((a, b) => b.queuePosition - a.queuePosition).slice(0, 5);
  // Backend contracts differ per method: task.reorder wants
  // { projectId, taskId, position }; task.retry/skip/delete read the task
  // id from `id` (see ws/methods.ts). Passing { id: project.id, taskId }
  // here silently broke ↑↓/Retry/Skip/Remove before.
  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, params));
  };
  // Two-step confirm for Skip/Remove (one-click misclicks on mobile used
  // to destroy queued work irreversibly), plus focus restore to the queue
  // container after a row disappears under the keyboard user.
  const { isArmed, arm } = useArmed();
  const queueRef = useRef<HTMLDivElement>(null);
  const confirmed = (kind: 'skip' | 'delete', task: Task) => {
    arm(() => {
      void action.run(() => call(
        kind === 'skip' ? 'task.skip' : 'task.delete',
        { id: task.id },
      )).then((ok) => {
        if (ok) queueRef.current?.focus({ preventScroll: true });
      });
    }, `${kind}:${task.id}`);
  };
  const reorder = (taskId: string, position: number) => {
    control('task.reorder', { projectId: project.id, taskId, position });
  };
  const add = (value: string) => {
    void action.run(() => call('task.create', { projectId: project.id, path: value }))
      .then((ok) => {
        if (ok) setPath('');
      });
  };
  const addAll = () => {
    void action.run(() => call('task.createMany', { projectId: project.id, paths: candidates }));
  };

  const dropTask = (target: Task, index: number) => {
    if (!dragTaskId || dragTaskId === target.id || index < 0) return;
    // Backend position is the index in the pending list without the dragged
    // task; dropping onto a row takes that row's position (see reorderTasks).
    reorder(dragTaskId, index);
  };
  const clearDrag = () => { setDragTaskId(undefined); setOverTaskId(undefined); };

  const row = (task: Task, index: number) => (
    <tr
      key={task.id}
      className={[
        task.status === 'pending' && dragTaskId === task.id ? 'queue-dragging' : '',
        task.status === 'pending' && overTaskId === task.id && dragTaskId !== task.id ? 'queue-drag-over' : '',
      ].filter(Boolean).join(' ') || undefined}
      onDragOver={task.status === 'pending' && dragTaskId && dragTaskId !== task.id ? (event) => {
        event.preventDefault();
        setOverTaskId(task.id);
      } : undefined}
      onDrop={task.status === 'pending' ? (event) => {
        event.preventDefault();
        dropTask(task, index);
        clearDrag();
      } : undefined}
    >
      <td className="small muted">
        {task.status === 'pending' ? (
          <span
            className="queue-grip"
            draggable={!action.busy}
            title="Drag to reorder"
            aria-hidden="true"
            onDragStart={(event) => {
              setDragTaskId(task.id);
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', task.id);
            }}
            onDragEnd={clearDrag}
          >
            ⋮⋮
          </span>
        ) : null}
        {index >= 0 ? index + 1 : '—'}
      </td>
      <td>
        {taskLabel(task)}
        {task.kind === 'maintenance' && task.path !== taskLabel(task) ? (
          <span className="small muted"> · {task.path}</span>
        ) : null}
        <span className="small muted"> · {task.kind === 'todo' ? 'plan' : 'prompt'}</span>
      </td>
      <td><Badge value={task.status} /></td>
      <td className="small muted">{task.continuationCount + task.failureCount} tries</td>
      <td className="small muted">{task.meta.lastProgress ?? '—'}</td>
      <td>
        <div className="row queue-actions">
          {task.status === 'pending' ? (
            <>
              <button disabled={action.busy || index <= 0} title="Move up" aria-label={`Move ${taskLabel(task)} up`} onClick={() => reorder(task.id, index - 1)}>↑</button>
              <button disabled={action.busy || index < 0 || index >= pending.length - 1} title="Move down" aria-label={`Move ${taskLabel(task)} down`} onClick={() => reorder(task.id, index + 1)}>↓</button>
            </>
          ) : null}
          {['blocked', 'failed', 'skipped'].includes(task.status) ? (
            <button disabled={action.busy} onClick={() => control('task.retry', { id: task.id })}>Retry</button>
          ) : null}
          {/* Skip/Remove are refused while an execution is in flight (the
              backend 409s); offering them on the running row only misled. */}
          {['pending', 'blocked', 'failed', 'paused'].includes(task.status) ? (
            <button
              disabled={action.busy}
              className={isArmed(`skip:${task.id}`) ? 'danger' : undefined}
              title="Skip this task (does not stop a running execution)"
              onClick={() => confirmed('skip', task)}
            >
              {isArmed(`skip:${task.id}`) ? 'Confirm skip' : 'Skip'}
            </button>
          ) : null}
          {!ACTIVE_TASK_STATUSES.includes(task.status) && !task.currentExecutionId ? (
            <button
              disabled={action.busy}
              className={isArmed(`delete:${task.id}`) ? 'danger' : undefined}
              onClick={() => confirmed('delete', task)}
            >
              {isArmed(`delete:${task.id}`) ? 'Confirm remove' : 'Remove'}
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );

  return (
    <div ref={queueRef} tabIndex={-1}>
      {candidatesError ? (
        <p className="error small" role="alert">
          Plan detection failed ({candidatesError}) — type a plan path manually below.
        </p>
      ) : null}
      <form
        className="queue-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) add(path.trim());
        }}
      >
        <input
          list="queue-plans"
          aria-label="Plan file to add"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          placeholder="Add a plan file, e.g. TODO.md"
        />
        <datalist id="queue-plans">
          {candidates.map((file) => <option key={file} value={file} />)}
        </datalist>
        <button disabled={action.busy || !path.trim()}>Add plan</button>
        {candidates.length > 0 ? (
          <button
            type="button"
            disabled={action.busy}
            title={`Queue every detected plan not already queued: ${candidates.join(', ')}`}
            onClick={addAll}
          >
            Add all {candidates.length}
          </button>
        ) : null}
      </form>
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
      {pending.length > 1 ? (
        <div className="muted small queue-hint">Drag ⋮⋮ to reorder, or use ↑ ↓.</div>
      ) : null}
      {pending.length === 0 && active.length === 0 ? (
        <div className="empty">Queue is empty — paste a prompt in the composer above, add a plan file, or press ▶ Summarize status.</div>
      ) : (
        <table>
          <thead><tr><th>#</th><th>Work</th><th>Status</th><th>Attempts</th><th>Progress</th><th /></tr></thead>
          <tbody>
            {active.map((task) => row(task, -1))}
            {pending.map((task, index) => row(task, index))}
          </tbody>
        </table>
      )}
      {history.length > 0 ? (
        <details>
          <summary className="small muted">Recently completed</summary>
          <table>
            <tbody>{history.map((task) => row(task, -1))}</tbody>
          </table>
        </details>
      ) : null}
    </div>
  );
}
