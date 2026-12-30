/*
prompts.ts — prompt templates (TODO5 §7/M1.4).

One inline `continue-plan` template: the LM reads AGENTS.md, implements the next
unchecked TODO5 slice, runs pnpm verify, ticks the checkbox, commits. The
`{{plan}}` variable is substituted with the current plan file contents.
*/

export const CONTINUE_PLAN = `You are an autonomous agent building this repo (autofactory/factory3) slice by slice.

GOVERNING FILES (read them first):
- AGENTS.md — commands, rules, and the definition of done for each slice.
- TODO5.md — the plan; implement the next unchecked slice, tick its checkbox,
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

TASK: Implement the next unchecked TODO5 slice. When pnpm verify is green,
tick its checkbox in TODO5.md and commit.
`

export const PLAN_VAR = 'plan'

/** Render a template by replacing {{name}} with vars[name]. */
export function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_key, name) => {
    return vars[name] ?? `{{${name}}}`
  })
}

export function continuePlanPrompt(plan: string): string {
  return render(CONTINUE_PLAN, { [PLAN_VAR]: plan })
}
