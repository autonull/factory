import { isAbsolute, relative, resolve } from 'node:path';
import { readHead } from './bytes.js';

export const PROGRESS_REPORT_RULE =
  'End your reply with one line: `Plan progress: <N>%` (estimated percentage of the plan completed so far). ' +
  'Also update the marker `<!-- factory:progress: N% -->` in the plan file so progress persists across sessions.';

export const COMPLETE_MARKER = '<!-- factory:status: complete -->';
export const SCHEMA_VERSION_MARKER = '<!-- factory:schema:';
export const PLAN_READ_LIMIT = 100_000;

export interface WorkItem {
  ordinal: number;
  text: string;
  done: boolean;
  section?: string;
}

export interface WorkDerivation {
  items: WorkItem[];
  done: number;
  total: number;
  remaining: number;
  next: WorkItem | null;
  percent?: number;
  feedback?: string;
  complete: boolean;
}

const REPORT_RE = /plan\s+progress\s*[:=]\s*(\d{1,3})\s*%/gi;
const CHECKBOX = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;
const PROGRESS_MARKER = /^\s*(?:<!--\s*)?factory:\s*progress:\s*(\d{1,3})\s*%?\s*(?:-->)?\s*$/i;
const FEEDBACK_MARKER = /^\s*(?:<!--\s*)?factory:\s*feedback:\s*(.*)$/i;
const SCHEMA_VERSION_MARKER_RE = /^\s*(?:<!--\s*)?factory:\s*schema:\s*(\d+)\s*(?:-->)?\s*$/i;
const PATH_RE = /`([^`\s]+\.md)`|([A-Za-z0-9_./-]+\.md)/g;
const NON_PLAN_DOCS = /(^|\/)(agents|readme|changelog|contributing|license|claude|gemini|security|code_of_conduct)\.md$/i;
const PLAN_NAME_HINT = /(^|\/)[^/]*(todo|plan|roadmap|backlog)[^/]*\.md$/i;

function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function looksLikePlanPath(candidate: string, prefix: string): boolean {
  if (NON_PLAN_DOCS.test(candidate)) return false;
  if (PLAN_NAME_HINT.test(candidate)) return true;
  return /\bplan\b/i.test(prefix.slice(-60));
}

/** First `.md` path in the text that looks like a plan file. Docs such as
 * `AGENTS.md` or `README.md` are ignored, even when backticked in prose. */
export function extractPlanPath(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const match of text.matchAll(PATH_RE)) {
    const candidate = match[1] ?? match[2] ?? null;
    if (candidate && looksLikePlanPath(candidate, text.slice(0, match.index ?? 0))) return candidate;
  }
  return null;
}

export function reportedProgress(output: string): number | null {
  let value: number | null = null;
  for (const match of output.matchAll(REPORT_RE)) value = Number(match[1]);
  return value === null || Number.isNaN(value) ? null : clamp(value);
}

/** Lines outside fenced code blocks and blockquotes. */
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

/** `<!-- factory:progress: 42% -->` or bare `factory:progress: 42`; clamped. */
export function progressMarkerOf(line: string): number | undefined {
  const match = PROGRESS_MARKER.exec(line);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? clamp(value) : undefined;
}

/** `<!-- factory:feedback: text -->` or bare `factory:feedback: text`. */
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
  for (const line of contentLines(content)) {
    const heading = HEADING.exec(line);
    if (heading) {
      section = heading[1]!.trim();
      continue;
    }
    const checkbox = CHECKBOX.exec(line);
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
  const lines = contentLines(content);
  const marker = lines.some((line) => line.includes(COMPLETE_MARKER));
  const signals = parsePlanSignals(content);
  const allChecked = items.length > 0 && done === items.length;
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
    complete,
  };
}

function readPlanText(repoPath: string, planPath: string): string | null {
  const root = resolve(repoPath);
  const file = resolve(root, planPath);
  const rel = relative(root, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return readHead(file, PLAN_READ_LIMIT);
}

export function fileProgress(repoPath: string, planPath: string): number | null {
  const content = readPlanText(repoPath, planPath);
  if (content === null) return null;
  return parsePlanSignals(content).percent ?? null;
}

export function fileDerivation(repoPath: string, planPath: string): WorkDerivation | null {
  const content = readPlanText(repoPath, planPath);
  return content === null ? null : deriveWork(content);
}

/** Derived percent only when the file has work items or a completion marker. */
export function derivedPercent(derivation: WorkDerivation | null | undefined): number | null {
  if (!derivation) return null;
  if (derivation.total === 0 && !derivation.complete) return null;
  return derivation.percent ?? null;
}

/** Build the default prompt for a plan task (shared by runner and continuation). */
export function getPromptForTask(path: string | null): string {
  return [
    `Complete the plan file ${path} in this repository.`,
    'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
    "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
    'Update the plan file as you go; mark it complete when nothing remains.',
    PROGRESS_REPORT_RULE,
  ].join(' ');
}
