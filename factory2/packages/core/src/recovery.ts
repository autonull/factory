import type { Database } from 'better-sqlite3';
import type { FactoryConfig } from './config.js';
import { recordEvent, type TaskRow } from './store.js';
import { emit } from './events.js';
import { pidAlive, processGroupAlive, processLooksLikeAgent, killProcessGroupByPid } from './process.js';
import { basename } from 'node:path';
import { setTaskStatus } from './task-state.js';

export type RecoveryOutcome = 'dead' | 'killed' | 'not-agent' | 'survived' | 'no-pid';

export interface RecoveryDeps {
  db: Database;
  config: FactoryConfig;
}

export function shouldReenqueue(outcome: RecoveryOutcome): boolean {
  return outcome !== 'not-agent' && outcome !== 'survived';
}

export function autoResumeAfterTimeout(
  result: { timedOut: boolean } | null | undefined,
  task: Pick<{ kind: string; dispatch: string }, 'kind' | 'dispatch'>,
  timeoutFailures: number,
): boolean {
  return Boolean(result?.timedOut)
    && task.kind === 'plan'
    && task.dispatch !== 'fresh'
    && timeoutFailures <= 1;
}

export function healOnStartup(
  deps: RecoveryDeps,
  enqueue: (task: TaskRow & { repo_path: string }) => void,
): void {
  const markers = new Set(['opencode', basename(deps.config.opencodeBin)]);
  const alive = (pid: number) => pidAlive(pid) || processGroupAlive(pid);
  const sleepSync = (ms: number) => {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  };
  const killOrphan = (pid: number): RecoveryOutcome => {
    if (!alive(pid)) return 'dead';
    if (!processLooksLikeAgent(pid, markers)) return 'not-agent';
    killProcessGroupByPid(pid, 'SIGTERM');
    const deadline = Date.now() + 5_000;
    while (alive(pid) && Date.now() < deadline) sleepSync(100);
    if (alive(pid)) {
      killProcessGroupByPid(pid, 'SIGKILL');
      const killDeadline = Date.now() + 3_000;
      while (alive(pid) && Date.now() < killDeadline) sleepSync(100);
    }
    return alive(pid) ? 'survived' : 'killed';
  };
  const heldTasks = new Map<string, string>();
  const stale = deps.db.prepare("SELECT id, pid, project_id, task_id FROM runs WHERE status = 'running'").all() as unknown as
    Array<{ id: string; pid: number | null; project_id: string; task_id: string }>;
  for (const run of stale) {
    const outcome = run.pid ? killOrphan(run.pid) : 'no-pid';
    if (!shouldReenqueue(outcome)) {
      heldTasks.set(
        run.task_id,
        outcome === 'not-agent'
          ? 'recovered after restart: recorded pid is not the agent'
          : 'recovered after restart: previous agent still running',
      );
    }
    if (outcome !== 'killed') {
      const reason = outcome === 'not-agent'
        ? 'recorded pid does not look like the agent; left alone'
        : outcome === 'survived'
          ? 'recorded agent survived the kill; left alone'
          : outcome === 'dead'
            ? 'recorded pid is already gone'
            : 'no pid recorded';
      const entry = recordEvent(deps.db, 'run.recoverySkipped', {
        projectId: run.project_id,
        taskId: run.task_id,
        runId: run.id,
        level: 'warn',
        payload: { pid: run.pid, reason },
      }, deps.config.eventRetention);
      emit('event', entry);
    }
    deps.db.prepare("UPDATE runs SET status = 'failed', error = 'interrupted by restart', output = COALESCE(output, '') || ?, ended_at = ? WHERE id = ?")
      .run('\n[run.failed] interrupted by restart\n', Date.now(), run.id);
  }
  const now = Date.now();
  const running = deps.db.prepare("SELECT id FROM tasks WHERE status = 'running'").all() as { id: string }[];
  for (const { id } of running) {
    setTaskStatus(deps.db, id, 'queued', { from: 'running', updatedAt: now });
  }
  for (const [taskId, error] of heldTasks) {
    setTaskStatus(deps.db, taskId, 'failed', { from: ['running', 'queued'], error, updatedAt: now });
  }
  // Re-enqueue queued tasks
  const pending = deps.db.prepare(`
    SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
    WHERE t.status = 'queued' ORDER BY t.priority, t.created_at
  `).all() as unknown as Array<TaskRow & { repo_path: string }>;
  for (const task of pending) enqueue(task);
}