# TODO8 — Cutover from factory2 to autofactory

Short executable plan; see `OC_TODO8.md` for briefing and deferred roadmap.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] A1 Prompt objectives + builtin prompt flow (types, flows, runner, CLI, server, UI, tests)
- [ ] A2 Port prompt presets (prompt.presets RPC, --preset, UI; tests)
- [ ] A3 Model discovery/edit RPCs + Models UI (model.fetch/update/reorder; tests)
- [ ] A5 Cutover: root scripts -> autofactory, docs, stop factory2 (reference only)
- [ ] A6 Verification: pnpm verify + UI smoke + self-host TODO8 achieved; update README

Notes:
- A4 (context-threshold auto-fresh) deferred to TODO9: delta prompts and
  context-error recovery already cover the failure mode; see `OC_TODO9.md`.
- `TODO*.md` is the factory plan scanner pattern; this file is executable.
