import type { Execution, Project, Turn } from '@factory/shared';
import { jobMetaForJobId } from '../maintenance/service';
import {
  changedFiles, commitAll, executionCommits, headSha, statusPorcelain,
} from './ops';

interface AssociationResult {
  kind: 'ok' | 'intervention';
  shas: string[];
  warning?: string;
  reason?: string;
  details?: Record<string, unknown>;
}

/**
 * Commits an execution produced (rev-list/log since its start), and
 * when it produced none but the tree is dirty, commits the leftovers
 * scoped to paths changed since the execution base — never a blind
 * `add -A` sweep of unrelated mid-run user edits. Shared by the
 * factory_managed/trunk completion path and human-approval commit.
 */
export function commitExecutionLeftovers(
  project: Project,
  execution: Execution | null | undefined,
  message: string,
): string[] {
  const base = execution?.baseSha ?? null;
  const head = headSha(project.repoPath);
  const since = (execution?.startedAt ?? new Date()).toISOString();
  let shas = executionCommits(project.repoPath, base, since, head);
  if (shas.length === 0 && statusPorcelain(project.repoPath) !== '') {
    const paths = changedFiles(project.repoPath, base);
    const sha = commitAll(project.repoPath, message, paths);
    if (sha) shas = [sha];
  }
  return shas;
}

function requireCommit(task: Turn): boolean {
  if (task.meta.requireCommit === false) return false;
  if (!task.maintenanceJobId) return true;
  return jobMetaForJobId(task.maintenanceJobId)?.requireCommit !== false;
}

export function associateCommits(
  project: Project,
  task: Turn,
  execution: Execution | undefined,
): AssociationResult {
  const base = execution?.baseSha ?? null;
  const head = headSha(project.repoPath);
  const since = (execution?.startedAt ?? new Date()).toISOString();
  let shas = executionCommits(project.repoPath, base, since, head);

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

  if ((project.config.gitPolicy === 'factory_managed'
    || project.config.gitPolicy === 'trunk') && shas.length === 0) {
    shas = commitExecutionLeftovers(project, execution, `factory: complete ${task.path}`);
    // The leftovers are committed now; don't follow with the stale
    // "uncommitted changes remain" warning from the pre-commit probe.
    if (shas.length > 0) return { kind: 'ok', shas };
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
