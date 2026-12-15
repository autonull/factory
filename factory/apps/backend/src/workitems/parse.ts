/**
 * Plan-file work derivation (`.8` §2.5 axis 2, S2).
 *
 * Pure parsing only: items are derived from the plan file's own
 * checkboxes + completion marker, never stored as a second truth.
 * Item identity is ordinal + text within its file (renames/splits
 * re-derive — acceptable, §2.7). The continue-plan generator that
 * consumes `next` lands with the gates extraction (S3); S2 derives
 * for display + the Continue-turn delta prompt.
 */
export interface WorkItem {
  /** Position among checkbox items in the file (0-based). */
  ordinal: number;
  text: string;
  done: boolean;
  /** Nearest preceding markdown heading, when any. */
  section?: string;
}

export interface WorkDerivation {
  items: WorkItem[];
  done: number;
  total: number;
  remaining: number;
  /** First unchecked item, when any. */
  next: WorkItem | null;
  /** Every checkbox checked (and at least one exists), or the
   * file carries the factory completion marker. */
  complete: boolean;
}

export const COMPLETE_MARKER = '<!-- factory:status: complete -->';

const CHECKBOX = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;

export function parseWorkItems(content: string): WorkItem[] {
  const items: WorkItem[] = [];
  let section: string | undefined;
  for (const line of content.split('\n')) {
    const heading = line.match(HEADING);
    if (heading) {
      section = heading[1]!.trim();
      continue;
    }
    const checkbox = line.match(CHECKBOX);
    if (checkbox) {
      items.push({
        ordinal: items.length,
        text: checkbox[2]!.trim(),
        done: checkbox[1]!.toLowerCase() === 'x',
        ...(section ? { section } : {}),
      });
    }
  }
  return items;
}

export function deriveWork(content: string): WorkDerivation {
  const items = parseWorkItems(content);
  const done = items.filter((item) => item.done).length;
  const marker = content.includes(COMPLETE_MARKER);
  return {
    items,
    done,
    total: items.length,
    remaining: items.length - done,
    next: items.find((item) => !item.done) ?? null,
    complete: marker || (items.length > 0 && done === items.length),
  };
}
