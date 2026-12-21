# Factory2 — Plan & Implementation Record

**Status:** complete — WP1 through WP6, plus component consolidation
**Updated:** 2026-12-21

## Summary

Every work package is done. `runner.ts` was split into `task-state`, `model-registry`, `scheduler`, and `task-events`; `model-selector.ts` was deleted. Post-completion regressions (dashboard tick loop, sidebar freeze, input focus loss) were fixed. Verified: `npx tsc --noEmit` clean; `npx vitest run` — 65/65 pass.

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
- **Sidebar froze in lane view** — `replaceWith()` orphaned its element; the reference is now kept current.
- **Non-lane views wiped the whole app on every render** — now preserves the `.app` shell, replaces only sidebar/main contents, and restores input focus after rebuild.

## UI reorganization (2026-12-21)

The dashboard was reorganized to declutter and improve flow:

- **Removed the GoldenLayout dock** (8 draggable, buggy panes: lane-header, enqueue, queue, output, events, advanced, plan, sidebar) in favor of a clean shell: top app bar + lane sidebar + main content.
- **Removed the "Toggle sidebar" button** — the sidebar stays in place; the lane view is now a focused two-column layout (enqueue + queue left, live output right).
- **Decluttered:** merged redundant info (lane-header/output/overview all showed model+counts+context), dropped the sparkline and duplicate stats, folded plan/events/advanced/sidebar panes into their proper views.
- **Better flow:** overview (lane cards) → lane (focused queue + output + actions) → models/activity/runs as dedicated pages.
- Preserved all RPC functionality (pause/cancel/reorder, continue/retry/wrap-up, model add/fetch/enable, run history) and keyboard shortcuts.
- Rewrote `style.css` for the new layout; all dashboard JS passes `node --check`.
