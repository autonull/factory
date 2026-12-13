import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { CompletionResult, Task } from '@factory/shared';

const MARKER = /<!--\s*factory:status:\s*complete\s*-->|factory:\s*status:\s*complete|\*\*DONE\*\*/i;
const CHECKBOX = /^\s*[-*]\s+\[( |x|X)\]\s+/;

export function detectCompletion(repoPath: string, task: Task): CompletionResult {
  const fullPath = isAbsolute(task.path) ? task.path : resolve(repoPath, task.path);
  if (!existsSync(fullPath)) {
    return { complete: false, signal: 'none', summary: 'todo missing' };
  }

  const content = readFileSync(fullPath, 'utf8');
  const lines = content.split(/\r?\n/);
  const summary = lines
    .map((line) => line.replace(MARKER, '').trim())
    .filter(Boolean)
    .at(-1)
    ?.slice(0, 500) ?? '';

  if (MARKER.test(content)) {
    return { complete: true, signal: 'marker', summary };
  }

  const boxes = lines.filter((line) => CHECKBOX.test(line));
  const complete = boxes.length > 0 && boxes.every((line) => /\[[xX]\]/.test(line));
  return { complete, signal: complete ? 'checkbox' : 'none', summary };
}
