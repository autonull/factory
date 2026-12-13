import type { Execution, Project, Task } from '@factory/shared';
import { commitAll, headSha, isAncestor, logSince, revList, statusPorcelain } from './ops';

export interface AssociationResult {
  kind: 'ok' | 'intervention';
  shas: string[];
  warning?: string;
  reason?: string;
  details?: Record<string, unknown>;
}

export function associateCommits(
  project: Project,
  task: Task,
  execution: Execution | undefined,
): AssociationResult {
  if (project.config.gitPolicy === 'human_approval') {
    return {
      kind: 'intervention',
      shas: [],
      reason: 'commit_approval_required',
      details: { taskPath: task.path },
    };
  }

  const base = execution?.baseSha ?? null;
  const head = headSha(project.repoPath);
  let shas: string[] = [];
  let warning: string | undefined;

  if (base && head && base !== head) {
    if (isAncestor(project.repoPath, base, head)) {
      shas = revList(project.repoPath, base, head);
    } else {
      shas = logSince(project.repoPath, (execution?.startedAt ?? new Date()).toISOString());
    }
  } else if (base && head === base) {
    if (statusPorcelain(project.repoPath)) {
      warning = 'execution produced uncommitted changes';
    }
  } else {
    shas = logSince(
      project.repoPath,
      (execution?.startedAt ?? new Date()).toISOString(),
    );
  }

  if (project.config.gitPolicy === 'factory_managed' && shas.length === 0) {
    const sha = commitAll(project.repoPath, `factory: complete ${task.path}`);
    if (sha) shas = [sha];
  }

  if (project.config.gitPolicy === 'opencode_managed' && shas.length === 0) {
    return {
      kind: 'intervention',
      shas: [],
      reason: 'commit_missing',
      details: { taskPath: task.path, baseSha: base, headSha: head, warning },
    };
  }

  return { kind: 'ok', shas, warning };
}
