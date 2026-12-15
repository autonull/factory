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

const SEQUENCE_FILE = /^TODO(?:(\d+))?\.md$/;

/** Sequence number of a plan file basename: TODO.md = 1, TODO2.md = 2. */
export function sequenceNumberOf(file: string): number | null {
  const base = file.split('/').at(-1) ?? file;
  const match = SEQUENCE_FILE.exec(base);
  if (!match) return null;
  return match[1] === undefined ? 1 : Number(match[1]);
}

/** Highest existing plan-sequence file (`TODO<N>.md`), or null. */
export function highestSequencePlanFile(files: string[]): string | null {
  let best: { file: string; n: number } | null = null;
  for (const file of files) {
    const n = sequenceNumberOf(file);
    if (n !== null && (!best || n > best.n)) best = { file, n };
  }
  return best?.file ?? null;
}

/**
 * Next plan file in the `TODO<N>.md` sequence (`.8` §2.2/S5): one past
 * the highest existing (`TODO.md` when none exist yet). Handoff
 * targets this file so a Fresh session starts on a small, focused
 * plan instead of re-reading the whole history.
 */
export function nextSequencePlanFile(files: string[]): string {
  const highest = highestSequencePlanFile(files);
  if (!highest) return 'TODO.md';
  const n = (sequenceNumberOf(highest) ?? 1) + 1;
  return n === 2 ? 'TODO2.md' : `TODO${n}.md`;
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
