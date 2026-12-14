import { eq } from 'drizzle-orm';
import type { Execution, Project, Task } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import {
  changedFiles, commitAll, headSha, isAncestor, logSince, revList, statusPorcelain,
} from './ops';

export interface AssociationResult {
  kind: 'ok' | 'intervention';
  shas: string[];
  warning?: string;
  reason?: string;
  details?: Record<string, unknown>;
}

function requireCommit(task: Task): boolean {
  if (task.meta.requireCommit === false) return false;
  if (!task.maintenanceJobId) return true;
  const job = db.select({ meta: t.maintenanceJobs.meta }).from(t.maintenanceJobs)
    .where(eq(t.maintenanceJobs.id, task.maintenanceJobId))
    .get();
  return job?.meta?.requireCommit !== false;
}

export function associateCommits(
  project: Project,
  task: Task,
  execution: Execution | undefined,
): AssociationResult {
  const base = execution?.baseSha ?? null;
  const head = headSha(project.repoPath);
  let shas: string[] = [];

  if (base && head && base !== head) {
    shas = isAncestor(project.repoPath, base, head)
      ? revList(project.repoPath, base, head)
      : logSince(project.repoPath, (execution?.startedAt ?? new Date()).toISOString());
  } else if (!base) {
    shas = logSince(project.repoPath, (execution?.startedAt ?? new Date()).toISOString());
  }

  const dirty = statusPorcelain(project.repoPath) !== '';

  // A run that changed nothing needs no commit and no approval.
  if (shas.length === 0 && !dirty) return { kind: 'ok', shas };

  if (project.config.gitPolicy === 'human_approval') {
    return {
      kind: 'intervention',
      shas: [],
      reason: 'commit_approval_required',
      details: { taskPath: task.path },
    };
  }

  if (project.config.gitPolicy === 'factory_managed' && shas.length === 0) {
    // Stage only paths changed since the execution base — never sweep
    // unrelated mid-run user edits into the task commit with `add -A`.
    const paths = changedFiles(project.repoPath, base);
    const sha = commitAll(project.repoPath, `factory: complete ${task.path}`, paths);
    if (sha) shas = [sha];
  }

  if (project.config.gitPolicy === 'opencode_managed' && shas.length === 0) {
    if (!requireCommit(task)) {
      return { kind: 'ok', shas, warning: 'execution produced uncommitted changes' };
    }
    return {
      kind: 'intervention',
      shas: [],
      reason: 'commit_missing',
      details: { taskPath: task.path, baseSha: base, headSha: head },
    };
  }

  if (shas.length > 0 && dirty) {
    // Commits exist (possibly the user's own mid-run commit) but the tree
    // is still dirty: surface the remainder instead of silently carrying
    // it into the next task.
    return {
      kind: 'ok',
      shas,
      warning: 'uncommitted changes remain in the work tree after this task',
    };
  }
  return { kind: 'ok', shas };
}
