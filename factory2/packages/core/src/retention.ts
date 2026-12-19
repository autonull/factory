import type { Database } from 'better-sqlite3';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionPolicy {
  /** Runs/events older than this are pruned; 0 disables pruning. */
  runRetentionDays: number;
  /** Optional separate event window; defaults to `runRetentionDays`. */
  eventRetentionDays?: number;
}

export interface RetentionRun {
  id: string;
  task_id: string;
  status: string;
  started_at: number;
}

export interface RetentionResult {
  runsDeleted: number;
  eventsDeleted: number;
  kept: number;
}

/**
 * Old runs may be pruned, except: the newest run of every task, anything newer
 * than the retention window, and any run still marked `running`.
 */
export function selectRunsToPrune<T extends RetentionRun>(
  runs: readonly T[],
  now: number,
  policy: Pick<RetentionPolicy, 'runRetentionDays'>,
): T[] {
  if (policy.runRetentionDays <= 0) return [];
  const cutoff = now - policy.runRetentionDays * DAY_MS;
  const newest = new Map<string, T>();
  for (const run of runs) {
    const current = newest.get(run.task_id);
    if (!current || run.started_at > current.started_at) newest.set(run.task_id, run);
  }
  return runs.filter((run) => run.status !== 'running'
    && run.started_at < cutoff
    && newest.get(run.task_id)?.id !== run.id);
}

/** Delete only policy-selected runs and expired events; return counts. */
export function pruneHistory(
  db: Database,
  policy: RetentionPolicy,
  now = Date.now(),
): RetentionResult {
  if (policy.runRetentionDays <= 0) return { runsDeleted: 0, eventsDeleted: 0, kept: 0 };
  const runs = db.prepare('SELECT id, task_id, status, started_at FROM runs')
    .all() as unknown as RetentionRun[];
  const prune = selectRunsToPrune(runs, now, policy);
  let runsDeleted = 0;
  if (prune.length > 0) {
    const remove = db.prepare('DELETE FROM runs WHERE id = ?');
    db.transaction(() => {
      for (const run of prune) runsDeleted += remove.run(run.id).changes;
    })();
  }
  const eventDays = policy.eventRetentionDays ?? policy.runRetentionDays;
  const eventsDeleted = eventDays > 0
    ? db.prepare('DELETE FROM events WHERE ts < ?').run(now - eventDays * DAY_MS).changes
    : 0;
  return { runsDeleted, eventsDeleted, kept: runs.length - runsDeleted };
}
