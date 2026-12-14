import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { EXEC_TEMPLATES } from '@factory/shared';
import type { ExecTemplate, Execution, Project, Task } from '@factory/shared';
import { db } from '../db/client';
import * as t from '../db/schema';
import { currentBranch, recentLog, statusPorcelain } from '../git/ops';
import { render } from './render';
import { AppError } from '../errors';
import { parse } from '../validation';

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
1. Work only inside the repository. Follow repository instructions (AGENTS.md) where present.
2. Determine what remains in the task file and implement the smallest complete, verified slice. Update the task file as you go: check off finished items and record discoveries the next attempt needs.
3. Commit logical changes with clear messages when the slice is complete. Do not amend, reset, or force-push.
4. Run only targeted checks for what you changed. Batch test executions; do not rerun unchanged suites for reassurance.
5. When nothing remains, mark the task complete in the file with exactly:
   <!-- factory:status: complete -->
   or leave every checkbox checked.
6. End your final message with a short summary: what changed, what remains, and any blockers.`;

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

const MAINTENANCE = `Run the prompt job "{{maintenance.name}}" for {{project.name}}.

Repository: {{project.repoPath}}
Branch: {{git.branch}}
Plan file: {{task.plan}}
Description: {{maintenance.description}}

--- BEGIN JOB ---
{{maintenance.prompt}}
--- END JOB ---

Work only inside the repository. Follow repository instructions (AGENTS.md) where present. Commit logical changes with clear messages if you change files; do not amend, reset, or force-push. Run only targeted checks, batched. End with a short summary of what changed and what remains.`;

const BUILT_INS: Record<ExecTemplate, string> = {
  continue: BUILT_IN,
  review: REVIEW,
  maintenance: MAINTENANCE,
};

export function defaultPrompts(): Record<ExecTemplate, string> {
  return { ...BUILT_INS };
}

export function promptTemplate(
  project: Pick<Project, 'config'>,
  template: ExecTemplate,
): string {
  const override = template === 'review' ? project.config.reviewPrompt
    : template === 'maintenance' ? project.config.maintenancePrompt
    : project.config.continuationPrompt;
  return override?.trim() ? override : (BUILT_INS[template] ?? BUILT_IN);
}

export const PROMPT_VARIABLES = [
  'project.name',
  'project.repoPath',
  'project.maxContinuations',
  'task.path',
  'task.plan',
  'task.kind',
  'task.content',
  'task.continuationCount',
  'task.lastProgress',
  'task.commits',
  'task.feedback',
  'git.branch',
  'git.status',
  'git.recent',
  'maintenance.name',
  'maintenance.description',
  'maintenance.prompt',
] as const;

export function promptVars({
  project,
  task,
  template,
}: {
  project: Project;
  task: Task | null;
  template: ExecTemplate;
}): Record<string, string> {
  const taskPath = task ? (isAbsolute(task.path) ? task.path : resolve(project.repoPath, task.path)) : '';
  const content = taskPath && existsSync(taskPath)
    ? readFileSync(taskPath, 'utf8').slice(0, 100_000)
    : '';
  const maintenance = task?.maintenanceJobId
    ? db.select().from(t.maintenanceJobs)
      .where(eq(t.maintenanceJobs.id, task.maintenanceJobId))
      .get()
    : undefined;
  const plan = task?.kind === 'todo'
    ? task.path
    : task && (task.path.includes('/') || task.path.endsWith('.md')) ? task.path : '';
  const vars: Record<string, string> = {
    'project.name': project.name,
    'project.repoPath': project.repoPath,
    'project.maxContinuations': String(project.config.maxContinuations),
    'task.path': task?.path ?? '',
    'task.plan': plan,
    'task.kind': task?.kind ?? '',
    'task.content': template === 'review' ? content.slice(0, 60_000) : content,
    'task.continuationCount': String(task?.continuationCount ?? 0),
    'task.lastProgress': task?.meta.lastProgress ?? '',
    'task.commits': (task?.meta.commits ?? []).join(', '),
    'task.feedback': task?.meta.review?.feedback ?? '',
    'git.branch': currentBranch(project.repoPath) ?? '',
    'git.status': statusPorcelain(project.repoPath).slice(0, 10_000),
    'git.recent': recentLog(project.repoPath, 10).slice(0, template === 'review' ? 40_000 : 20_000),
    'maintenance.name': maintenance?.name ?? task?.meta.promptJobName ?? '',
    'maintenance.description': maintenance?.description ?? '',
    'maintenance.prompt': task?.meta.promptOverride ?? maintenance?.prompt ?? '',
  };
  // Job prompts may use variables themselves (e.g. {{task.plan}});
  // substitute them before the wrapper template inserts the job text.
  vars['maintenance.prompt'] = render(vars['maintenance.prompt']!, vars);
  return vars;
}

export function findUnknownVariables(template: string): string[] {
  const known = new Set<string>(PROMPT_VARIABLES);
  const found = new Set<string>();
  for (const match of template.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
    if (match[1] && !known.has(match[1])) found.add(match[1]);
  }
  return [...found];
}

export function buildPrompt({ project, task, execution }: PromptContext): string {
  return render(promptTemplate(project, execution.template), promptVars({
    project,
    task,
    template: execution.template,
  }));
}

const previewSchema = z.object({
  projectId: z.string().min(1),
  template: z.enum(EXEC_TEMPLATES).default('continue'),
  prompt: z.string().optional(),
  taskId: z.string().optional(),
  maintenanceJobId: z.string().nullable().optional(),
  planPath: z.string().optional(),
});

export function previewPrompt(value: unknown) {
  const input = parse(previewSchema, value ?? {});
  const project = db.select().from(t.projects)
    .where(eq(t.projects.id, input.projectId))
    .get();
  if (!project) throw new AppError(404, 'project not found', 'not_found');

  let task: Task | null = null;
  if (input.taskId) {
    task = db.select().from(t.tasks).where(eq(t.tasks.id, input.taskId)).get() ?? null;
  } else {
    task = {
      id: 'preview',
      projectId: project.id,
      kind: input.template === 'maintenance' ? 'maintenance' : 'todo',
      path: input.planPath?.trim() || 'TODO.md',
      maintenanceJobId: input.maintenanceJobId ?? null,
      queuePosition: 0,
      status: 'pending',
      continuationCount: 0,
      failureCount: 0,
      reviewCount: 0,
      executionCount: 0,
      currentExecutionId: null,
      meta: {},
      createdAt: null,
      updatedAt: null,
    } as Task;
  }

  const templateName = input.template ?? 'continue';
  const template = input.prompt?.trim()
    ? input.prompt
    : promptTemplate(project, templateName);
  return {
    prompt: render(template, promptVars({ project, task, template: templateName })),
    unknown: findUnknownVariables(template),
  };
}
