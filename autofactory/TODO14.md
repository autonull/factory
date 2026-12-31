# TODO14 — Unattended plan transition + daily-driver polish

Short executable plan; see `OC_TODO14.md` for briefing and transition criteria.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] P1 configurable loop/attempt bounds: Objective maxIterations/maxAttempts in schema, task.add, CLI, UI, planloop wiring (tests)
- [x] P2 crash recovery + graceful stop: Runner recovers draft/active objectives on start; stop leaves active resumable; cancel still abandons (tests)
- [x] P3 provider cooldown recovery: non-ready models wait bounded/abortable then retry; configurable cooldown for tests; Decision evidence (tests)
- [ ] P4 runner auto-retry failed plan objectives up to maxAttempts with bounded backoff/Decision; never retry cancelled/awaiting/exhausted (tests)
- [ ] P5 project.update + preflight.get RPCs + dashboard settings/health; inline model editor; URL hash deep links + persistent error banner (tests)
- [ ] P6 Transition verification: unattended fake-opencode e2e (plan tick + transient failure + restart recovery), UI smoke, self-host TODO14 achieved, README updates

Notes:
- Recovery/auto-retry must be idempotent and never duplicate a queued/current objective.
- Keep existing tests/acceptance intact; no new dependency unless essential.
- Dashboard edits must keep script syntax valid and marker tests updated.
