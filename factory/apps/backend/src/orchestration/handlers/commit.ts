import type {
  Project,
} from '@factory/shared';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { latestContinueExecution, loadTask, patchTaskMeta } from '../../db/queries';
import { eventLog } from '../../events/log';
import { executions } from '../../executions/service';
import { associateCommits } from '../../git/associate';
import { transition } from '../transitions';
import * as t from '../../db/schema';
import { createIntervention, setTaskStatus } from './shared';
import { selectNextWork } from './prepare';

export async function onCommitting(project: Project) {
  const task = loadTask(project.currentTaskId);
  if (!task) return transition(project.id, 'committing', 'advancing');

  const execution = latestContinueExecution(project.id, task.id);
  const result = associateCommits(project, task, execution);
  if (result.kind === 'intervention') {
    await createIntervention(project, {
      reason: result.reason ?? 'commit_intervention',
      taskId: task.id,
      ...result.details,
    });
    return transition(project.id, 'committing', 'blocked');
  }

  if (result.warning) {
    eventLog.append({
      projectId: project.id,
      type: 'commit.warning',
      level: 'warn',
      payload: { taskId: task.id, warning: result.warning },
    });
  }
  if (result.shas.length === 0) {
    // Honest completion reporting: a clean no-op run is valid (audits,
    // quick prompts), but "completed" with zero commits must be visible
    // as such — otherwise a prompt job that silently did nothing reads
    // as a success in the queue history.
    eventLog.append({
      projectId: project.id,
      type: 'commit.no_changes',
      level: 'info',
      payload: { taskId: task.id, executionId: execution?.id ?? null },
    });
  }
  patchTaskMeta(task.id, { commits: result.shas, commitWarning: result.warning });
  if (execution && result.shas.length > 0) {
    db.update(t.executions).set({
      meta: { ...execution.meta, commits: result.shas },
    }).where(eq(t.executions.id, execution.id)).run();
  }
  db.update(t.projects)
    .set({ currentExecutionId: null, updatedAt: new Date() })
    .where(eq(t.projects.id, project.id))
    .run();
  transition(project.id, 'committing', 'advancing');
}

export async function onAdvancing(project: Project) {
  const task = loadTask(project.currentTaskId);
  if (task) {
    setTaskStatus(task.id, 'completed');
    db.update(t.tasks).set({
      currentExecutionId: null,
      updatedAt: new Date(),
    }).where(eq(t.tasks.id, task.id)).run();
    if (task.maintenanceJobId) {
      db.update(t.maintenanceJobs).set({
        lastRunAt: new Date(),
        executionCount: sql`${t.maintenanceJobs.executionCount} + 1`,
      }).where(eq(t.maintenanceJobs.id, task.maintenanceJobId)).run();
    }
  }
  db.update(t.projects).set({
    currentTaskId: null,
    currentExecutionId: null,
    currentVerificationRunId: null,
    updatedAt: new Date(),
  }).where(eq(t.projects.id, project.id)).run();

  const more = selectNextWork({
    ...project,
    currentTaskId: null,
    currentExecutionId: null,
  }) !== null;
  transition(project.id, 'advancing', more ? 'selecting' : 'finished');
}
