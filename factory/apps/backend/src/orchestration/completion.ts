import type { Task } from '@factory/shared';
import { isFile, readHead, resolveInRepo } from '../files';

// TODO files beyond this size are scanned head-only: a marker past the
// cap cannot complete the task (it burns continuations, then blocks —
// never a false complete), but an agent-grown giant file cannot OOM us.
const MAX_SCAN_BYTES = 2_000_000;

// A completion marker only counts on its own line, outside fenced code
// blocks and blockquotes — TODOs that quote the completion instructions
// must not complete themselves.
const MARKER_LINE = /^\s*(<!--\s*factory:status:\s*complete\s*-->|factory:\s*status:\s*complete|\*\*DONE\*\*)/i;
const CHECKBOX = /^\s*[-*]\s+\[( |x|X)\]\s+/;

export interface CompletionResult {
  complete: boolean;
  signal: 'marker' | 'checkbox' | 'none';
  summary: string;
}

function contentLines(content: string): string[] {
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

export function detectCompletion(repoPath: string, task: Task): CompletionResult {
  const fullPath = resolveInRepo(repoPath, task.path);
  if (!isFile(fullPath)) {
    return { complete: false, signal: 'none', summary: 'todo missing' };
  }

  const lines = contentLines(readHead(fullPath, MAX_SCAN_BYTES) ?? '');
  const summary = lines
    .map((line) => line.replace(MARKER_LINE, '').trim())
    .filter(Boolean)
    .at(-1)
    ?.slice(0, 500) ?? '';

  if (lines.some((line) => MARKER_LINE.test(line))) {
    return { complete: true, signal: 'marker', summary };
  }

  const boxes = lines.filter((line) => CHECKBOX.test(line));
  const complete = boxes.length > 0 && boxes.every((line) => /\[[xX]\]/.test(line));
  return { complete, signal: complete ? 'checkbox' : 'none', summary };
}
