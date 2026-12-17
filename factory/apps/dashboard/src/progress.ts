import type { Turn } from '@factory/shared';

export function turnLabel(turn: Turn): string {
  if (turn.kind !== 'maintenance') return turn.path;
  const name = turn.meta.promptJobName;
  // One-off pasted prompts share a generic name; the prompt's first line is
  // the only thing that tells queued one-offs apart.
  if (name && name !== 'One-off prompt') return name;
  return turn.meta.promptPreview ?? name ?? turn.path;
}

/** "TODO.md — 42% complete (refactoring auth)": the task plus its
 * agent-reported progress and feedback, for the lane header and the
 * plan-group header (Phase 0.7/0.8). */
export function turnProgressText(turn?: Turn): string {
  if (!turn) return '';
  let text = turnLabel(turn);
  if (turn.meta.progress !== undefined) text += ` — ${turn.meta.progress}% complete`;
  if (turn.meta.feedback) text += ` (${turn.meta.feedback})`;
  return text;
}
