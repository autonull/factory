# TODO12 — Trajectory / supervise (P4)

Short executable plan; see `OC_TODO12.md` for briefing and deferred roadmap.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [ ] W1 trajectory summary builder from runs/observations/decisions/usage (tests)
- [ ] W2 no-progress and repeat-failure detectors + bounded retry/replan/backtrack/degrade rules (tests)
- [ ] W3 supervise flow: deterministic baseline + optional contracted LM replan (tests)
- [ ] W4 branch/worktree experiments: isolation, probe comparison, keep/discard decision evidence (tests) or document deferral
- [ ] W5 Verification: pnpm verify + UI smoke + self-host TODO12 achieved; update README + OC_TODO13

Notes:
- Keep single-threaded and bounded; observations/decisions/usage are already
  persisted per objective.
- Prefer deterministic baseline before any LM replan; record decision evidence.
