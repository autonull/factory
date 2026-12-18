import { z } from 'zod';
import { EXEC_TEMPLATES, PROMPT_VARIABLES } from '@factory/shared';
import type { ExecTemplate, Execution, Project, Turn } from '@factory/shared';
import { loadMaintenanceJob, loadTurn, requireProject } from '../db/queries';
import { currentBranch, logSinceSha, recentLog, statusPorcelain } from '../git/ops';
import { deriveWork, nextSequencePlanFile } from '../workitems/parse';
import { render } from './render';
import { parse } from '../validation';
import { isFile, listSequencePlanFiles, readHead, resolveInRepo } from '../files';

interface PromptContext {
  project: Project;
  task: Turn | null;
  execution: Execution;
  /** Resolved session dispatch (`.8` S2): continue/fork turns use the
   * short delta template — the agent already has the context. */
  session?: { dispatch: 'continue' | 'fresh' | 'fork'; sessionId?: string } | null;
}

const BUILT_IN = `You are completing one task in an autonomous software factory.

Project: {{project.name}}
Repository: {{project.repoPath}}
Turn file: {{task.path}}
Turn kind: {{task.kind}}
Turns this run: {{task.turnsThisRun}} / {{project.maxTurnsPerRun}}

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
2. Determine what remains in the task file and implement the smallest complete, verified slice. A plan may take several runs: update the task file as you go — check off finished items, record discoveries the next attempt needs, and keep one progress line with a percentage (0–100) near the top:
   <!-- factory:progress: 42% -->
   Update that percentage at the end of every run, even when partial.
3. Commit logical changes with clear messages when the slice is complete. Do not amend, reset, or force-push.
4. Run only targeted checks for what you changed. Batch test executions; do not rerun unchanged suites for reassurance.
5. When nothing remains, set the progress line to 100% and mark the task complete in the file with exactly:
   <!-- factory:progress: 100% -->
   <!-- factory:status: complete -->
   or leave every checkbox checked.
6. Optional feedback about the project: if you notice risks, missing context, follow-ups, or anything the operator should know, add one line (omit it when you have nothing to add):
   <!-- factory:feedback: ... -->
7. End your final message with a short summary: what changed, what remains, and any blockers.`;

const DELTA = `Continue working in this OpenCode session ({{session.id}}).

Project: {{project.name}}
Repository: {{project.repoPath}}
Branch: {{git.branch}}
Plan file: {{task.path}}
Next incomplete item: {{work.next}}
Remaining unchecked items: {{work.remaining}}

Commits since the previous turn:
{{git.since}}

Working tree:
{{git.status}}

Instructions:
1. Continue from this session's context — do not re-derive state that is already established here. The plan file on disk is the shared record: check off finished items, record discoveries the next attempt needs, and keep the progress line with a percentage (0–100) updated at the end of every run:
   <!-- factory:progress: 42% -->
   A plan may take several runs; even a partial run must leave the current percentage.
2. Work only inside the repository. Follow repository instructions (AGENTS.md) where present.
3. Commit logical changes with clear messages when the slice is complete. Do not amend, reset, or force-push.
4. Run only targeted checks for what you changed. Batch test executions; do not rerun unchanged suites for reassurance.
5. When nothing remains, set the progress line to 100% and mark the task complete in the file with exactly:
   <!-- factory:progress: 100% -->
   <!-- factory:status: complete -->
   or leave every checkbox checked.
6. Optional feedback about the project: if you notice risks, missing context, follow-ups, or anything the operator should know, add one line (omit it when you have nothing to add):
   <!-- factory:feedback: ... -->
7. End your final message with a short summary: what changed, what remains, and any blockers.`;

const REVIEW = `Review the work for {{task.path}} in {{project.name}}.

Turn:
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

const VERIFICATION = `Run verification for {{task.path}} in {{project.name}}.

Repository: {{project.repoPath}}
Branch: {{git.branch}}

Run the detected test/lint/build suites. Report results with exactly:
SUITES:
- name: <suite>
  status: passed|failed|skipped
  passed: <n>
  failed: <n>
  skipped: <n>
  durationMs: <n>

End with one line:
VERIFICATION: passed
or
VERIFICATION: failed`;

const SYNTHETIC = `Synthetic wrap-up for {{project.name}}.

This is a factory-generated handoff turn (no model call). The previous session was too full to continue.

Current plan file: {{task.path}}
Progress: {{task.lastProgress}}
Feedback: {{task.feedback}}

Generate a handoff document:
1. Summarize what was completed (from plan file checkboxes + progress marker).
2. List remaining unchecked items verbatim.
3. Note relevant commits, discoveries, and blockers.
4. Write to the next plan file in sequence ({{work.nextFile}}).
5. Commit the handoff document.

End with: HANDOFF: complete`;

const BUILT_INS: Record<ExecTemplate, string> = {
  continue: BUILT_IN,
  review: REVIEW,
  maintenance: MAINTENANCE,
  verification: VERIFICATION,
  synthetic: SYNTHETIC,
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
    : template === 'verification' ? project.config.verificationPrompt
    : project.config.continuationPrompt;
  return override?.trim() ? override : (BUILT_INS[template] ?? BUILT_IN);
}


function promptVars({
  project,
  task,
  template,
  session,
  baseSha,
}: {
  project: Project;
  task: Turn | null;
  template: ExecTemplate;
  session?: PromptContext['session'];
  baseSha?: string | null;
}): Record<string, string> {
  const taskPath = task ? resolveInRepo(project.repoPath, task.path) : '';
  const maintenance = task?.maintenanceJobId
    ? loadMaintenanceJob(task.maintenanceJobId)
    : undefined;
  const plan = task?.kind === 'todo'
    ? task.path
    : task && (task.path.includes('/') || task.path.endsWith('.md')) ? task.path : '';
  const vars: Record<string, string> = {
    'project.name': project.name,
    'project.repoPath': project.repoPath,
    'project.maxTurnsPerRun': String(project.config.maxTurnsPerRun),
    'project.maxTurnsPerItem': String(project.config.maxTurnsPerItem),
    'task.path': task?.path ?? '',
    'task.plan': plan,
    'task.kind': task?.kind ?? '',
    'task.continuationCount': String(task?.continuationCount ?? 0),
    'task.turnsThisRun': String(task?.meta.generator?.turnsThisRun ?? task?.continuationCount ?? 0),
    'task.lastProgress': task?.meta.lastProgress ?? '',
    'task.commits': (task?.meta.commits ?? []).join(', '),
    'task.feedback': task?.meta.review?.feedback ?? '',
    'session.id': session?.sessionId ?? '',
    'maintenance.name': maintenance?.name ?? task?.meta.promptJobName ?? '',
    'maintenance.description': maintenance?.description ?? '',
    'maintenance.prompt': task?.meta.promptOverride ?? maintenance?.prompt ?? '',
  };
  // Expensive vars (file read, git spawns — statusPorcelain throws on
  // timeout) compute lazily on first touch: render() only reads keys
  // the template actually references, so the continue template no
  // longer pays for git probes (or fails on them) it never uses.
  const lazy = (key: string, compute: () => string) => {
    Object.defineProperty(vars, key, {
      enumerable: true,
      configurable: true,
      get() {
        const value = compute();
        Object.defineProperty(vars, key, { value, enumerable: true, configurable: true });
        return value;
      },
    });
  };
  lazy('task.content', () => {
    const content = taskPath && isFile(taskPath) ? readHead(taskPath, 100_000) ?? '' : '';
    return template === 'review' ? content.slice(0, 60_000) : content;
  });
  lazy('git.branch', () => currentBranch(project.repoPath) ?? '');
  lazy('git.status', () => statusPorcelain(project.repoPath).slice(0, 10_000));
  lazy('git.recent', () => recentLog(project.repoPath, 10).slice(0, template === 'review' ? 40_000 : 20_000));
  lazy('git.since', () => logSinceSha(project.repoPath, baseSha ?? null).slice(0, 20_000) || '(none)');
  // Work derivation reads the same plan content as task.content
  // (one file read, memoized by the task.content lazy getter).
  lazy('work.next', () => {
    const derivation = deriveWork(vars['task.content'] ?? '');
    if (derivation.next) return `${derivation.next.ordinal + 1}. ${derivation.next.text}`;
    return derivation.total > 0 ? 'none — every checkbox is checked' : '(no plan items found)';
  });
  lazy('work.remaining', () => String(deriveWork(vars['task.content'] ?? '').remaining));
  // Handoff sequence discovery (`.8` S5): the next TODO<N>.md after the
  // highest on disk (falls back to the task's own plan path).
  lazy('work.nextFile', () => {
    const onDisk = listSequencePlanFiles(project.repoPath);
    if (onDisk.length > 0) return nextSequencePlanFile(onDisk);
    return nextSequencePlanFile(task?.path ? [task.path] : []);
  });
  // Plan sequence for "Run plan sequence" job: all detected TODO*.md files in order.
  lazy('task.planSequence', () => {
    const onDisk = listSequencePlanFiles(project.repoPath);
    return onDisk.length > 0 ? onDisk.join('\n') : (task?.path ?? '');
  });
  // Job prompts may use variables themselves (e.g. {{task.plan}});
  // substitute them before the wrapper template inserts the job text.
  vars['maintenance.prompt'] = render(vars['maintenance.prompt']!, vars);
  return vars;
}

function findUnknownVariables(template: string): string[] {
  const known = new Set<string>(PROMPT_VARIABLES);
  const found = new Set<string>();
  for (const match of template.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
    if (match[1] && !known.has(match[1])) found.add(match[1]);
  }
  return [...found];
}

export function buildPrompt({ project, task, execution, session }: PromptContext): string {
  // Session-continuing plan turns get the short delta template (`.8`
  // S2): the agent retains context, so re-stuffing the task file +
  // last-progress prose (the Fresh bootstrap) would waste the window
  // the gauge measures. Review/maintenance keep their templates —
  // fork-for-review is S3's.
  const continuing = (session?.dispatch === 'continue' || session?.dispatch === 'fork')
    && execution.template === 'continue';
  const rendered = render(continuing ? DELTA : promptTemplate(project, execution.template), promptVars({
    project,
    task,
    template: execution.template,
    session,
    baseSha: execution.baseSha ?? null,
  }));
  // A forked review's verdict never entered the main thread — the
  // feedback turn must carry it explicitly (`.8` §2.5 axis 1).
  const feedback = continuing && task?.meta.review?.outcome === 'changes_requested'
    ? task.meta.review.feedback?.trim()
    : undefined;
  return feedback ? `${rendered}\n\nReview feedback to address:\n${feedback}` : rendered;
}

const previewSchema = z.object({
  projectId: z.string().min(1),
  template: z.enum(EXEC_TEMPLATES).default('continue'),
  prompt: z.string().optional(),
  turnId: z.string().optional(),
  maintenanceJobId: z.string().nullable().optional(),
  planPath: z.string().optional(),
});

export function previewPrompt(value: unknown) {
  const input = parse(previewSchema, value ?? {});
  const project = requireProject(input.projectId);

  let task: Turn | null = null;
  if (input.turnId) {
    task = loadTurn(input.turnId) ?? null;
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
    } as Turn;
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
