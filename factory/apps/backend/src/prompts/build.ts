import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { Execution, Project, Task } from '@factory/shared';
import { render } from './render';

export interface PromptContext {
  project: Project;
  task: Task | null;
  execution: Execution;
}

const BUILT_IN = `You are completing one task in an autonomous software factory.

Project: {{project.name}}
Repository: {{project.repoPath}}
Task file: {{task.path}}
Task kind: {{task.kind}}
Continuation: {{task.continuationCount}} / {{project.maxContinuations}}

The task file follows.

--- BEGIN TASK ---
{{task.content}}
--- END TASK ---

Progress from the previous attempt:
{{task.lastProgress}}

Commits already associated with this task:
{{task.commits}}

Previous review feedback:
{{task.feedback}}

Instructions:
1. Work only inside the repository.
2. Complete the task in the task file.
3. Commit logical changes with clear messages. Do not amend, reset, or force-push.
4. Mark the task complete in the file with exactly:
   <!-- factory:status: complete -->
   or leave every checkbox checked.
5. End your final message with a short summary of what changed.`;

const REVIEW = `Review the work for {{task.path}} in {{project.name}}.

Task:
{{task.content}}

Git summary:
{{task.commits}}

End with exactly one line:
STATUS: approved
or
STATUS: changes_requested
Then give concrete feedback.`;

export function buildPrompt({ project, task, execution }: PromptContext): string {
  const taskPath = task ? (isAbsolute(task.path) ? task.path : resolve(project.repoPath, task.path)) : '';
  const content = taskPath && existsSync(taskPath)
    ? readFileSync(taskPath, 'utf8').slice(0, 100_000)
    : '';
  const vars: Record<string, string> = {
    'project.name': project.name,
    'project.repoPath': project.repoPath,
    'project.maxContinuations': String(project.config.maxContinuations),
    'task.path': task?.path ?? '',
    'task.kind': task?.kind ?? '',
    'task.content': execution.template === 'review' ? content.slice(0, 60_000) : content,
    'task.continuationCount': String(task?.continuationCount ?? 0),
    'task.lastProgress': task?.meta.lastProgress ?? '',
    'task.commits': (task?.meta.commits ?? []).join(', '),
    'task.feedback': task?.meta.review?.feedback ?? '',
  };

  const override = project.config.continuationPrompt;
  if (override && execution.template === 'continue') return render(override, vars);
  return render(execution.template === 'review' ? REVIEW : BUILT_IN, vars);
}
