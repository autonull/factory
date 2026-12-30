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

PLAN FILE CONTENTS:
{{plan}}

TASK: Implement the next unchecked {{planPath}} slice. When pnpm verify is green,
tick its checkbox in {{planPath}} and commit.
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

RULES:
- One slice at a time; do not start the next until pnpm verify passes.
- Add or update tests for every new module; do not weaken or delete tests.
- Never weaken acceptance criteria or delete tests to make them pass.
- Commit each slice with a clear message; use a message file for backticks.
- No push, no external communication.

TASK: Implement the next unchecked slice: {{next}}. Do not claim completion
unless every checkbox is ticked in {{planPath}}. When pnpm verify is green,
tick its checkbox in {{planPath}} and commit.
`

export const PLAN_VAR = 'plan'

/** Render a template by replacing {{name}} with vars[name]. */
export function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_key, name) => {
    return vars[name] ?? `{{${name}}}`
  })
}

export function continuePlanPrompt(plan: string, planPath: string): string {
  return render(CONTINUE_PLAN, { [PLAN_VAR]: plan, planPath })
}

export function continuePlanDeltaPrompt(vars: {
  planPath: string
  next: string
  done: string
  total: string
  branch: string
  dirty: string
  lastVerify: string
}): string {
  return render(CONTINUE_PLAN_DELTA, vars)
}
