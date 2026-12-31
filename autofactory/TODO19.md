# TODO19 — Loop hygiene and model guardrails

Short executable plan; see `OC_TODO19.md` for the briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] M1 slot-wait decision cleanup: stop recording `model slot wait` decisions for negligible waits and remove duplicate decision paths between slot release and planloop/flow; only record meaningful waits/fallbacks; tests
- [ ] M2 duplicate plan guard: `task.add` rejects a second non-terminal objective for the same project + planPath unless `allowDuplicatePlan: true`; clear actionable error; dashboard/API tests; docs
- [ ] M3 plan-loop stagnation guard: stop a plan loop with a decision when checkbox progress is unchanged for N iterations (configurable, default 3) instead of burning to maxIterations; tests
- [ ] M4 model add validation: `model.validate` RPC checks an id against `opencode models` (known + matches) and Models add flow warns non-blockingly when unknown; tests
- [ ] M5 docs and verification: document duplicate-plan guard, stagnation guard, validation, and update README/OC_TODO19 outcome + remaining factory2 TODO3 mapping; clean-shell `pnpm verify`

Notes:
- Additive changes only; keep RPC names/params stable; no new dependencies.
- Do not weaken tests or edit acceptance criteria to pass.
- Work one slice at a time: tick the checkbox and commit before starting the next.
- Models are prioritized Ultra (#1) then Super (#2); no `AUTOFACTORY_MODEL` override needed.
