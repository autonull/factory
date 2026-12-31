# OC_TODO15.md — OpenCode handoff: UI/UX audit and polish

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-31.

> `OC_TODO15.md` is briefing/context, not a factory plan. `TODO15.md` is the
> short executable checkbox plan consumed by `continue-plan-loop`. Tick slices
> there as verified.

## 1. Mission

TODO14 made unattended plan execution transition-ready. TODO15 audits and
improves the dashboard UX after a real headless-Chromium screenshot review:
usability, ergonomics, aesthetics, legibility, clarity, and intuitiveness for
the essential workflows (queue objective → watch runner → inspect decisions →
handle gates → edit project/model settings → reload without losing place).

## 2. Current state (facts)

- `pnpm verify` green at 38 files / 264 tests.
- Self-host `autofactory/todo14` achieved via `supervise` baseline.
- Dashboard is a single file `packages/core/src/dashboard.html` with vanilla
  HTML/CSS/JS, served by Fastify; WS RPC at `/ws`.
- Screenshots captured during audit (headless Chromium 159) at
  `/tmp/opencode/ui-{projects,models,objective,mobile}.png`.

## 3. Audit findings (evidence)

### Correctness / clarity

1. **Duplicate id `obj-title`**: the new-objective title input and the
   objective-detail heading share `id="obj-title"`. `getElementById` returns
   the hidden input; objective headings never show the objective title, and
   queueing an objective reads the wrong element. Fix by giving the form field
   its own id (`obj-new-title`).
2. Objective detail sub-line does not show `maxIterations`/`maxAttempts`,
   routing mode, quality floor, or budget; plan progress is only text buried in
   the report metadata.
3. Status badges for `draft`, `blocked`, `abandoned`, `pending` fall back to
   the neutral grey pill; states are hard to scan.
4. Live output has no copy/clear/follow controls and no empty-state guidance.

### Layout / aesthetics / ergonomics

5. All of Add project / Project settings / Project health / New objective are
   stacked on the projects landing view; settings and health dominate the page
   and the primary action (New objective) is near the bottom.
6. Placeholder-only inputs are clipped at fixed widths (`objective id (`,
   `plan path (TOD`, `retention da`, `context toke`). There are almost no
   visible field labels; accessibility and legibility suffer.
7. Model editor card input grid is cramped; summary duplicates editable fields;
   save gives no confirmation toast.
8. Mobile header wraps awkwardly; fixed input widths overflow; forms need
   responsive stacking and nav scrolling.

### Positive findings to preserve

- Dark palette and monospace data styling are coherent.
- Deep links (`#/p/<pid>/o/<oid>/<tab>`), error banner, runner status header,
  project cards sorted by operational priority, and all existing RPC flows work.
- Existing tests are fast and marker-based; keep script-syntax test green.

## 4. Design direction for TODO15

- Dark control-room aesthetic, but with system sans-serif UI text and
  monospace reserved for ids, paths, timestamps, code/output.
- Clear hierarchy: global header/status → nav → summary metrics → primary
  action → project cards → secondary collapsible tools.
- Every input has a visible label (or compact labeled field) and adequate
  width; responsive 1-column stacking on narrow screens.
- Keep all RPC methods/params stable. Prefer small DOM/CSS changes plus UI
  state fields; add marker tests for new controls and keep script parsing test.

## 5. Scope → slices

- **U1** fix duplicate id; theme tokens, typography, spacing, focus-visible,
  aria labels, responsive header/nav/grid, status badge styles.
- **U2** projects overview stats; objective search/filter; collapsible
  add/settings/health sections; New objective placement; project selection sync.
- **U3** objective detail heading/meta correctness; plan progress bar;
  live-output copy/clear/follow; run/decision readability.
- **U4** model add form + inline editor ergonomics with labels and save toast;
  labeled project/health/objective forms.
- **U5** screenshot-based smoke desktop/mobile, `pnpm verify`, README update,
  self-host `autofactory/todo15` achieved.

## 6. Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory serve --port 8093
chromium --headless --no-sandbox --disable-gpu \\
  --screenshot=/tmp/opencode/ui-projects.png --window-size=1280,1400 \\
  http://127.0.0.1:8093/dashboard
pnpm factory objective autofactory todo15 "TODO15 UI/UX audit" --plan TODO15.md --probe verify
pnpm factory run autofactory todo15 supervise
```

## 7. Non-goals

- No new frontend framework or dependency.
- No new RPC surface unless needed by an existing UX gap; keep TODO14 behavior.
- No redesign of flow/planloop semantics.

## 8. Follow-up ideas (not TODO15)

- Objective archive/delete and proposal-creation UI for non-gate proposals.
- Report copy/export, saved filters, keyboard shortcuts for queue/navigation,
  and a timeline/calendar view of upcoming deadlines.

## 9. Outcome (2026-12-31)

- U1–U4 implemented and verified (`pnpm verify`: 38 files / 265 tests).
- Headless Chromium 159 desktop/mobile screenshots reviewed for projects,
  objective, models, and mobile layout; duplicate-id bug fixed; labels,
  hierarchy, responsive stacking, progress bar, live-output controls, and
  inline model editor substantially improved.
- `pnpm factory serve` smoke passed (`/health` 200, `/dashboard` 200).
- Self-host `autofactory/todo15` reached `achieved` via `supervise` baseline.

## 10. Follow-up round after U5 (2026-12-31)

- **U6 implemented** from §8: Report tab has Copy report / Download `.md`
  actions; project/objective filters persist in `localStorage` with a Clear
  control; keyboard shortcuts (`/` search, `n` new objective, `g` then
  `p/i/a/m` navigation) with a header hint and input-focus guard.
- **U7 implemented** from §8: `proposal.add` RPC (pending user proposals with
  validated kind and optional before/after objects) plus an Inbox
  new-proposal form with objective picker and JSON validation.
- **U8 implemented** from §8: `task.archive` moves an objective folder to the
  project `archive/` directory; `task.delete` requires `confirm: true` and
  removes the objective directory; objective detail has Archive/Delete actions.
- **U9 implemented** from §8: optional objective `deadline` (set via CLI,
  dashboard form, or `task.add`) and a Timeline view listing upcoming
  deadlines soonest first with overdue/urgency and status indicators.
- **U10 implemented** (follow-up enhancement): Timeline now generalizes to
  objective deadlines plus all non-delta events (objective/run/step/proposal/
  artifact/feedback/observation/decision/usage/project/other), grouped by date
  with search, type, project, and time-range filters plus refresh.
- All §8 follow-up ideas are now complete (saved filters, report export,
  keyboard shortcuts, proposal-creation UI, objective archive/delete,
  timeline/deadlines, generalized event timeline). Further work needs a new
  numbered `OC_TODO*`/`TODO*` plan; candidate ideas remain in §8's related
  cleanup/UX space.
- `pnpm verify` green; marker tests cover the new controls and script parse.