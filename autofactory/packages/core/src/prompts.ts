/*
prompts.ts — prompt templates (TODO5 §7/M1.4, extended in TODO6 D1).

Two inline templates:
  - `continue-plan` (full plan): first iteration of the loop; the LM reads the
    whole plan file.
  - `continue-plan-delta` (delta): subsequent iterations; cheap, survives fresh
    restarts, and never lets the LM's self-reported progress override the
    checkbox-derived loop condition.

Both keep the gate (`pnpm verify`) and the "never weaken tests/acceptance"
guardrail lines.
*/

import { type Feedback } from './types.js'

export const CONTINUE_PLAN = `You are an autonomous agent building this repo (autofactory/factory3) slice by slice.

GOVERNING FILES (read them first):
- AGENTS.md — commands, rules, and the definition of done for each slice.
- {{planPath}} — the plan; implement the next unchecked slice, tick its checkbox,
  run \`pnpm verify\` (tsc + vitest must exit 0), then commit one logical change.
- The plan file below ({{plan}}).

RULES:
- One slice at a time; do not start the next until pnpm verify passes.
- Add or update tests for every new module; do not weaken or delete tests.
- Never weaken acceptance criteria or delete tests to make them pass.
- Commit each slice with a clear message; use a message file for backticks.
- No push, no external communication.

RECENT FEEDBACK:
{{feedback}}

PLAN FILE CONTENTS:
{{plan}}

TASK: Implement the next unchecked {{planPath}} slice. When pnpm verify is green,
tick its checkbox in {{planPath}} and commit.

HANDOFF NOTES (required):
- After completing the slice, update {{planPath}} with:
  - Progress notes: what was done, what changed, any decisions made
  - Outcome: whether the slice was achieved, any issues encountered
  - Remaining work: what still needs to be done for subsequent slices
- This enables clean continuation in fresh sessions and preserves context.
`

export const CONTINUE_PLAN_DELTA = `You are an autonomous agent building this repo (autofactory/factory3) slice by slice.

GOVERNING FILES (read them first):
- AGENTS.md — commands, rules, and the definition of done for each slice.
- {{planPath}} — the plan; implement the next unchecked slice, tick its checkbox,
  run \`pnpm verify\` (tsc + vitest must exit 0), then commit one logical change.

PROGRESS:
- {{done}} of {{total}} checkboxes complete
- Next item: {{next}}
- Last verify result: {{lastVerify}}
- Git: {{branch}}, {{dirty}}

FEEDBACK:
{{feedback}}

RULES:
- One slice at a time; do not start the next until pnpm verify passes.
- Add or update tests for every new module; do not weaken or delete tests.
- Never weaken acceptance criteria or delete tests to make them pass.
- Commit each slice with a clear message; use a message file for backticks.
- No push, no external communication.

TASK: Implement the next unchecked slice: {{next}}. Do not claim completion
unless every checkbox is ticked in {{planPath}}. When pnpm verify is green,
tick its checkbox in {{planPath}} and commit.

HANDOFF NOTES (required):
- After completing the slice, update {{planPath}} with:
  - Progress notes: what was done, what changed, any decisions made
  - Outcome: whether the slice was achieved, any issues encountered
  - Remaining work: what still needs to be done for subsequent slices
- This enables clean continuation in fresh sessions and preserves context.
`

export const PLAN_VAR = 'plan'

export const PROGRESS_REPORT_RULE =
  'End your reply with one line: `Plan progress: <N>%` (estimated percentage of the plan completed so far).'

export interface PromptPreset {
  id: string
  name: string
  needsPlan: boolean
  template: string
}

export const PROMPT_PRESETS: PromptPreset[] = [
  {
    id: 'continue-plan',
    name: 'Continue plan + commit',
    needsPlan: true,
    template: `Continue implementing the \`{{plan}}\` plan
- After completing work:
  - Update the plan to track progress and facilitate/clarify remaining work
  - git commit

- Minimize/batch unnecessary/redundant test executions, saving time/energy
- ${PROGRESS_REPORT_RULE}`,
  },
  {
    id: 'continue-plan-agents',
    name: 'Continue plan (AGENTS + README)',
    needsPlan: true,
    template: `Continue implementing the \`{{plan}}\` plan
- Follow \`AGENTS.md\` code guidelines and principles
- \`README.md\` for overview/reference
- When complete, update the plan file with:
    - progress made
    - notes facilitating/clarifying remaining work
    - new improvement opportunities
- Commit after successful task completion
- Minimize unnecessary/redundant test executions to save time and energy
- ${PROGRESS_REPORT_RULE}`,
  },
  {
    id: 'refactor',
    name: 'Refactor / cleanup',
    needsPlan: false,
    template: `Perform refactoring/cleanup throughout the codebase.
- Apply \`AGENTS.md\` guidelines/principles, especially:
  - Reduce code size and complexity
- First survey the codebase to prioritize the most valuable/highest-impact opportunities
- In the process, consider valuable/low-effort opportunities to: improve, fix, expand functionality
- After completion: commit the changes`,
  },
  {
    id: 'cleanup',
    name: 'Code cleanup (foundational)',
    needsPlan: false,
    template: `Code cleanup and refactoring
- Follow \`AGENTS.md\` guidelines
- Focus on foundational code
- Focus on significant impact
- Consider unifying/deduplicating redundant functionality
- Consider optimizations not introducing significant additional complexity
- See \`README.md\` for background knowledge
- When finished, commit the changes`,
  },
  {
    id: 'profile',
    name: 'Profile tests / hot paths',
    needsPlan: false,
    template: `Profile the tests / hot paths to find low-effort/high-impact cpu/memory optimization opportunities that don't significantly complexify the architecture. Choose the best ones and apply them, committing when finished.`,
  },
  {
    id: 'revise-plan',
    name: 'Revise / perfect plan & results',
    needsPlan: false,
    template: `Revise/perfect/enhance/complete the plan and its results
- Achieve results effectively/efficiently
- Freely refactor
- Ensure capabilities retained or grow
- Resourcefully consider ways to unify and repurpose components
- Enable further improvements`,
  },
  {
    id: 'ui-ux',
    name: 'Audit / improve UI/UX',
    needsPlan: false,
    template: `Audit/Improve UI/UX:
- Read \`README.md\` to understand the system's purpose, potential, and implemented functionality.
- Understand all functionality. Consider how a user can smoothly achieve results in each use-case.
- Optimize usability, ergonomics, aesthetics.
- Follow \`AGENTS.md\` guidelines and principles.
- UI Refactoring: consider progressive disclosure and ways to simplify UI without sacrificing capability.`,
  },
]

export function getPreset(id: string): PromptPreset | undefined {
  return PROMPT_PRESETS.find((p) => p.id === id)
}

export function renderPreset(
  preset: PromptPreset,
  vars: Record<string, string> = {},
): string {
  return render(preset.template, { [PLAN_VAR]: '', ...vars })
}

/** Render a template by replacing {{name}} with vars[name]. */
export function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_key, name) => {
    return vars[name] ?? `{{${name}}}`
  })
}

export function renderFeedbackContext(feedback: Feedback[]): string {
  const recent = feedback.slice(-10)
  if (recent.length === 0) return 'none'
  return recent
    .map((f) => `- ${f.kind}/${f.source}: ${JSON.stringify(f.signal)}`)
    .join('\n')
}

export function continuePlanPrompt(
  plan: string,
  planPath: string,
  feedback = 'none',
): string {
  return render(CONTINUE_PLAN, { [PLAN_VAR]: plan, planPath, feedback })
}

export function continuePlanDeltaPrompt(vars: {
  planPath: string
  next: string
  done: string
  total: string
  branch: string
  dirty: string
  lastVerify: string
  feedback?: string
}): string {
  return render(CONTINUE_PLAN_DELTA, {
    ...vars,
    feedback: vars.feedback ?? 'none',
  })
}
