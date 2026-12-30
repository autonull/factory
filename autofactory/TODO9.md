# TODO9 — Autonomy that bites (P1)

Short executable plan; see `OC_TODO9.md` for briefing and deferred roadmap.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] T1 thrift routing modes in models/planloop (priority/frugal/balanced/quality; tests)
- [x] T2 rigor required probes and oversight gates from dials (tests)
- [x] T3 autonomy preset selector + effective policy display + objective override (server/UI; tests)
- [ ] T4 context-threshold auto-fresh (deferred A4) if cheap; else document deferral
- [ ] T5 Verification: pnpm verify + UI smoke + self-host TODO9 achieved; update README + OC_TODO10

Notes:
- Dials come from `compileControlModel(autonomy)` snapshot on `FlowRun.policy`.
- Keep existing L0–L5 grants and policy snapshots; add enforcement, do not
  weaken existing grants/acceptance.
