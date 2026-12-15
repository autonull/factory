import { resolveConfigAgent } from '@factory/shared';
import type { Execution, Project, Task } from '@factory/shared';
import { isFile, readTail } from '../files';
import { findActiveExecution, latestContinueExecution, patchTaskMeta } from '../db/queries';
import { executions } from '../executions/service';
import { headSha } from '../git/ops';
import { selector } from '../models/selector';

interface ReviewVerdict {
  outcome: 'approved' | 'changes_requested' | 'missing';
  feedback?: string;
}

export async function beginReview(
  project: Project,
  task: Task,
): Promise<Execution | null> {
  const active = findActiveExecution(project.id);
  if (active && active.template === 'review') return active;

  const selection = selector.select(project);
  if (!selection) return null;

  const previous = latestContinueExecution(project.id, task.id);
  const execution = await executions.createReserved(selection, {
    projectId: project.id,
    taskId: task.id,
    // Fork-for-review (`.8` S3): the reviewer branches from the lane
    // session head under a read-only agent (`plan` unless the
    // operator configured a stage/project agent), so its context
    // never pollutes the thread; the verdict returns as a Continue
    // feedback turn. No lane session ⇒ resolveDispatch degrades
    // the fork to Fresh.
    agent: resolveConfigAgent(project.config, 'review') ?? 'plan',
    template: 'review',
    dispatchOverride: 'fork',
    baseSha: headSha(project.repoPath),
    reviewOfExecutionId: previous?.id ?? null,
  });
  patchTaskMeta(task.id, {
    review: {
      outcome: 'pending',
      cycle: task.reviewCount + 1,
      executionId: execution.id,
      ...(task.meta.review?.feedback ? { feedback: task.meta.review.feedback } : {}),
    },
  });
  return execution;
}

export function readVerdict(execution: Execution): ReviewVerdict {
  const path = execution.outputRef;
  if (!path || !isFile(path)) return { outcome: 'missing' };
  const text = readTail(path, 200_000) ?? '';

  // The verdict is the LAST STATUS line: agents routinely quote the
  // "end with STATUS: …" instruction earlier in the log, and the first
  // match would approve on the strength of the quoted instruction.
  const match = [...text.matchAll(/STATUS:\s*(approved|changes[_ ]requested)/gi)].at(-1);
  if (!match) return { outcome: 'missing' };
  const outcome = match[1]!.toLowerCase().includes('approved')
    ? 'approved'
    : 'changes_requested';
  const feedback = text.slice(match.index + match[0].length).trim().slice(0, 4_000);
  return { outcome, feedback: feedback || undefined };
}

export function markReviewOutcome(
  taskId: string,
  outcome: 'approved' | 'changes_requested' | 'error',
  cycle: number,
  feedback?: string,
) {
  patchTaskMeta(taskId, {
    review: {
      outcome,
      cycle,
      ...(feedback ? { feedback } : {}),
    },
  });
}
