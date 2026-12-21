# Factory2 — Issues & Improvements (Revised)

<!-- factory:progress: 100% -->

**Date:** 2026-12-19
**Context:** UI experimentation with SpaceGraphJS and toy-project

## Delivery Checklist

- [x] WP1 — queue state, pipelining, priority order, fair yielding
- [x] WP2 — startup model validation, API-backed selector, cooldown UI
- [x] WP3.1–3.3 — Wrap Up button, queued lifecycle, queue pane
- [x] WP3.4 — lane header: context %, last tool, current file
- [x] WP4 — queue controls, output preview, stalled badge, streaming
- [x] WP5 — fairness/fallback/wrap-up tests, heartbeat, Prometheus metrics
- [x] WP6 — presets, history search, theme toggle, shortcut docs

---

## Work Packages (Ordered by Priority)

### WP1: Queue Unblocking & Fair Scheduling [HIGH]
*Unblocks everything else. Single workstream.*

| Task | Description | Acceptance | Effort | Status |
|------|-------------|------------|--------|--------|
| 1.1 | Add `queued` task state (between `pending` → `running`) | `task.add` → `queued`; `run.list` shows position; dashboard shows queue | S | ✅ |
| 1.2 | Runner processes queued tasks while one runs (concurrency=1 but pipelined) | Long task + short task: short runs during long's continuation gap | M | ✅ |
| 1.3 | Priority scheduling: dequeue by `priority` column (already in DB) | `reorderTasks` UI reorders queue; runner respects priority | S | ✅ (existing) |
| 1.4 | Fair scheduling: long task yields after `maxRunTimeMs` (config) | 5-min task yields; next priority task runs; original resumes after | M | ✅ |
| 1.5 | Dashboard queue pane: show queued tasks with position/badges | Queue pane lists all `queued` tasks; "waiting for turn/model" | S | ✅ |

**Dependencies:** None. Enables WP2, WP3.

---

### WP2: Model Resolution & Validation [HIGH]
*Fixes silent failures. Independent workstream.*

| Task | Description | Acceptance | Effort | Status |
|------|-------------|------------|--------|--------|
| 2.1 | Startup model validation: probe `opencode api GET /api/model` | If default model missing → warn + auto-pick first available; log decision | S | ✅ |
| 2.2 | Dashboard model selector: fetch from opencode API, not static list | `enqueue.js` calls `opencode api GET /api/model`; unavailable models flagged | S | ✅ |
| 2.3 | Model cooldown UI: countdown timer in lane header + model dropdown | Lane header shows "cooling (45s)"; dropdown shows per-model countdown | S | ✅ |
| 2.4 | Config: `FACTORY_MODEL` validates against opencode at startup | Invalid default → warning + fallback; no silent failure | S | ✅ (part of 2.1) |

**Dependencies:** None. Can run in parallel with WP1.

---

### WP3: Core UX Flows [HIGH]
*User-facing flows that make the tool usable.*

| Task | Description | Acceptance | Effort | Status |
|------|-------------|------------|--------|--------|
| 3.1 | "Wrap Up" button in lane header | Click → sends `task.addPrompt` with wrap-up prompt + `dispatch: "continue"`; task marked done on commit | S | ✅ |
| 3.2 | Add `queued` state to task lifecycle | `pending` (created) → `queued` (dequeued, waiting) → `running` → `done/failed` | S | ✅ |
| 3.3 | Dashboard queue pane: list `queued` tasks with position | Queue pane shows all queued tasks; badge "waiting for turn" / "waiting for model" | S | ✅ |
| 3.4 | Lane header: show context %, last tool, current file | Lane header displays live context %, last tool name, active file path | M | ✅ |

**Dependencies:** 1.1 (queued state), 2.1 (model validation).

---

### WP4: Dashboard Polish [MEDIUM]
*Improves daily usability.*

| Task | Description | Acceptance | Effort | Status |
|------|-------------|------------|--------|--------|
| 4.1 | Queue controls: Cancel all, Pause, Reorder (drag-drop) | Queue pane: "Pause" button, drag handles on tasks, "Cancel all" | M | ✅ |
| 4.2 | Run output preview in queue pane | Expandable run cards: last 10 lines, context %, duration, status | S | ✅ |
| 4.3 | Model cooldown countdown in lane header + dropdown | Lane header: "cooling (45s)"; dropdown: per-model countdown | S | ✅ (2.3) |
| 4.4 | Stalled task badge in lane header | "stalled (2m)" badge when stall timeout approaching | S | ✅ |
| 4.5 | Run output streaming in queue cards | `output` events update queue run cards in real-time | S | ✅ |

**Dependencies:** 1.1 (queued state), 3.3 (queue pane).

---

### WP5: Reliability & Observability [MEDIUM]
*Hardening & tests.*

| Task | Description | Acceptance | Effort | Status |
|------|-------------|------------|--------|--------|
| 5.1 | Startup model validation (WP2.1) + config default fix | Default model validated; missing → warning + auto-pick | S | ✅ |
| 5.2 | Integration test: queue fairness | 1 long + 5 short tasks → short tasks complete before long monopolizes | M | ✅ |
| 5.3 | Integration test: model fallback chain | Primary fails → cooldown → fallback used → task completes | M | ✅ |
| 5.4 | Integration test: "Wrap Up" flow E2E | Click button → agent finishes → commits → task done | M | ✅ |
| 5.5 | WebSocket heartbeat: increase timeout for background tabs | 60s ping → 120s; 30s interval → 60s | S | ✅ |
| 5.6 | Metrics: add Prometheus text format endpoint | `/metrics` returns both JSON and Prometheus text | S | ✅ |

**Dependencies:** WP1, WP2.

---

### WP6: Nice-to-Have [LOW]
*Quality of life.*

| Task | Description | Acceptance | Effort |
|------|-------------|------------|--------|
| 6.1 | Task presets UI in enqueue pane | Dropdown to select `PROMPT_PRESETS` when adding task | S | ✅ |
| 6.2 | Run history search/filter | Search by task ID, model, date range, status | S | ✅ |
| 6.3 | Prometheus text format metrics | `/metrics` returns Prometheus format + JSON | S | ✅ (5.6) |
| 6.4 | Dark/light theme toggle | Toggle in sidebar; persists in localStorage | S | ✅ |
| 6.5 | Keyboard shortcuts: document all in help modal | `?` modal shows all shortcuts including `Ctrl+Enter` | S | ✅ |

**Dependencies:** None. Can pick up anytime.

---

## Dependencies Graph

```
WP1 (Queue) ──┬──► WP3 (UX Flows) ──► WP4 (Dashboard)
              │
              └──► WP4 (Dashboard)

WP2 (Model) ──► WP3 (UX Flows)

WP1 + WP2 ──► WP5 (Reliability)

WP4 ──► WP6 (Nice-to-Have)
```

---

## Consolidated Components (Resourceful Reuse)

| Component | Current Location | Unified Into | Rationale |
|-----------|------------------|--------------|-----------|
| Model selector logic | `packages/core/src/model-registry.ts` | Single module in core | ✅ `model-selector.ts` removed; dashboard uses core APIs |
| Task state machine | `packages/core/src/task-state.ts` | Centralized transitions | ✅ `pending`→`queued`→`running`→`done/failed/stopped` validated |
| Model resolution | `models.ts` + `context-window.ts` + startup | `packages/core/src/model-registry.ts` | ✅ single source for list, validation, cooldown |
| Queue scheduling | `packages/core/src/scheduler.ts` | PQueue extracted from runner | ✅ priority, fairness, yielding, pause/cancel |
| Task lifecycle events | `packages/core/src/task-events.ts` | Single event emission point | ✅ `recordEvent` + `emit` pairs replaced across runner, continuation, recovery, preflight, handlers |

**New modules (created 2026-12-19):**
- [x] `task-state.ts` — state transitions, validation
- [x] `model-registry.ts` — opencode API sync, validation, cooldown
- [x] `scheduler.ts` — priority, fairness, yielding, pipelining
- [x] `task-events.ts` — single event + snapshot emission point

### Consolidation Pass (2026-12-19)

| Module | Lines | Responsibility |
|--------|-------|----------------|
| `task-state.ts` | 78 | `TASK_STATUSES`, transition table, `canTransition`, `isRetryable`, `isRemovable`, `setTaskStatus` |
| `model-registry.ts` | 170 | model list from DB/env, candidate order, cooldown table, API validation, fallback pick, `createModelRegistry` |
| `scheduler.ts` | 148 | PQueue ownership, dedupe/reload, priority dequeue, pause/resume, cancel queued, `otherQueuedCount`, `shouldYieldTask` |
| `task-events.ts` | 31 | `createEventLogger`: persist with retention, broadcast event, broadcast snapshot (backend snapshot override) |

- `runner.ts` 678 → 618 lines: queue bookkeeping, yield policy, and event emission extracted.
- `model-selector.ts` deleted; `runner.ts` and `preflight.ts` import the registry.
- `models.ts` keeps error classification and context-window lookup.
- `recovery.ts`, `retryTask`, `removeTask`, stop/cancel paths now use `setTaskStatus`.
- `continuation.ts`, `preflight.ts`, `recovery.ts`, and backend handlers now emit through `createEventLogger`; duplicate `recordEvent` + `emit` pairs removed.

**Verification:** `npx tsc --noEmit` clean; `npx vitest run` 65/65 pass.

**Remaining:** none in WP1–WP6 and none in the Components table.

### Post-Completion Audit (2026-12-20)

Claims re-checked against code. One regression found and fixed:

- **Dashboard tick loop was dead code.** `tick()` (cooldown countdowns, elapsed timers, stalled badge) was defined in `shared/state.js` but never scheduled after the dashboard modularization (`48c4799`) — the pre-modularization `setInterval(tick, 1000)` was dropped. Restored in `apps/dashboard/app.js`. Countdown/stalled UI previously only refreshed on unrelated snapshot renders.
- Stale dashboard heartbeat constants (30s/60s, unused) removed; the server owns the heartbeat (60s ping, 120s timeout, WP5.5).

Everything else verified present: queue pause/cancel/drag-reorder, run previews + streaming, runs view search/filters/date range, presets, theme toggle, shortcut modal + Ctrl+K, Prometheus metrics, wrap-up flow.

### Dashboard fixes (post-plan, 2026-12-21)

- **Sidebar froze in lane view.** `createSidebarPane.update()` detached its element via `replaceWith()` without updating `this.el`/closure reference, so `pane.el` pointed at a dead node after the first update. Now keeps the reference current.
- **Non-lane views (overview/models/activity/runs) wiped the whole app on every render.** `render()` did `app.replaceChildren(...)` per WebSocket event, destroying form focus/scroll and making inputs unusable mid-type. Now preserves the `.app` shell and only replaces sidebar/main contents; restores focus to the matching input after rebuild.

---

## Priority Order (Next 3 Sessions)

### Session 1: Unblock Queue ✅ DONE
1. ✅ Add `queued` state (1.1, 3.2)
2. ✅ Pipeline runner: process queued while running (1.2)
3. ✅ Priority dequeue (1.3) — existing `reorderTasks`
4. ✅ Fair scheduling: maxRunTimeMs yielding (1.4)

### Session 2: Model Fix + Wrap Up ✅ DONE
1. ✅ Startup model validation (2.1)
2. ✅ Dashboard model selector from opencode API (2.2)
3. ✅ Wrap Up button (3.1)
4. ✅ Model cooldown UI (2.3)

### Session 3: Dashboard Queue UX ✅ DONE
1. ✅ Queue pane shows queued tasks (3.3)
2. ✅ Context % in lane header (3.4)
3. ✅ Queue controls: pause, reorder, cancel (4.1)

---

## Success Metrics

| Metric | Target |
|--------|--------|
| Queue latency (task created → running) | < 5s for short tasks |
| Long task yield interval | ≤ 5 min (configurable) |
| Model validation at startup | 100% (warn if missing) |
| Wrap Up → commit time | < 30s |
| Dashboard queue accuracy | 100% (position matches runner) |
| Stalled task detection | < 60s after stall timeout |

---

## Completed (This Session)

| Item | Commit |
|------|--------|
| Split runner.ts into 5 modules | `3e5f05a` |
| Upgrade TypeScript 7, Vitest 5 | `fef0c6b` |
| Health/metrics endpoints | `48c4799` |
| Task reordering (`reorderTasks`) | `48c4799` |
| File I/O handlers | `48c4799` |
| Dashboard modularization (panes/) | `48c4799` |
| Model selector shared module | `3e5f05a` |
| **Add `queued` task state (1.1, 3.2)** | `31289c3` |
| **Dashboard queue pane shows queued tasks with position (1.5, 3.3)** | `31289c3` |
| **Consolidation: `task-state`, `model-registry`, `scheduler`** | `f1d5aa6` |
| **Consolidation: `task-events` single emission point** | `d2ebe90` |
| **Audit fix: restore dashboard 1s tick loop (WP2.3/WP4.3/WP4.4)** | (this commit) |

---

## Notes

- **Single-threaded runner is OK** — pipeline it, don't parallelize (DB contention, session mgmt)
- **Model resolution must hit opencode API** — static lists rot
- **Queued state is the key** — enables all dashboard visibility
- **Wrap Up = fresh dispatch with wrap prompt** — reuses existing continuation logic
- **Tests drive design** — write WP5 tests before/with implementation