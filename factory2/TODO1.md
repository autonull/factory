# Factory2 — Plan & Implementation Record

**Status:** complete — WP1 through WP6, component consolidation, and TODO2 UI/UX refactor
**Updated:** 2026-12-21

## Summary

Every work package is done. `runner.ts` was split into `task-state`, `model-registry`, `scheduler`, and `task-events`; `model-selector.ts` was deleted. Post-completion regressions (dashboard tick loop, sidebar freeze, input focus loss) were addressed, and the superseding `TODO2.md` UI/UX refactor is complete. Verified: `npx tsc --noEmit` clean; `npx vitest run` — 65/65 pass.

## What was built

### Queue & scheduling (WP1)
- `queued` task state between `pending` → `running`
- Pipelined runner: concurrency=1 but processes queued work while one task runs
- Priority dequeue by DB `priority` column
- Fair yielding: long tasks yield after `maxRunTimeMs` so queued tasks finish first, then resume
- Dashboard queue pane with positions and badges

### Model resolution (WP2)
- Startup model validation against the opencode API, with warning + auto-fallback
- Dashboard model selector fetched from the opencode API (not a static list)
- Model cooldown UI with countdown timers in the lane header and dropdown

### Core UX (WP3)
- Wrap Up button in the lane header (queues a wrap-up prompt, `dispatch: "continue"`)
- Queued task lifecycle: `pending → queued → running → done/failed`
- Dashboard queue pane listing `queued` tasks with position
- Lane header: live context %, last tool, current file

### Dashboard polish (WP4)
- Queue controls: Pause, Cancel all, drag-drop reorder
- Run output previews: last 10 lines, context %, duration, status
- Stalled task badge in the lane header
- Run output streaming into queue cards in real time

### Reliability & observability (WP5)
- Integration tests: queue fairness, model fallback chain, Wrap Up flow E2E
- WebSocket heartbeat: 60s ping, 120s timeout (background-tab safe)
- Prometheus text-format `/metrics` endpoint alongside JSON

### Quality of life (WP6)
- Task presets dropdown in the enqueue pane
- Run history search/filter by task ID, model, date range, status
- Dark/light theme toggle persisted in localStorage
- Keyboard shortcut documentation in the `?` modal, plus Ctrl+K command palette

## Consolidated components

| Module | Responsibility |
|--------|----------------|
| `task-state.ts` | Status transition table, validation, guarded `setTaskStatus` |
| `model-registry.ts` | Model list, selection order, cooldowns, opencode API validation, fallback pick |
| `scheduler.ts` | PQueue pipeline, priority dequeue, pause/resume, cancel, fair-yield policy |
| `task-events.ts` | Single event + snapshot emission point |

`model-selector.ts` deleted; its duties merged into `model-registry.ts`. `models.ts` keeps error classification and context-window lookup.

## Design notes

- Single-threaded runner, pipelined — not parallelized (avoids DB contention and session-management issues).
- Model resolution hits the opencode API; static lists rot.
- The `queued` state is the key enabler for dashboard visibility.
- Wrap Up = a fresh dispatch with a wrap prompt, reusing existing continuation logic.
- Tests drive design.

## Regressions fixed post-completion

- **Dashboard tick loop was dead code** after modularization — restored `setInterval(tick, 1000)` so cooldown countdowns and the stalled badge update live.
- **Sidebar/input focus loss** — the old sidebar pane used `replaceWith()`, orphaning its element. TODO2 removed that pane and introduced one persistent `.app` shell (sidebar + main + overlay root) that replaces only view content and restores focus for form controls/buttons across snapshot renders.
- **Non-lane views wiped the whole app on every render** — corrected in TODO2: the shell is created once and only the main view content (or lane pane data) is updated.

## UI/UX refactor — TODO2 (2026-12-21) — complete

`TODO2.md` superseded the earlier aspirational UI notes and is fully implemented. The shipped dashboard now has:

- One persistent `.app` shell (sidebar, main view, overlay root), focus-safe modal overlays, and one focus/state-preserving render path.
- No GoldenLayout: vendor assets, dependency, build script, and `sidebar.js`/`lane-header.js` panes were removed. GoldenLayout was never actually removed by the earlier reorganization note; TODO2 completed that migration.
- A fixed lane layout: full-width header (back link, name, status, branch, session, model selector/hint, counts, context %, last tool/current file, stall badge), dominant output pane with 3-row header and sticky Stop/Continue/Retry/Wrap-up action bar, and right tabbed panel: **Add task**, **Tasks**, **Plan**, **Settings**, **Log**.
- TODO plan chips + custom path input, dispatch selector (never silently reset), preset/prompt actions with queued feedback, Continue/Wrap-up `dispatch: "continue"` semantics, Plan editor (`project.readFile`/`writeFile`), Settings (clear session, limits, guarded Remove lane), lane-scoped Log with filters/export, and shared event rendering.
- Model page markup/CSS aligned with `.model-list`/`.model-row`/`.model-main`/`.model-rank`/`.model-actions`; cooldown comparison uses `Date.now()` so expired cooldowns are ready; `apiProvider` defaults to `''`; `Fetch from opencode API` is behind `<details>`.
- Keyboard shortcuts retained plus `P` for Plan; `B` now toggles the responsive sidebar drawer; `?` modal and command palette updated; `Esc` closes modals before stopping runs; typing in forms never fires shortcuts.
- Responsive drawer/sidebar stacking, accessibility roles/labels/live regions, cleaned CSS tokens/themes, and refreshed screenshots.
- Verification: `npx tsc --noEmit` clean, `npx vitest run` 65/65 pass, and ad-hoc headless Chromium smoke checks passed with no console errors. No backend schema or RPC changes were made.
- **Post-TODO2 follow-up (2026-12-21):** cleared 612 accidentally bulk-added models, added `Clear all models` + fetch-preview/`model.addMany` (additive RPCs, no schema change), long-queue filter/cap, moved Add task from a tab into a header-button modal (`A`), and surfaced plan path/iteration on task rows. See the follow-up section in `TODO2.md`.
