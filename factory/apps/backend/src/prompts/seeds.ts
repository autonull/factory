import type { QuickPrompt } from '@factory/shared';

interface BuiltInPromptJob {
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
  {
    name: 'Run plan sequence',
    description: 'Queue and run multiple detected plan files in sequence.',
    prompt: `Run the plan sequence for this repository.

Detected plan files (in order):
{{#each task.planSequence}}
- {{this}}
{{/each}}

Rules:
1. Start with the first plan file. Implement slices until it is complete (100% progress or all checkboxes done).
2. When a plan is complete, the factory will automatically queue the next plan in the sequence.
3. Update each plan file as you go: check off finished items, record progress, discoveries, and blockers.
4. Follow the repository instructions (AGENTS.md) where present.
5. Run only targeted checks for what you changed. Batch test executions.
6. Commit logical changes with clear messages when each slice is complete.
7. Finish each plan with a summary: what changed, what remains, any blockers.
8. When all plans are complete, mark the sequence complete.`,
  },
];


/**
 * One-click, read-only prompts shown in the lane header. The dashboard
 * queues these at the front (turn.createPrompt with front: true), then
 * resumes the system and starts the project — the operator never has to
 * know about paused/system state.
 */
export const QUICK_PROMPTS: QuickPrompt[] = [
  {
    name: 'Summarize status',
    requireCommit: false,
    agent: 'plan',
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

/**
 * Agent-curated wrap-up prompt (`.8` §2.8.1, S5): queued as a
 * Continue-prompt turn in the lane's current session so the agent —
 * which holds the context — collects remaining work into the next
 * plan-sequence file. Rendered with the usual variables
 * (`work.nextFile` = sequence discovery in prompts/build.ts).
 * When the session is already too full for this turn to fit, the
 * factory-synthetic fallback (turns/service) writes the handoff
 * itself from deterministic facts instead.
 */
export const WRAP_UP_PROMPT = `Wrap up this session and hand off to a fresh one.

This OpenCode session ({{session.id}}) is nearly full. A new session will continue from the plan files alone, so your job now is to leave a complete, accurate record — do not start new feature work.

Remaining unchecked items in the current plan: {{work.remaining}}
Next incomplete item: {{work.next}}

1. Update the current plan file ({{task.plan}}): check off everything that is actually done, and record progress, discoveries, decisions and blockers the next session needs. Be honest — only check what is verified done.
2. Create or update the next plan file in sequence, {{work.nextFile}}: carry over every remaining unchecked item verbatim as checkboxes, ordered as they should be attempted, then add a short handoff section (where the work left off, relevant commits, gotchas). Keep it focused: remaining work only.
3. Commit logical changes with clear messages when the update is complete. Do not amend, reset, or force-push. Run only targeted checks for what you changed, batched.
4. End your final message with a short summary: what state the work is in, what remains in {{work.nextFile}}, and any blockers.`;
