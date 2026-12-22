# TODO2.md — factory2 UI/UX Refactor

**Status:** complete — implemented 2026-12-21 (all P0–P5 items)
**Supersedes:** `TODO.ui.md` (removed)
**Reconciles:** the stale “UI reorganization” section in `TODO1.md`
**Scope:** `factory2/apps/dashboard/**` plus the docs/screenshots that describe it. No backend schema or RPC contract changes.
**Baseline:** `factory2/README.md`, `AGENTS.md`, existing dashboard code, and `factory2/screenshots/` as visual input.
**Verification:** `npx tsc --noEmit` clean; `npx vitest run` 65/65 pass; headless Chromium smoke flows and screenshots checked with zero console errors.

## Outcome

Make the normal workflow obvious and low-friction:

1. Register a repository.
2. Open its lane.
3. Pick a plan or preset and queue a plan/prompt.
4. Watch live output.
5. Continue, retry, wrap up, reorder, pause, inspect history, or switch models.

While doing this, keep every existing capability, remove layout bugs, and leave the UI easy to extend with new panes/views.

## Working principles

- **Fix first, refactor together:** repair correctness bugs (modals, task order, model state, focus loss) as part of the layout work rather than polishing broken structure.
- **Reuse before writing:** keep the existing pane modules and helpers (`h`, `icon`, `statusBadge`, `dispatchOptions`, `modelSummary`, `taskLabel`, `downloadBlob`, etc.) and give them one consistent contract.
- **Progressive disclosure:** primary task controls stay visible; rare controls (API model fetch, destructive lane removal, plan editing) move behind tabs/detail sections.
- **Preserve capability:** all current RPC actions, keyboard shortcuts, plan/prompt flows, queue controls, model controls, theme, events, runs, plan editing, and screenshots remain reachable.
- **One source of truth:** one shell, one lane controller, one tab registry, one set of status/queue/model helpers. No duplicate sidebar, duplicate stats, or parallel render paths.
- **No brittle tests:** existing API tests stay green; do not introduce DOM-coupled or snapshot tests that block UI changes. Use targeted state/helper tests where they add value and ad-hoc headless verification for flows.

## P0 — Foundation: shell, state, overlays, focus

Do this first; later work builds directly on it.

- [x] **0.1 Persistent app shell:** create one `.app` shell with sidebar, main region, and overlay root. Reuse it across renders; replace only view content. Preserve focus for `input`/`textarea`/`select` (tag + aria-label/placeholder descriptor) across snapshot-driven renders. Remove the stale `sidebar pane` and keep `sidebarOpen` in state + localStorage.
- [x] **0.2 Overlay/modal fix:** make `modal()` own exactly one overlay. Fix `createAddLaneModal`, `createHotkeysModal`, and `createCommandPalette` (they currently pass another `modalOverlay()` into `modal()`), which intercepts pointer events and closes the dialog. Add-lane must submit via click and Enter, auto-focus the path field, and return focus on close.
- [x] **0.3 Lane controller + pane contract:** replace `laneDock`/GoldenLayout plumbing with one lane controller. Define a small pane contract:
  - `{ el, update(projectId, data), focus?(), render?(), tick?(), onOutput?(runId), onContext?(runId), setContext?(tokens, window, source) }`
  - Lane state: `{ projectId, tab, panes, setTab }`
  - Keep pane updates independent of whether the tab is attached. Pane elements are created once per lane view, not recreated by every snapshot.
- [x] **0.4 State cleanup:** add `laneTab` (persisted), `sidebarOpen` (persisted), `draft.apiProvider` (default `''` instead of `undefined`), selected-task state (`viewTaskId`), selected plan state, and focus-safe modal state. Keep existing localStorage keys where already used (`factory2.theme`, `factory2.fontSize`).
- [x] **0.5 Timer/lifecycle refresh:** ensure the 1-second `tick()` updates cooldown countdowns, elapsed timers, stall badge, output timeout, status line, and live indicator—not just the event lists.
- [x] **0.6 Shared view helpers:** centralize sidebar/status/tab/row helpers so views do not duplicate DOM construction. Keep pure helpers testable and side-effect free.
- [x] **0.7 Remove GoldenLayout from the lane path:** the dock’s default config currently renders `lane-header` as a narrow column and stacks every pane in a narrow middle column. Migrate the lane to the fixed layout below, then remove the GoldenLayout import, vendor CSS/JS references, `vendor` build script, and `golden-layout` dependency if unused. Update `package.json`/lockfile only if the dependency is actually removed.

## P1 — Core lane view

- [x] **1.1 Lane layout:** full-width lane header above a responsive two-column body:
  - primary output panel (left, dominant)
  - right tabbed panel: **Add task**, **Tasks**, **Plan**, **Settings**, **Log**
  - stack on narrow screens; keep output usable without horizontal scrolling
- [x] **1.2 Lane header:** back link to Overview, name, status badge, branch, session, model selector + live model hint, counts (queued/done/failed/stopped), live context %, last tool, current file, stalled badge. Remove duplicate Wrap Up/Continue/Retry actions if the output action bar already exposes them.
- [x] **1.3 Tabs:** readable labels with icons/counts; `role="tablist"`/`tab`/`tabpanel`; keyboard-friendly; active tab persisted in `laneTab`. Call `pane.update()` on tab switch so newly attached panes have current data.
- [x] **1.4 Output pane:** rework the crowded header into rows:
  - row 1: status line + live indicator + selected-task chip
  - row 2: model/session badges, context meter (with fallback-source handling), timeout countdown, sparkline
  - row 3: output filter, expand-all, font-size, copy, copy run ID, download
  - sticky action bar: Stop, Continue, Retry, Wrap-up (with key hints)
  - fix timeout warning precedence (danger `60s` before warn `300s`), refresh every tick, improve empty states with a direct Add-task action.
- [x] **1.5 Task selection drives output:** clicking a task sets `viewTaskId`; `displayedRun(projectId)` chooses that task’s running run, else its latest run, else the lane’s running run, else the latest lane run. Show a “Viewing task … · View latest” banner/reset control. Clear the selection on lane change when appropriate.
- [x] **1.6 Tasks tab:** render all states in one clear list:
  - running
  - queued in true execution order (`#1` first, priority ascending)
  - recent history: done, failed, stopped (newest first)
  - per task: kind/label, status, run count, queue position, dispatch selector, stop/retry/remove actions, error + next-action hint, expandable run preview.
  - fix drag-reorder so DOM order equals submitted priority order (remove the current reverse compensation).
  - keep Pause/Resume and Stop all; show paused state clearly.
- [x] **1.7 Empty states:** no lanes, no runs, no output yet, no tasks, no matching events, no models, all models cooling.

## P2 — Add task, settings, plan, log

- [x] **2.1 Add task tab:** session dispatch selector with clear labels; do **not** silently reset user dispatch to `continue` during `update()`.
- [x] **2.2 Plan selection:** replace the duplicate dropdown + input ambiguity with TODO plan chips + custom path input. Chips come from `project.info.todoFiles`; active chip tracks `state.draft.planPath`; keep preset placeholders (`{{plan}}`) working. Focus the plan field on `A`.
- [x] **2.3 Presets/prompt:** keep preset dropdown and prompt textarea; place submit buttons in a clear action row; add queued feedback (toast or inline notice); keep `Ctrl+Enter` submission.
- [x] **2.4 Continue/Wrap Up semantics:** keep existing plan-loop behavior; Continue/Wrap-up use `dispatch: 'continue'` and the existing `task.addPrompt` payload. Resolve plan via draft plan → last plan task → first TODO file; give a clear error when none exists.
- [x] **2.5 Settings tab:** model preference + hint, clear session, limits summary, and a guarded “Remove lane” action (`project.remove` → navigate to Overview). Keep confirmation for destructive actions.
- [x] **2.6 Plan tab (repurpose existing `plan.js`):** expose plan file picker, reload, editable content, save (`project.readFile`/`writeFile`), status/error. Remove its dependency on `laneDock`.
- [x] **2.7 Log tab:** lane-scoped events with text/level filter, clear, export JSON; own list element instead of global `getElementById`. Keep event rows compact and color-coded.

## P3 — Supporting views and models

- [x] **3.1 Models page:** align markup and CSS (`.model-list`, `.model-row`, `.model-main`, `.model-rank`, `.model-actions`) so rows keep card/grid styling. Show rank, enabled toggle, availability (`ready`/`cooling`/`disabled`), `next` badge, cooldown countdown, `Retry now`, reorder ↑/↓, and Remove. Keep Add + Fetch from opencode API; put the API helper behind `<details>` if it reduces noise.
- [x] **3.2 Model correctness:** make `queueSummary()` and model hints compare `cooldown_until` with `Date.now()`; expired cooldowns must count as ready. Fill missing draft values (`apiProvider`) with `''`. Avoid `undefined` rendering.
- [x] **3.3 Overview:** add an Add-lane CTA in the header and empty state; keep system status strip, lane cards, counts, model summary, and session. Make lane cards clearly clickable and improve metadata hierarchy.
- [x] **3.4 Runs:** keep search + status/model/date filters; add lane links; polish empty states; keep capped-run note.
- [x] **3.5 Activity:** keep project/level filters and add text search; populate immediately on navigation and update on new events (no 1s blank delay). Consider a shared event-list renderer with the lane Log tab.

## P4 — Interaction, accessibility, visual polish

- [x] **4.1 Keyboard and command palette:** retain `Esc`, `C`, `R`, `W`, `A`, `T`, `S`, `L`, `M`, `B`, `N`, `?`, `Ctrl/Cmd+Enter`, `Ctrl/Cmd+K`. Update the `?` modal and command palette to match the final layout; add Plan-tab focus shortcut if useful (`P`). Ensure Escape closes modal before stopping a run, and typing in forms never triggers shortcuts.
- [x] **4.2 Accessibility:** `aria-current`, `role=tab*`, `aria-selected`, `aria-label` on icon buttons, visible focus rings, `aria-live` for status/toasts, and status color + text/icon (never color alone).
- [x] **4.3 Visual system:** clean `style.css`; remove duplicate dead rules from old dashboards; keep CSS variables/tokens for dark and light themes; tighten typography, spacing, borders, and status tones. Use a compact, calm log style for output.
- [x] **4.4 Responsive:** sidebar drawer/collapse on narrow screens; stack output and right tabs; allow output actions/toolbar to wrap cleanly; verify mobile overview/models/lane.
- [x] **4.5 Motion/focus polish:** retain reduced-motion support; avoid layout jank on live output; preserve scroll lock and selected/expanded output state.

## P5 — Documentation, screenshots, verification

- [x] **5.1 Documentation:** update `factory2/README.md` UI/layout/architecture sections (remove GoldenLayout claims if removed; document tabs, shortcuts, models, plan tab, no backend changes). Correct `TODO1.md`’s stale UI-reorganization and focus/app-shell claims; mark `TODO2.md` completion there.
- [x] **5.2 Screenshots:** refresh `factory2/screenshots/*.png` for the current fake-opencode setup: overview-empty, overview, models, lane empty/add, lane running, lane done, lane tasks/queue, lane failed, lane plan/settings/log, activity, mobile overview/models/lane. Update README screenshot table.
- [x] **5.3 Verification:** run `npx tsc --noEmit` and `npx vitest run` (65/65 baseline). Use an ad-hoc headless browser smoke pass for key UI flows: add lane, queue prompt/plan, stream output, stop, retry, reorder, pause/resume, select task, model add/reorder/disable/cooldown, theme toggle, shortcuts, modals. Do not add brittle DOM tests to the main suite; add pure unit coverage only for new helper logic if valuable.
- [x] **5.4 Cleanup:** delete unused pane/module code (`panes/sidebar.js` is obsolete; keep or repurpose `plan.js`), remove dead CSS/imports/helpers, and ensure no console errors in the browser.

## Files expected to change

- `apps/dashboard/app.js`
- `apps/dashboard/index.html`
- `apps/dashboard/style.css`
- `apps/dashboard/shared/state.js`
- `apps/dashboard/panes/{output,enqueue,queue,plan,events,advanced,lane-header}.js`
- delete/replace `apps/dashboard/panes/sidebar.js`
- `README.md`, `TODO1.md`, `screenshots/*`
- `package.json` / `package-lock.json` only if GoldenLayout is removed

## Definition of done

- No modal-overlay click interception; Add lane and command palette are fully usable by pointer and keyboard.
- Lane view is a clean header + output + right tabbed panel; no stacked/mis-sized dock panes; tabs have user-facing labels.
- All task states are visible; queue order is `#1` first; reorder, pause/resume, stop, retry, and remove work; selecting a task shows its run.
- Output header is scannable; live status/timeout update every second; empty states guide next action.
- Models page rows are styled and show `next`/`running`/cooling state correctly; provider input never shows `undefined`.
- Non-lane inputs keep focus across snapshot updates; keyboard shortcuts and command palette match docs.
- Theme, responsive mobile layout, plan editor, activity, runs, and event export all remain functional.
- `npx tsc --noEmit` passes; `npx vitest run` stays green (65/65 baseline unless deliberately extended); README/screenshots match the shipped UI.

## Completion notes (2026-12-21)

- **Implemented modules:** `apps/dashboard/shared/state.js` (state, RPC, views, modals, event renderer), `shared/lane.js` (lane controller + tab registry + header), `shared/helpers.js` (pure queue/plan/context/filter helpers), `shared/dom.js` (DOM + focus helpers), and `panes/{output,enqueue,queue,plan,advanced,events}.js`.
- **Removed:** GoldenLayout import/vendor assets, `golden-layout` dependency/lockfile entry, `vendor` script (and root `factory:vendor`), `panes/sidebar.js`, `panes/lane-header.js`, and dead dock CSS.
- **Behavior notes:** Add task uses TODO plan chips + custom path input; Continue/Wrap-up always use `dispatch: "continue"`; entering an expired cooldown counts as `ready` using `Date.now()`; Plan tab autoloads the first selected TODO file but never overwrites unsaved edits without Reload; sidebar defaults closed on narrow screens and persists `factory2.sidebarOpen`; active lane tab persists `factory2.laneTab`; `P` opens Plan and focuses the editor.
- **Screenshots:** refreshed partition: `overview-empty`, `overview`, `models`, `lane-empty`, `lane-running`, `lane-queue`, `lane-done`, `lane-failed`, `lane-plan`, `lane-settings`, `lane-log`, `activity`, `mobile-overview`, `mobile-models`, `mobile-lane`; obsolete old UI captures removed and README table updated.
- **Remaining work:** none planned for TODO2. Backend schema/RPC stayed unchanged.

## Follow-up (2026-12-21, post-completion): model cleanup + Add task modal

- [x] **F1 Live DB cleanup:** removed all 612 accidentally bulk-added models (kilo/openrouter/nvidia/opencode fetches) from `data/factory2.db`; backup kept at `/tmp/opencode/factory2.db.bak-models-612`. Queue reseeds the env default on next start.
- [x] **F2 Clear all models:** new `model.clearAll` RPC + store helper, header button with count confirmation; clears lane preferences, returns `{ count }`.
- [x] **F3 Fetch preview (root-cause fix):** `model.fetch` no longer auto-adds everything a provider returns. The UI previews fetched ids with filter + checkboxes (default none selected, already-queued disabled) and adds only the selection via new `model.addMany` (deduped, ≤1000).
- [x] **F4 Long-queue guard:** Models page filters by text and caps rendering at 100 rows (`Show all` to expand); only visible rows are built.
- [x] **F5 Add task modal:** removed the Add task tab; header `➕ Add task (A)` button (and empty-state/`A` shortcuts) opens a focus-trapped modal over the output. Queueing closes it back to live output; `Esc`/backdrop/X dismisses without queueing; focus returns to the opener.
- [x] **F6 Plan-loop visibility:** Tasks rows now show plan path + `iteration N`, making multi-session plan continuations auditable in the UI.
- [x] **F7 Multi-session verification:** headless run of the fake plan loop (`loop-progress`, 50% → continuation at 100%) completed as 2 done tasks in one lane session (`ses_new_1`); existing integration tests cover same-session and fresh (`>30%` context) continuations. Caveat: a run that reports no progress and whose plan file derives none still ends the loop after one iteration (`plan.progressMissing`, assumed complete) — the plan prompt asks for the `Plan progress: N%` line, and checkbox plans derive progress from the file.
- [x] **F8 Tests/docs/screenshots:** store unit tests for `addModels`/`clearAllModels` (suite now 67/67, `tsc` clean); README/API updated (additive RPCs only — no schema changes); screenshots refreshed.

## Follow-up 2 (2026-12-21): streamlining pass

- [x] **F9 Command palette lanes:** `Ctrl/Cmd+K` now lists `Open lane: <name>` for every project (capped render at 40), so jumping lanes needs no sidebar hunt.
- [x] **F10 Output Follow toggle:** explicit Following/Paused auto-scroll button in the output toolbar (scrolling up pauses follow; resuming scrolls to bottom). State already existed (`scrollLock`) but had no control.
- [x] **F11 Plan-tab Queue plan:** Plan tab can queue the selected (saved) plan file directly with the Add-task dispatch, then switches to Tasks. Unsaved edits block with a clear status — the runner reads disk.
- [x] **F12 Runs → task jump:** run rows link the task ID into the lane with that task selected (`viewTaskId`), so its run shows in the output pane.
- [x] **F13 Overview pills are links:** Running → Activity, Failed → Runs pre-filtered to failed (Models already linked).
- [x] **F14 Dispatch clarity:** task dispatch selectors are disabled while running/done (dispatch is already consumed) with an explanatory title.
- [x] **F15 Activity Export:** filtered events export as JSON, matching the lane Log tab.
- [x] **F16 Sidebar lane filter:** appears only with >6 lanes, filtering the nav list in place.
- [x] **F17 Remove "Lanes" branding:** sidebar brand block deleted; only a compact collapse control remains (`B` shortcut and mobile menu unchanged). Lane count still shows on Overview.

## Follow-up 3 (2026-12-21): one canonical composer

- [x] **F18 Unified Queue:** removed the Queue plan / Queue prompt dichotomy. The Add task modal is now the single composer: TODO chips and presets both load editable text into one textarea; a Linked plan field (auto-set by chips and plan presets, cleared by free-form presets) carries the plan-loop association; ONE **Queue task** button submits `task.addPrompt` (edited text + optional planPath + dispatch). Opening the modal focuses the prompt. Backend `task.add` (kind=plan) remains for API/tests.
- [x] **F19 Plan tab de-duplicated:** replaced its Queue plan button with **Open in Add task**, which loads the selected file into the composer (linked). All queueing flows through F18; editing stays in the Plan tab.
- [x] **F20 Settings de-duplicated:** removed the second model-preference selector from Settings (the lane-header selector is canonical for mid-run switching); Settings now shows a read-only preference summary + hint.
- [x] **F21 Canonical-path audit:** critical path is register → open lane → compose (one text) → Queue → watch/intervene. Everything else sits off-path: Plan editing and Settings/Log are tabs, model fetch behind `<details>`, lane removal in a danger zone, shortcuts in `?`/palette. No other dual-submit or duplicate-control pairs found (output Continue/Retry/Wrap-up are run interventions, not composers).
- [x] **F22 Docs/tests/screenshots:** README composer/plan/settings sections updated; headless verification of chip-load → edit → queue (linked plan), preset unlinking, free-form queue, empty-text guard, and Plan-tab open-in-composer.

## Follow-up 4 (2026-12-21): output readability/performance/space

- [x] **F23 Compact log rendering:** entries are now borderless lines (gutter marker/dot only; selection = tint + accent bar) instead of per-entry cards. Tool/thinking rows are single-line inline (summary truncates with full text in `title`, expand button at right, expanded body full-width below).
- [x] **F24 Collapsible thinking:** thinking blocks default collapsed to a one-line preview (`▶` expands, full text in `title`); Expand-all now covers tools + thinking.
- [x] **F25 Space savings:** badge/meter row and filter/action row merged into one toolbar row; context meter and sparkline hide entirely until they have data (no placeholder boxes); meter track narrowed; tighter entry padding/gaps; text line-height raised for readability.
- [x] **F26 Streaming performance:** live output renders are throttled to 200ms (trailing edge) instead of every animation frame — full re-parse + DOM rebuild at 60fps was the jank source. Snapshot updates still render immediately, so run completion is never delayed. Visible entry DOM capped at the newest 250 (was 500).
- [x] **F27 Click-to-inspect stability:** clicking an older entry now pauses Follow instead of snapping back to the tail on re-render.

## Follow-up 5 (2026-12-22): organ TODO2 iteration-8 failure diagnosis + fix

**What happened (organ lane, plan loop iterations 1–8):** iterations 1–7 ran in one session (`ses_d642…`, progress 30→65%). Iteration 6 first hit a stall timeout (no output 300s mid-step); manual retry succeeded. Iteration 7 finished at 311k context tokens (31.1% of the 1M window > 30% threshold), so iteration 8 correctly switched to `fresh` with the full source prompt. ~7 minutes in, the sole queued model (NVIDIA nemotron-3-ultra) returned `Function '<uuid>': Not found for account '<id>'` and exited non-zero. With a one-model queue there was no fallback model, the task failed terminally, and the loop stranded at 65%.

**Factory defects found and fixed:**
- [x] **F23 Transient provider auto-retry:** `isTransientProviderError` + bounded policy (≤2 auto-retries) in `models.ts`; runner requeues the same task/dispatch on transient provider failures (rate limit, 5xx, registry misses), clears the attempted models' cooldowns so the retry doesn't wait it out, and tags `run.failed` with `providerAutoRetry`. Auth/model-not-found/coding errors are excluded.
- [x] **F24 Session adoption gate:** project `session_id` is now adopted only from successful runs. The failed fresh attempt had overwritten the lane session with its partial new session (`ses_d63a…`); live DB reverted to the last good session with a `project.sessionRestored` audit event.
- [x] **F25 Regression coverage:** unit tests for the classifier/policy; integration tests with a fake transient provider (auto-retry succeeds on 2nd run; exhausted retries keep the prior session). Suite 72/72.
