# Factory2 — Issues & Improvements

**Date:** 2026-12-19
**Context:** UI experimentation with SpaceGraphJS and toy-project

---

## Core Issues (Blocking)

### 1. Stuck Queue — Single Long-Running Task Blocks All Others
- **Symptom:** One task (spacegraphjs7, 20+ min) runs; all other tasks sit in `pending` with empty `run.list`
- **Root cause:** Runner has `concurrency: 1` but pending tasks aren't dequeued until the active run finishes. The queue doesn't process the next task until the current one fully completes (including continuation logic).
- **Impact:** No parallelism, no fair scheduling, user can't interleave quick tasks.

### 2. Missing "Queued" Task State
- **Symptom:** `task.add` creates `status: "pending"` immediately, but `run.list` returns `[]` until the runner actually starts it.
- **Root cause:** No intermediate state between `pending` (created) and `running` (dequeued).
- **Impact:** Dashboard can't show queue position, user can't distinguish "waiting for model" vs "waiting for turn".

### 3. Model Resolution Failure
- **Symptom:** Default model `openscale/deepseek/deepseek-v4.1-flash` not available in opencode.
- **Root cause:** Config default doesn't match opencode's actual model registry.
- **Workaround:** Manual DB update to `apivolta/deepseek-v4.1-flash-1017`.
- **Fix needed:** Validate default model against `opencode api GET /api/model` at startup.

### 4. No "Wrap Up" Flow
- **Symptom:** User wants to signal "finish current work and commit" but no UI/button for this.
- **Needed:** A `wrapUp()` action that sends a `task.addPrompt` with wrap-up prompt + `dispatch: "continue"` (or fresh).

### 5. No Progress Feedback Between Output Events
- **Symptom:** Dashboard shows "running" spinner but no insight into agent activity between `output` events.
- **Needed:** Show last tool use, current file, context % in lane header.

---

## Dashboard Gaps

### 6. Queue View Shows Empty for Pending Tasks
- **File:** `apps/dashboard/panes/queue.js`
- **Fix:** Show pending tasks with "waiting for turn" / "waiting for model" badges.

### 7. No Queue Controls
- **Missing:** "Cancel all", "Reorder" (drag-drop using existing `priority` column), "Pause queue".

### 8. Model Selector Doesn't Validate Against opencode
- **File:** `apps/dashboard/panes/enqueue.js` + `shared/state.js`
- **Fix:** Fetch `opencode api GET /api/model` and show only available models; flag unavailable ones.

### 9. No Run Output Preview in Queue
- **Fix:** Expandable run cards showing last 10 lines of output, context %, duration.

### 10. Lane Header Model Dropdown Shows Unavailable Models
- **Fix:** Sync with opencode model list; show cooldown status per model.

---

## Architectural Improvements

### 11. Task Priority Scheduling
- **Status:** `priority` column exists in DB, `reorderTasks()` implemented, but runner ignores it.
- **Fix:** Runner's `enqueue()` should respect priority when dequeuing.

### 12. Fair Scheduling / Time-Slicing
- **Idea:** Long-running tasks should yield after N minutes so short tasks can interleave.

### 13. Better Stalled-Task Detection
- **Existing:** Stall timeout (300s), first-output timeout (120s) in runner.
- **Gap:** Dashboard doesn't surface this; no "stalled" badge in lane header.

### 14. Output Streaming in Queue View
- **Current:** Output only in lane output pane.
- **Fix:** WebSocket `output` events should also update queue run cards.

### 15. Model Cooldown UI
- **Existing:** Cooldown logic in runner/model-selector.
- **Gap:** Dashboard shows "cooling" badge but no countdown timer.

---

## Configuration & Startup

### 16. Validate Default Model at Startup
- **File:** `apps/backend/src/main.ts`
- **Action:** Call `opencode api GET /api/model`; if default model missing, log warning and pick first available.

### 17. Health/Metrics Endpoints Need Auth (Future)
- **Current:** `/health` and `/metrics` are public.
- **Future:** Add optional token auth for production.

### 18. WebSocket Heartbeat Timeout Too Aggressive
- **Current:** 60s ping, 30s interval.
- **Observation:** Dashboard disconnects during long runs if tab backgrounded.

---

## Testing & Reliability

### 19. Integration Test for Queue Fairness
- **Scenario:** Submit 1 long task + 5 short tasks; verify short tasks complete before long task monopolizes queue.

### 20. Test Model Fallback Chain
- **Scenario:** Primary model fails → cooldown → fallback model used.

### 21. Test Stalled Task Recovery
- **Scenario:** Kill opencode process mid-run → verify runner marks run failed, task retried.

### 22. Test "Wrap Up" Flow End-to-End
- **Scenario:** Click "Wrap Up" → agent finishes → commits → task marked done.

---

## Nice-to-Have

### 23. Task Templates / Prompt Presets UI
- **Current:** `PROMPT_PRESETS` exists in core, exposed via `prompt.presets` handler.
- **Gap:** No UI to select/apply presets in enqueue pane.

### 24. Run History Search/Filter
- **Current:** `event.list` with project/level filter.
- **Gap:** Search by task ID, model, date range, status.

### 25. Export Metrics to Prometheus Format
- **Current:** `/metrics` returns JSON.
- **Future:** Add `/metrics` in Prometheus text format.

### 26. Dark/Light Theme Toggle
- **Current:** Dark only (CSS variables).
- **Easy:** Add theme toggle, persist in localStorage.

### 27. Keyboard Shortcuts Help Modal
- **Current:** `?` shows hotkeys modal (exists in `state.js`).
- **Gap:** Not all shortcuts documented (e.g., `Ctrl+Enter` for queue).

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

---

## Priority Order for Next Session

1. **Fix stuck queue** — add `queued` state, process pending tasks while one runs
2. **Add "Wrap Up" button** — lane header action
3. **Validate model at startup** — warn/pick available
4. **Show queue in dashboard** — pending tasks with position
4. **Priority scheduling** — use `priority` column in runner
5. **Model selector from opencode API** — remove unavailable models