# TODO16 — Self-host reliability and operation

Short executable plan; see `OC_TODO16.md` for the briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] S1 model readiness: add `model.sync` RPC to import missing profiles from `opencode models` (with optional enable), report configured/enabled/available/cooling model state in preflight, and add a dashboard Models "Sync from opencode" action (tests)
- [x] S2 model fallback: planloop and LM flows fall back to the next enabled non-cooling model when the selected/env model is disabled, cooling, or missing, recording a decision; fail cleanly with an actionable error when no model is usable (tests)
- [x] S3 models CLI: add `pnpm factory models [--sync] [--enable <id>]` to inspect/synchronize model profiles, update README self-host commands, and cover with tests
- [ ] S4 probe env isolation: strip `AUTOFACTORY_MODEL` from spawned probe environments so `verify`/`test` probes cannot pass only because the runner selected a model; cover with tests
- [ ] S5 plan-loop handoff notes: update continue-plan full/delta prompts to require updating plan notes/progress and recording outcome/remaining work in the plan or handoff; cover with prompt tests
- [ ] S6 models CLI ordering: add `pnpm factory models --order <id1>,<id2>,...` to set model priority order (combined with `--enable`/`--sync`), with tests and README examples
- [ ] S7 self-host docs: document clean-shell verification, model ordering (#1 ultra, #2 super), and probe env isolation in README/OC_TODO16; verification notes

Notes:
- Keep existing RPC names/params stable; additive changes only.
- No new dependencies.
- Do not weaken tests or edit acceptance criteria to pass.
- Work one slice at a time: tick the checkbox and commit before starting the next.
- Current `data/models.json` may be stale; `AUTOFACTORY_MODEL` can select a model explicitly.
