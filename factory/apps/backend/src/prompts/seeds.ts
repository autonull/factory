export interface BuiltInPromptJob {
  name: string;
  description: string;
  prompt: string;
}

/**
 * Distilled from the operator's repeatedly pasted terminal prompts.
 * {{task.plan}} is the queued plan file, blank for plan-less runs.
 */
export const BUILT_IN_PROMPT_JOBS: BuiltInPromptJob[] = [
  {
    name: 'Implement plan',
    description: 'Continue the queued plan file until it is complete.',
    prompt: `Continue implementing the plan.

Plan file: {{task.plan}}

Rules:
1. Read the plan file and pick up where the previous attempt left off. Implement the smallest complete, verified slice.
2. Update the plan file as you go: check off finished items, record progress, discoveries, and anything the next attempt must know. Keep the plan readable; if it is crowded, note follow-ups in a new section instead of expanding scope silently.
3. Follow the repository instructions (AGENTS.md) where present.
4. Run only targeted checks for what you changed. Batch test executions; do not rerun unchanged suites for reassurance.
5. Commit logical changes with clear messages when the slice is complete. Do not amend, reset, or force-push.
6. Finish with a short summary: what changed, what remains, and any blockers. If nothing remains, mark the plan complete.`,
  },
  {
    name: 'Refactor and clean up',
    description: 'Survey first, then apply the highest-impact simplification.',
    prompt: `Perform refactoring and cleanup in this repository.

1. Follow the repository instructions (AGENTS.md) where present, especially: reduce code size and complexity without changing behavior.
2. Survey first. Identify the most valuable, highest-impact opportunities; prefer foundational fixes and deduplication over cosmetic churn.
3. Note valuable low-effort improvements you spot along the way (fixes, small features) and fold them in only when they stay in scope.
4. Verify with targeted tests only; batch runs and avoid redundant executions.
5. Commit when finished, with a clear message. End with a short summary of what changed and what you deliberately left alone.`,
  },
  {
    name: 'Profile hot paths',
    description: 'Find low-effort, high-impact CPU/memory wins in tests and hot paths.',
    prompt: `Profile the tests and hot paths in this repository.

1. Find low-effort, high-impact CPU and memory optimization opportunities that do not significantly complicate the architecture.
2. Measure before and after with the smallest repeatable check; do not guess.
3. Apply only the best, proven wins. Keep behavior identical.
4. Run targeted verification, batching executions to save time.
5. Commit when finished. End with a short summary: what was profiled, what changed, and the measured effect.`,
  },
  {
    name: 'Complete planned architecture',
    description: 'Revise and complete the planned architecture, freely refactoring.',
    prompt: `Revise, perfect, enhance, and complete the planned architecture in this repository.

Plan file: {{task.plan}}

1. Read the plan and the current implementation. Achieve the target effectively and efficiently; refactor freely.
2. Ensure existing capabilities are retained or grow. Look for ways to unify and repurpose components, and remove dead weight.
3. Enable further architecture improvements rather than painting into a corner.
4. Update the plan file with progress and remaining work when you finish a slice.
5. Verify with targeted tests only; batch test executions.
6. Commit when finished. End with a short summary of architectural changes and what remains.`,
  },
  {
    name: 'UI/UX audit and polish',
    description: 'Audit usability against the docs, then simplify the UI.',
    prompt: `Audit and improve the UI/UX of this repository.

1. Read the documentation (README.md and related docs) to understand the system's purpose and implemented functionality. Consider how a user smoothly achieves results in each use-case.
2. Optimize usability, ergonomics, and aesthetics. Use screenshots where the project provides them for visual feedback.
3. Follow the repository instructions (AGENTS.md). Consider progressive disclosure and simplifying widgets without sacrificing capability; weigh each widget's importance in the user's current task (size, emphasis, placement).
4. Do not let brittle tests slow development: if a UI test is broken and the behavior is covered elsewhere, relax or remove it and say so in your summary.
5. Verify targeted UI checks only. Commit when finished and summarize: what you changed, what you intentionally did not, and any test you relaxed.`,
  },
];

export interface QuickPrompt {
  name: string;
  prompt: string;
  requireCommit: boolean;
}

/**
 * One-click, read-only prompts shown in the lane header. The dashboard
 * queues these at the front (task.createPrompt with front: true), then
 * resumes the system and starts the project — the operator never has to
 * know about paused/system state.
 */
export const QUICK_PROMPTS: QuickPrompt[] = [
  {
    name: 'Summarize status',
    requireCommit: false,
    prompt: `Summarize the status of this repository without changing anything.

Project: {{project.name}}
Repository: {{project.repoPath}}
Branch: {{git.branch}}
Working tree status:
{{git.status}}
Recent commits:
{{git.recent}}

Inspect the repository (README and instructions files, plan/TODO files, package/test configuration) and report:
1. What this project is for, in two or three sentences.
2. The current branch, dirty files if any, and the last few commits.
3. Which plan/TODO files exist and what remains in each.
4. How tests are run.
5. Any obvious blockers.

Do not edit any files and do not commit. End with exactly 3 next steps.`,
  },
];
