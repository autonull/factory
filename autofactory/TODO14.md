# TODO14 — Daily-driver polish & configuration

Short executable plan; see `OC_TODO14.md` for briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [ ] P1 project settings: project.update RPC + dashboard edit form for name/repoPath/maxAutonomy/push/artifacts config (tests)
- [ ] P2 preflight RPC + dashboard project health panel (tests)
- [ ] P3 inline model editor replacing prompt() dialogs for quality/priority/contextWindow/price (tests + UI markers)
- [ ] P4 dashboard deep links (project/objective/tab hash) + persistent connection/error banner (tests/markers)
- [ ] P5 Verification: pnpm verify + UI smoke + self-host TODO14 achieved; update README + next handoff note

Notes:
- Keep project.update validation strict (slug/id unchanged, maxAutonomy L0–L5,
  push boolean, artifact dir non-escaping, retentionDays positive int).
- Keep existing CLI preflight behavior; `preflight.get` reuses `runPreflight`.
- Never weaken tests/acceptance; validate dashboard script syntax after edits.
