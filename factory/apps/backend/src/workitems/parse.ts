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
  /** Agent-signalled percent (0–100) when present, else the checked-box
   * ratio; undefined when neither is known (no items, no signal). */
  percent?: number;
  /** Optional agent feedback about the project (last feedback line). */
  feedback?: string;
  /** Every checkbox checked (and at least one exists), the completion
   * marker, or the agent's progress signal reached 100%. */
  complete: boolean;
}

export const COMPLETE_MARKER = '<!-- factory:status: complete -->';
export const SCHEMA_VERSION_MARKER = '<!-- factory:schema:';

const CHECKBOX = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;
const PROGRESS_MARKER = /^\s*(?:<!--\s*)?factory:\s*progress:\s*(\d{1,3})\s*%?\s*(?:-->)?\s*$/i;
const FEEDBACK_MARKER = /^\s*(?:<!--\s*)?factory:\s*feedback:\s*(.*)$/i;
const SCHEMA_VERSION_MARKER_RE = /^\s*(?:<!--\s*)?factory:\s*schema:\s*(\d+)\s*(?:-->)?\s*$/i;

/** Lines outside fenced code blocks and blockquotes: plan markers
 * quoted in instructions must not count as the agent's own signal. */
export function contentLines(content: string): string[] {
  const lines: string[] = [];
  let inFence = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || /^\s*>/.test(line)) continue;
    lines.push(line);
  }
  return lines;
}

/** `<!-- factory:progress: 42% -->` (or bare `factory:progress: 42`)
 * on its own line; last marker wins; clamped to 0–100. */
export function progressMarkerOf(line: string): number | undefined {
  const match = PROGRESS_MARKER.exec(line);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : undefined;
}

/** `<!-- factory:feedback: text -->` (or bare `factory:feedback: text`). */
export function feedbackMarkerOf(line: string): string | undefined {
  const match = FEEDBACK_MARKER.exec(line);
  if (!match) return undefined;
  const text = match[1]!.replace(/\s*-->\s*$/, '').trim();
  return text || undefined;
}

export function isPlanSignalLine(line: string): boolean {
  return PROGRESS_MARKER.test(line) || FEEDBACK_MARKER.test(line) || SCHEMA_VERSION_MARKER_RE.test(line);
}

export interface PlanSignals {
  percent?: number;
  feedback?: string;
  schemaVersion?: number;
}

export function parsePlanSignals(content: string): PlanSignals {
  let percent: number | undefined;
  let feedback: string | undefined;
  let schemaVersion: number | undefined;
  for (const line of contentLines(content)) {
    const progress = progressMarkerOf(line);
    if (progress !== undefined) percent = progress;
    const note = feedbackMarkerOf(line);
    if (note !== undefined) feedback = note;
    const schemaMatch = SCHEMA_VERSION_MARKER_RE.exec(line);
    if (schemaMatch) schemaVersion = Number(schemaMatch[1]);
  }
  return {
    ...(percent !== undefined ? { percent } : {}),
    ...(feedback !== undefined ? { feedback } : {}),
    ...(schemaVersion !== undefined ? { schemaVersion } : {}),
  };
}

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
  const lines = contentLines(content);
  const marker = lines.some((line) => line.includes(COMPLETE_MARKER));
  const signals = parsePlanSignals(content);
  const allChecked = items.length > 0 && done === items.length;
  // Explicit progress (the agent's signal) drives completion when present:
  // a plan may take several runs, and only 100% proceeds to the next.
  // Without a signal, the legacy checkbox/marker rules apply unchanged.
  const complete = marker || (signals.percent !== undefined ? signals.percent >= 100 : allChecked);
  const percent = signals.percent
    ?? (complete ? 100 : items.length > 0 ? Math.round((done / items.length) * 100) : undefined);
  return {
    items,
    done,
    total: items.length,
    remaining: items.length - done,
    next: items.find((item) => !item.done) ?? null,
    ...(percent !== undefined ? { percent } : {}),
    ...(signals.feedback !== undefined ? { feedback: signals.feedback } : {}),
    ...(signals.schemaVersion !== undefined ? { schemaVersion: signals.schemaVersion } : {}),
    complete,
  };
}
