# TODO15 — UI/UX audit and polish

Short executable plan; see `OC_TODO15.md` for the audit briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] U1 visual foundation + accessibility: fix duplicate `obj-title` id; refined dark-theme tokens, mixed sans/mono typography, spacing, focus-visible states; labeled/aria inputs; responsive header/nav/grid; status badge styles for every status (tests)
- [x] U2 projects workflow hierarchy: summary stats + objective search/filter; collapsible add-project/settings/health sections; new-objective action prominent above settings; selected-project sync and clearer empty/loading states (tests)
- [x] U3 objective detail clarity: reliable title/meta including maxIterations/maxAttempts/routing/budget; plan progress bar; live-output copy/clear/follow controls; clearer run/step/decision cards (tests)
- [x] U4 models + form ergonomics: labeled wide-field model add form, responsive inline model editor with save feedback; consistent labels/hints for project/health/objective forms (tests)
- [x] U5 verification + docs: headless desktop/mobile screenshot smoke, UI smoke, README updates, self-host TODO15 achieved
- [x] U6 follow-up UX: report copy/download, persisted project/objective filters with clear action, and keyboard shortcuts (`/` search, `n` new objective, `g` then `p/i/a/m` navigate) with hint (tests)
- [x] U7 proposal creation UI: `proposal.add` RPC for pending user proposals (validated kind, before/after objects) and Inbox new-proposal form with objective picker and JSON validation (tests)
- [x] U8 objective archive/delete UI: `task.archive` (moves objective folder into project archive) and `task.delete` (requires confirm; removes objective files) RPCs with detail actions and tests
- [x] U9 timeline/deadlines: optional objective `deadline` (CLI/dashboard/task.add), Timeline view sorted soonest first with overdue/urgency/status indicators, and `g t` shortcut (tests)
- [x] U10 generalized timeline: combine deadlines with all non-delta events, grouped by date, with search/type/project/time-range filters and refresh (tests)

Notes:
- Keep RPC names stable; keep dashboard marker tests and script-syntax test green.
- No new dependencies; vanilla HTML/CSS/JS only.
- Do not weaken tests or edit acceptance criteria to pass.