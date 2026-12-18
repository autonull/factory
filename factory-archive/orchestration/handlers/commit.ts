import type {
  Project,
} from '@factory/shared';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { latestContinueExecution, loadTurn, patchTurnMeta } from '../../db/queries';
import { eventLog } from '../../events/log';
import { associateCommits } from '../../git/associate';
import { transition } from '../transitions';
import * as t from '../../db/schema';
import { endLaneSessionForHandoff } from '../../sessions/service';
import { enqueueFreshHandoffTurn, enqueueNextPlanTurn } from '../../turns/service';
import { clearCurrent, clearCurrentExecution, createIntervention, setTurnStatus } from './shared';
import { selectNextWork } from './prepare';

export async function onCommitting(project: Project) {
  const task = loadTurn(project.currentTurnId);
  if (!task) return transition(project.id, 'committing', 'advancing');

  const execution = latestContinueExecution(project.id, task.id);
  const result = associateCommits(project, task, execution);
  if (result.kind === 'intervention') {
    await createIntervention(project, {
      reason: result.reason ?? 'commit_intervention',
      turnId: task.id,
      ...result.details,
    });
    return transition(project.id, 'committing', 'blocked');
  }

  if (result.warning) {
    eventLog.append({
      projectId: project.id,
      type: 'commit.warning',
      level: 'warn',
      payload: { turnId: task.id, warning: result.warning },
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
      payload: { turnId: task.id, executionId: execution?.id ?? null },
    });
  }
  patchTurnMeta(task.id, { commits: result.shas, commitWarning: result.warning });
  if (execution && result.shas.length > 0) {
    db.update(t.executions).set({
      meta: { ...execution.meta, commits: result.shas },
    }).where(eq(t.executions.id, execution.id)).run();
  }
  clearCurrentExecution(project);
  transition(project.id, 'committing', 'advancing');
}

export async function onAdvancing(project: Project) {
  const task = loadTurn(project.currentTurnId);
  if (task) {
    setTurnStatus(task.id, 'completed', { currentExecutionId: null });
    if (task.maintenanceJobId) {
      db.update(t.maintenanceJobs).set({
        lastRunAt: new Date(),
        executionCount: sql`${t.maintenanceJobs.executionCount} + 1`,
      }).where(eq(t.maintenanceJobs.id, task.maintenanceJobId)).run();
    }
    // A plan may take several runs; at 100% its task completes and
    // proceeds to the next plan in the TODO<N>.md sequence on disk
    // (queued Fresh/continue-plan unless a turn already exists).
    if (task.kind === 'todo') {
      enqueueNextPlanTurn(project.id, task.path);
    }
    // Agent-curated wrap-up completed (`.8` S5): end the lane session
    // and seed the Fresh turn on the highest plan file now on disk —
    // the file the wrap-up turn wrote (or created in sequence).
    if (task.meta.flavor === 'wrap-up') {
      endLaneSessionForHandoff(project.id);
      enqueueFreshHandoffTurn(project.id);
      eventLog.append({
        projectId: project.id,
        type: 'session.handoff',
        payload: { mode: 'agent', turnId: task.id },
      });
    }
  }
  clearCurrent(project);

  const more = selectNextWork({
    ...project,
    currentTurnId: null,
    currentExecutionId: null,
  }) !== null;
  transition(project.id, 'advancing', more ? 'selecting' : 'finished');
}
