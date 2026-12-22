import type { Database } from 'better-sqlite3';
import PQueue from 'p-queue';
import { type EventFields, type TaskRow, listQueuedTasks } from './store.js';
import { createLogger } from './logger.js';
import { setTaskStatus } from './task-state.js';

const log = createLogger('scheduler');

export type QueuedTask = TaskRow & { repo_path: string };

export interface SchedulerDeps {
  db: Database;
  /** Runs one task to completion; the pipeline holds at most one at a time. */
  run: (task: QueuedTask) => Promise<void>;
  /** True while `taskId` is the task currently executing. */
  isCurrentTask: (taskId: string) => boolean;
  isShuttingDown: () => boolean;
  logEvent: (type: string, fields?: EventFields) => void;
  emitSnapshot: () => void;
}

export interface QueueState {
  paused: boolean;
  queued: number;
  waiting: number;
}

/** Count queued tasks other than `excludeTaskId`; used by fair yielding.
 * Queued tasks for the same plan in the same lane are not rivals: yielding to
 * an identical task only makes the two trade places (livelock), so they do not
 * count when `samePlan` is given. */
export function otherQueuedCount(
  db: Database,
  excludeTaskId: string,
  samePlan?: { projectId: string; planPath: string | null },
): number {
  const rows = db.prepare("SELECT project_id, plan_path FROM tasks WHERE status = 'queued' AND id != ?")
    .all(excludeTaskId) as Array<{ project_id: string; plan_path: string | null }>;
  if (!samePlan?.planPath) return rows.length;
  return rows.filter((row) =>
    !(row.project_id === samePlan.projectId && row.plan_path === samePlan.planPath)).length;
}

/** A long task yields once it passes `maxRunTimeMs` and another task waits. */
export function shouldYieldTask(elapsedMs: number, maxRunTimeMs: number, otherQueued: number): boolean {
  return elapsedMs >= maxRunTimeMs && otherQueued > 0;
}

/**
 * Priority-ordered, single-concurrency pipeline scheduler.
 *
 * `enqueue` deduplicates by task id and reloads the latest row after each run,
 * so queued tasks that changed state while waiting are not run stale.
 */
export function createScheduler(deps: SchedulerDeps) {
  const queue = new PQueue({ concurrency: 1, autoStart: true });
  const activeTaskIds = new Set<string>();
  const pendingEnqueues = new Map<string, QueuedTask>();

  queue.addEventListener('error', (event) => {
    const detail = (event as { detail?: unknown }).detail;
    log.error('[queue] task error: %s', detail instanceof Error ? detail.message : String(detail));
  });

  function queuedRows(): QueuedTask[] {
    return listQueuedTasks(deps.db);
  }

  function enqueue(task: QueuedTask): void {
    if (deps.isShuttingDown()) return;
    if (activeTaskIds.has(task.id)) {
      pendingEnqueues.set(task.id, task);
      return;
    }
    activeTaskIds.add(task.id);
    queue.add(() => deps.run(task))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        log.error('[queue] task=%s failed: %s', task.id, message);
      })
      .finally(() => {
        activeTaskIds.delete(task.id);
        if (!pendingEnqueues.delete(task.id) || deps.isShuttingDown()) return;
        const row = deps.db.prepare(`
          SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
          WHERE t.id = ?
        `).get(task.id) as QueuedTask | undefined;
        if (row) enqueue(row);
      });
  }

  /** Rebuild the in-memory queue from DB order, keeping the running task. */
  function refresh(): void {
    for (const id of [...activeTaskIds]) {
      if (!deps.isCurrentTask(id)) activeTaskIds.delete(id);
    }
    pendingEnqueues.clear();
    queue.clear();
    for (const row of queuedRows()) enqueue(row);
  }

  function pause(): boolean {
    if (queue.isPaused) return false;
    queue.pause();
    deps.logEvent('queue.paused', { payload: { queued: queue.size } });
    deps.emitSnapshot();
    return true;
  }

  function resume(): boolean {
    if (!queue.isPaused) return false;
    queue.start();
    deps.logEvent('queue.resumed', { payload: { queued: queue.size } });
    deps.emitSnapshot();
    return true;
  }

  function state(): QueueState {
    return { paused: queue.isPaused, queued: queue.size, waiting: queue.pending };
  }

  function cancelQueued(projectId?: string): string[] {
    const rows = (projectId
      ? deps.db.prepare("SELECT id FROM tasks WHERE status = 'queued' AND project_id = ?").all(projectId)
      : deps.db.prepare("SELECT id FROM tasks WHERE status = 'queued'").all()) as { id: string }[];
    if (rows.length === 0) return [];
    const now = Date.now();
    const ids = rows.map((row) => row.id);
    deps.db.transaction(() => {
      for (const id of ids) {
        setTaskStatus(deps.db, id, 'stopped', { from: 'queued', updatedAt: now });
        pendingEnqueues.delete(id);
      }
    })();
    deps.logEvent('queue.cancelled', { projectId: projectId ?? null, payload: { count: ids.length, ids } });
    refresh();
    deps.emitSnapshot();
    return ids;
  }

  /** Drop queued work and block new enqueues. Running work finishes on its own. */
  function stopPending(): void {
    pendingEnqueues.clear();
    queue.pause();
    queue.clear();
  }

  function onIdle(): Promise<void> {
    return queue.onIdle();
  }

  return { enqueue, refresh, pause, resume, state, cancelQueued, stopPending, onIdle };
}

export type Scheduler = ReturnType<typeof createScheduler>;
