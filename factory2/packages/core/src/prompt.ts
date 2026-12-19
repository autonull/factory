import { PROGRESS_REPORT_RULE } from './plan.js';

export interface ContinueFacts {
  planPath?: string | null;
  nextItem?: string | null;
  remaining?: number | null;
  branch?: string | null;
  dirty?: string | null;
}

/** One-line summary of `git status --porcelain`; null when git could not tell. */
export function summarizeDirty(status: string | null | undefined): string | null {
  if (status === null || status === undefined) return null;
  const files = status.split('\n').filter((line) => line.trim() !== '').length;
  return files === 0 ? 'clean' : `${files} changed file${files === 1 ? '' : 's'}`;
}

/**
 * Short opt-in continuation prompt. Unknown facts are omitted, never rendered
 * as placeholders, so the text always reads as a complete instruction.
 */
export function buildContinuePrompt(facts: ContinueFacts): string {
  const lines = ['Continue the plan.'];
  const planPath = facts.planPath?.trim();
  if (planPath) lines.push(`Plan: ${planPath}`);
  const nextItem = facts.nextItem?.trim();
  if (nextItem) lines.push(`Next unchecked item: ${nextItem}`);
  if (typeof facts.remaining === 'number' && facts.remaining > 0) {
    lines.push(`Remaining: ${facts.remaining} item${facts.remaining === 1 ? '' : 's'}`);
  }
  const branch = facts.branch?.trim();
  if (branch) lines.push(`Branch: ${branch}`);
  const dirty = facts.dirty?.trim();
  if (dirty) lines.push(`Working tree: ${dirty}`);
  lines.push('', PROGRESS_REPORT_RULE);
  return lines.join('\n');
}
