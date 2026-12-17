import { readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

export const PROGRESS_REPORT_RULE =
  'End your reply with one line: `Plan progress: <N>%` (estimated percentage of the plan completed so far).';

const REPORT_RE = /plan\s+progress\s*[:=]\s*(\d{1,3})\s*%/gi;
const MARKER_RE = /factory:progress:\s*(\d{1,3})\s*%/i;
const PATH_RE = /`([^`\s]+\.md)`|([A-Za-z0-9_./-]+\.md)/;

function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function extractPlanPath(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = PATH_RE.exec(text);
  return match ? match[1] ?? match[2] ?? null : null;
}

export function reportedProgress(output: string): number | null {
  let value: number | null = null;
  for (const match of output.matchAll(REPORT_RE)) value = Number(match[1]);
  return value === null || Number.isNaN(value) ? null : clamp(value);
}

export function fileProgress(repoPath: string, planPath: string): number | null {
  const root = resolve(repoPath);
  const file = resolve(root, planPath);
  const rel = relative(root, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  try {
    const text = readFileSync(file, 'utf8');
    const match = MARKER_RE.exec(text);
    return match ? clamp(Number(match[1])) : null;
  } catch {
    return null;
  }
}
