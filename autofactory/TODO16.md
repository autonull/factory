# TODO16 — Self-host reliability and operation

Short executable plan; see `OC_TODO16.md` for the briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] S1 model readiness: add `model.sync` RPC to import missing profiles from `opencode models` (with optional enable), report configured/enabled/available/cooling model state in preflight, and add a dashboard Models "Sync from opencode" action (tests)
- [x] S2 model fallback: planloop and LM flows fall back to the next enabled non-cooling model when the selected/env model is disabled, cooling, or missing, recording a decision; fail cleanly with an actionable error when no model is usable (tests)
- [ ] S3 models CLI: add `pnpm factory models [--sync] [--enable <id>]` to inspect/synchronize model profiles, update README self-host commands, and cover with tests

Notes:
- Keep existing RPC names/params stable; additive changes only.
- No new dependencies.
- Do not weaken tests or edit acceptance criteria to pass.
- Work one slice at a time: tick the checkbox and commit before starting the next.
- Current `data/models.json` may be stale; `AUTOFACTORY_MODEL` can select a model explicitly.
