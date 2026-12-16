import type { Turn } from '@factory/shared';
import { isFile, readHead, resolveInRepo } from '../files';
import { contentLines, deriveWork, isPlanSignalLine, parsePlanSignals } from '../workitems/parse';

// TODO files beyond this size are scanned head-only: a marker past the
// cap cannot complete the task (it burns continuations, then blocks —
// never a false complete), but an agent-grown giant file cannot OOM us.
const MAX_SCAN_BYTES = 2_000_000;

// A completion marker only counts on its own line, outside fenced code
// blocks and blockquotes — TODOs that quote the completion instructions
// must not complete themselves.
const MARKER_LINE = /^\s*(<!--\s*factory:status:\s*complete\s*-->|factory:\s*status:\s*complete|\*\*DONE\*\*)/i;

interface CompletionResult {
  complete: boolean;
  signal: 'marker' | 'progress' | 'checkbox' | 'none';
  summary: string;
}

export function detectCompletion(repoPath: string, task: Turn): CompletionResult {
  const fullPath = resolveInRepo(repoPath, task.path);
  if (!isFile(fullPath)) {
    return { complete: false, signal: 'none', summary: 'todo missing' };
  }

  const content = readHead(fullPath, MAX_SCAN_BYTES) ?? '';
  const lines = contentLines(content);
  const summary = lines
    .filter((line) => !isPlanSignalLine(line))
    .map((line) => line.replace(MARKER_LINE, '').trim())
    .filter(Boolean)
    .at(-1)
    ?.slice(0, 500) ?? '';

  if (lines.some((line) => MARKER_LINE.test(line))) {
    return { complete: true, signal: 'marker', summary };
  }

  const derivation = deriveWork(content);
  if (derivation.complete) {
    const explicit = parsePlanSignals(content).percent;
    return {
      complete: true,
      signal: explicit !== undefined ? 'progress' : 'checkbox',
      summary,
    };
  }
  return { complete: false, signal: 'none', summary };
}
