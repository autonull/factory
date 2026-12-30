# Autofactory (factory3) — Agent Instructions

This repository is **autofactory**. When working inside `autofactory/`, follow
this file first. The workspace-level `/home/me/bizagent/AGENTS.md` describes a
different project (the grant workspace) — ignore its commands and layout here.

## What we are building

See the **plan file named in your task** (e.g. `TODO13.md`) and `README.md`
(overview) / `HANDOFF.md` (final state). Goal: factory2-parity workflow on the
metamodel. **Roadmap TODO5–TODO13 complete:** autofactory is the single active
tool; root `pnpm factory*` scripts point here; `factory2/` and
`factory-archive/` are reference only. Work top to bottom in the given plan file: implement the **next
unchecked slice** as the smallest complete, verified change, tick its checkbox,
commit.

## Commands (run from `autofactory/`)

- `pnpm verify` — `tsc --noEmit && vitest run`. **This is the acceptance gate.**
- `pnpm test` — vitest
- `pnpm typecheck` — `tsc --noEmit`
- `pnpm factory <args>` — CLI entry (`init`, `objective`, `run`, `list`)

## Rules

- One slice at a time. Do not start the next slice until `pnpm verify` passes.
- Add or update tests for every new module/behaviour. **Do not weaken or delete
  tests, and do not edit acceptance criteria, to make them pass.**
- Stay inside `autofactory/`. Do not modify `factory2/`, `factory-archive/`, or
  other workspace directories.
- Follow the decisions in `TODO5.md` §9. Flat modules in
  `packages/core/src/<module>.ts`. zod v4: defaults go in constructors, never
  `.default()` on schemas.
- No new dependency unless TODO5 requires it; prefer Node builtins.
- Commit each slice with a clear message. Use a message file plus
  `git commit -F <file>` when the message contains backticks (the shell eats
  them otherwise).
- Before committing: `git status`, `git diff`, `pnpm verify`. Leave the tree
  clean.
- If a slice is ambiguous, implement the smallest version consistent with
  TODO5 §9, note it in the commit body, and continue.
- Never push, publish, or communicate externally.

## Definition of done for a slice

1. `pnpm verify` exits 0.
2. The slice's checkbox in the given plan file is ticked `[x]`.
3. A commit contains the change.
