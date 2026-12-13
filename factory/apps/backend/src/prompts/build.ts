import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import type { Execution, Project, Task } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { recentLog } from '../git/ops';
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

Recent commits:
{{git.recent}}

End with exactly one line:
STATUS: approved
or
STATUS: changes_requested
Then give concrete feedback.`;

const MAINTENANCE = `You are running a scheduled maintenance job for {{project.name}}.

Repository: {{project.repoPath}}
Job: {{maintenance.name}}
Description: {{maintenance.description}}

Instructions from the job:
--- BEGIN MAINTENANCE ---
{{maintenance.prompt}}
--- END MAINTENANCE ---

Work only inside the repository. Do not amend, reset, or force-push. Commit logical changes with clear messages if you change files. End with a short summary.`;

export function buildPrompt({ project, task, execution }: PromptContext): string {
  const taskPath = task ? (isAbsolute(task.path) ? task.path : resolve(project.repoPath, task.path)) : '';
  const content = taskPath && existsSync(taskPath)
    ? readFileSync(taskPath, 'utf8').slice(0, 100_000)
    : '';
  const maintenance = task?.maintenanceJobId
    ? db.select().from(t.maintenanceJobs)
      .where(eq(t.maintenanceJobs.id, task.maintenanceJobId))
      .get()
    : undefined;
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
    'git.recent': execution.template === 'review'
      ? recentLog(project.repoPath, 10).slice(0, 40_000)
      : '',
    'maintenance.name': maintenance?.name ?? '',
    'maintenance.description': maintenance?.description ?? '',
    'maintenance.prompt': maintenance?.prompt ?? '',
  };

  const override = project.config.continuationPrompt;
  if (override && execution.template === 'continue') return render(override, vars);
  const template = execution.template === 'review' ? REVIEW
    : execution.template === 'maintenance' ? MAINTENANCE
    : BUILT_IN;
  return render(template, vars);
}
