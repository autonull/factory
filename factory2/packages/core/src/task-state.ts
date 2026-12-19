import type { Database } from 'better-sqlite3';
import type { Dispatch, TaskStatus } from './store.js';

/**
 * Task lifecycle: pending (created) -> queued (waiting) -> running ->
 * done/failed/stopped. Failed, stopped, and done rows can be re-queued.
 */
export const TASK_STATUSES = ['pending', 'queued', 'running', 'done', 'failed', 'stopped'] as const;

const TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pending: ['queued', 'stopped'],
  queued: ['running', 'done', 'failed', 'stopped'],
  running: ['done', 'failed', 'stopped', 'queued'],
  done: [],
  failed: ['queued'],
  stopped: ['queued'],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isRetryable(status: TaskStatus): boolean {
  return status === 'failed' || status === 'stopped';
}

export function isRemovable(status: TaskStatus): boolean {
  return status !== 'running';
}

export interface TaskStatusUpdate {
  /** Only apply when the row is in one of these states. */
  from?: TaskStatus | readonly TaskStatus[];
  error?: string | null;
  dispatch?: Dispatch;
  updatedAt?: number;
  /** Skip the lifecycle check; use only for recovery paths. */
  force?: boolean;
}

/**
 * Apply one validated state change. Returns the number of rows changed, which
 * mirrors `db.prepare(...).run().changes`: 0 means a guard rejected the update.
 */
export function setTaskStatus(
  db: Database,
  taskId: string,
  to: TaskStatus,
  options: TaskStatusUpdate = {},
): number {
  const from = options.from === undefined
    ? null
    : Array.isArray(options.from)
      ? options.from
      : [options.from as TaskStatus];
  const current = db.prepare('SELECT status FROM tasks WHERE id = ?').get(taskId) as
    { status: TaskStatus } | undefined;
  if (!current) return 0;
  if (from && !from.includes(current.status)) return 0;
  if (!options.force && !canTransition(current.status, to)) return 0;

  const sets = ['status = ?'];
  const params: Array<string | number | null> = [to];
  if (options.error !== undefined) {
    sets.push('error = ?');
    params.push(options.error);
  }
  if (options.dispatch) {
    sets.push('dispatch = ?');
    params.push(options.dispatch);
  }
  sets.push('updated_at = ?');
  params.push(options.updatedAt ?? Date.now());
  params.push(taskId);
  const guard = from ? ` AND status IN (${from.map(() => '?').join(', ')})` : '';
  params.push(...(from ?? []));
  return db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?${guard}`).run(...params).changes;
}
