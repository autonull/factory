<!-- factory:schema: 2 -->
<!-- factory:progress: 100% -->

# Factory2 — Continuation Plan (core usability first)

**Base:** commit `dac5cf8` — `factory2` green (19/19 integration tests, typecheck clean).
**Audience:** fresh OpenCode session in `/home/me/bizagent`.
**Goal:** make the one core job of factory2 — *queue a plan/prompt, run `opencode run`, stream output, repeat until done* — reliable and usable, then land the optional extras.

**Status (2026-12-19):** W0–W7 and B1–B12 are complete. `factory2` typecheck is clean; `npx vitest run` is **45/45** (29 integration + 16 unit); root `node bin/verify.js` is 0 errors, 6 orphan warnings. Remaining work is optional only (B5 deferred, WS `output` coalescing skipped). W6–W7 close two core-loop defects found after B12: a retry requested while a stopped run unwinds was dropped, and split stdout chunks were parsed as complete lines. B6–B11 shipped live output + layout persistence, hotkey modal cleanup, run robustness (debounced transcript flush, terminal lines, single-instance lock, dispatch audit), UI quick wins (dispatch labels, empty states, copy/download, disconnect banner), queue position/elapsed, and one-shot plan timeout recovery. B12 adds stopping a held pending task (no run row) with retry and an in-flight enqueue guard. W3 landed before W2 because W2.2 depends on `readHead` from W3.1. `TODO.factory.md` v1 spec moved to `factory-archive/TODO.factory.v1.md`. Stale project session `ses_d7940b947ffeA8jo2oN7QJKPoq` cleared locally (its OpenCode record remains); runs emit `[run.started]` and `[step] started` immediately so long-starting OpenCode sessions are visible.

---

## 1. Where things stand

Already done — **do not redo**:

- `7ecf836` Deleted `factory/` v1 (195 files), archived 55 useful modules in `factory-archive/` (read its `README.md`, including the **Adoption Attempt Log**).
- `7ecf836` Root `package.json` scripts point at `factory2`.
- `081657d` Fake OpenCode answers `opencode api GET /api/model?...`; the probe never enters `FAKE_LOG`.
- `6dfac3f` Bulk port reverted; base stays green.
- `dac5cf8` This plan added.

`factory2` today: `packages/core/src/` (store 383, runner 614, adapter 243, plan 39, git 49, models 34, presets 108, config 70, events 25), `apps/backend/src/` (handlers 193, main 96, runner 17, db 24, config 5), `apps/dashboard/app.js` 1907, `tests/factory.test.ts` 19 stateful tests (~5.7k lines total).

### Baseline check (run first; must stay true after every package)

```bash
cd /home/me/bizagent/factory2
npm run typecheck          # clean
npx vitest run              # 45/45 (29 integration + 16 unit), ~22 s
cd /home/me/bizagent && node bin/verify.js   # 0 errors, 6 orphan warnings
```

---

## 2. Why this order — defects found in the core job

These are concrete, user-visible gaps in the core loop. They outrank every optional port.

| # | Defect | Where | Effect on core usability |
|---|--------|-------|--------------------------|
| D1 | Exceptions before/at run setup are uncaught: `queue.add(() => runTask(task))` has no catch; PQueue emits `'error'` (no listener) and the `.add()` promise is unobserved | `runner.ts:481-483`, `runner.ts:243-246` | One bad task (e.g. its project was removed while queued) crashes the whole server — every lane stops |
| D2 | `project.remove` deletes rows without stopping the active run | `handlers.ts:102-108`, cascade FKs `store.ts:31,43` | The `opencode` child keeps working in the repo after the lane is gone; rows vanish underneath it |
| D3 | Plan loop only continues when the agent writes `Plan progress: N%` or the file has a `factory:progress:` marker | `maybeContinue`, `runner.ts:429-439` | If the agent forgets the line, a half-done plan stops with `plan.progressMissing`; the autonomy promise fails |
| D4 | Stored output keeps only the **tail** (`slice(-maxOutput)`); plan reads are unbounded | `runner.ts:237-240`, `plan.ts:31` | Long runs lose their beginning (hard to see what happened / early errors); huge agent files can OOM |
| D5 | `healOnStartup` kills recorded pids/groups without checking they are still the agent | `runner.ts:485-493` | On restart after pid reuse, an unrelated process group can be killed |
| D6 | Failed context-window probe repeats on every run (15 s × 2 attempts + 500 ms) and is re-probed per model | `runner.ts:60-70`, `models.ts:16-32` | Up to ~30 s delay after each run on OpenCode builds without `api`; the default 1 M window makes `fresh` threshold rarely fire |
| D7 | Context-overflow failure on a `continue` session is just a failure; no fresh retry | `runner.ts:319-325, 348-375` | Long sessions hit the context ceiling, fail, and wait for the operator |

Consolidating: **D1+D2** = run lifecycle safety; **D3** = plan loop progress; **D4** = output/read bounds; **D5** = recovery safety; **D6+D7** = context handling.

---

## 3. Guardrails

- After every package: `npm run typecheck` clean, `npx vitest run` **45/45** (29 integration + 16 unit), plus that package's new tests. (Historical acceptance lines below say 19/19; that was the suite size when written.)
- One logical change per commit (`factory2: W<n> — <scope>`).
- Prompt tasks: the last arg to `opencode run` must be **exactly** `task.prompt`; continuation prompt must stay **exactly** `continue` (tests filter/assert these).
- Keep `plan.progressMissing` when there is no report, marker, or checkbox data (test `event.list records...` requires it).
- Keep `getPromptForTask` output shape unless a change preserves the two rules above.
- Keep `opencode api GET /api/model` out of `FAKE_LOG`; update its handler in **all three** fake copies (`tests/factory.test.ts` `FAKE`, `test-manual.mjs`, `lab/fake-opencode.mjs`).
- Add no DB columns/config/tables unless tests or dashboard read them; use additive event payload fields.
- Do not add UI churn (UI audit already landed in `4e441f4`).

---

## 4. Packages (W0–W7 complete; execution order)

### W0 — Baseline + targeted test runs (enabler, ~15 min)

- [x] **W0.1** Move `project.add` from the first test into `beforeAll` (after `connect()`), assign `projectId` there. Verify single-test runs work:
  `npx vitest run tests/factory.test.ts -t "holds the queue"` (currently fails `project not found`).
- [x] **W0.2** Add scripts to `factory2/package.json`: `test:unit` (`vitest run tests/unit.test.ts`), `test:integration` (`vitest run tests/factory.test.ts`); mirror as `factory:test:unit` / `factory:test:integration` in root `package.json`.
- [x] **W0.3** Regression assertion in `tests/factory.test.ts`: every `argsLog(logFile)` line starts with `run` (none is `api`).
- Add tests **inside each package below** (in `tests/unit.test.ts`) rather than a big upfront unit suite.

**Acceptance:** single `-t` test passes; 19/19; `argsLog` assertion holds.

---

### W1 — Run/queue lifecycle safety (D1 + D2) — **highest priority**

- [x] **W1.1 Crash-proof queue:**
  - Wrap the whole `runTask` body (including `waitForModel`, run insert, `getPromptForTask`) in a try/catch: on error, log it and (if rows still exist) mark the run/task failed with the message + `ended_at`, emit `snapshot`; never throw out of `runTask`.
  - In `enqueue`, `queue.add(() => runTask(task).catch(...))` and add a `queue.on('error', ...)` listener so PQueue never throws an unhandled `'error'` event.
  - Leave `finally` resetting `runningChild / runningTaskId / runningRunId / stoppingRunId` and `outputs`.
- [x] **W1.2 Remove project stops its run first:**
  - Expose `stopActiveForProject(projectId)` from the runner (matches the active run's project, sends SIGTERM, awaits the child promise with the adapter's 2 s force-kill, returns boolean).
  - In `handlers.ts` `project.remove`, `await stopActiveForProject(project.id)` before deleting.
- [x] **W1.3 Integration tests** (in `tests/factory.test.ts`):
  1. Start `TODO-sleep.md`; wait `running` + pid; queue `TODO.md`; `project.remove`; wait pid dead (≤ 5 s); assert `snapshot.get` answers, `projects` empty.
  2. After the above (or fresh project), add project + `TODO.md` → `done` — server still works and the orphaned queued task did not crash it.

**Acceptance:** both tests pass; `TODO-sleep` stop test still passes; 19/19.

---

### W2 — Plan loop progress from checkboxes (D3)

- [x] **W2.1** Port pure parsing from `factory-archive/workitems/parse.ts` into `packages/core/src/plan.ts`:
  `contentLines` (skip fenced blocks + blockquotes), `parseWorkItems` (`- [ ]`/`- [x]`, `#` sections), `parsePlanSignals`, `progressMarkerOf` / `feedbackMarkerOf` / `isPlanSignalLine` (accept `<!-- factory:progress: 42% -->` and bare; clamp; last wins), `deriveWork` + `WorkItem`/`WorkDerivation`, `COMPLETE_MARKER`, `SCHEMA_VERSION_MARKER`.
- [x] **W2.2** Use a bounded read for the plan file (`readHead(path, 100_000)` from W3.1) in `deriveWork`/`fileProgress`.
- [x] **W2.3** `maybeContinue`: `progress = reportedProgress(output) ?? fileProgress(repoPath, planPath) ?? derivedPercent`. Derived percent is used only when the file has work items (`total > 0`) or a completion marker; all-checked = 100, no items = `undefined` (keeps `plan.progressMissing`).
- [x] **W2.4** Additive payloads: `plan.progressMissing` adds `checked`, `total`, `nextItem` (when known); `run.done`/`plan.complete` add `planProgress` percent when readable.
- [x] **W2.5 Tests:** unit — sections, fences/quotes ignored, last marker wins, clamp, completion cases (marker, 100%, all checked, no items → undefined); integration — repo plan file `TODO-done.md` with all boxes checked + default fake output (no progress line) → expect `plan.complete` event (no continuation).

**Acceptance:** 19/19; `TODO-done.md` logs `plan.complete`; `plan.progressMissing` still logged for TODO.md/TODO2.md (no boxes).

---

### W3 — Output bounds keep head + tail (D4)

- [x] **W3.1** Add UTF-8-safe `headBytes`, `tailBytes`, plus `readHead(path, maxBytes)` (bounded file read) in a small `packages/core/src/bytes.ts`; unit tests (multi-byte code points at the cut).
- [x] **W3.2** `capOutput(text, max, marker = '\n[output truncated]\n')`: head + marker + tail. Use it in `appendOutput` (`runner.ts:237-240`) and when writing `runs.output` at run end.
  - Keep the live WS `output` events unchanged; `run.get` still returns the capped text.
- [x] **W3.3** Unit tests for `capOutput` (short text untouched; long keeps head + tail; boundaries).

**Acceptance:** 19/19; `run.get` still contains the fake output markers (`hello world`, `sleeping`, `still here`, `continued`).

---

### W4 — Safe recovery on restart (D5)

- [x] **W4.1** Add `pidAlive`, `processGroupAlive`, `procCmdline`, `processLooksLikeAgent(pid, markers)` (Linux `/proc`, guarded; best-effort elsewhere) in `packages/core/src/process.ts` (or `recovery.ts`).
- [x] **W4.2** `healOnStartup`: kill only when the recorded pid/group's command line matches `basename(config.opencodeBin)` (or contains `opencode`). Otherwise leave it alone, still mark the run failed (`interrupted by restart`), and emit `run.recoverySkipped` (level warn). Escalate SIGTERM → bounded wait → SIGKILL as in the archive.
- [x] **W4.3** Unit tests (skip if `/proc` missing): spawn a dummy non-agent child (its cmdline has no `opencode`) → not killed, returns not-agent; a dummy whose argv carries `opencode` in its cmdline → matched and killed.

**Acceptance:** 19/19; startup on a fresh DB unchanged; no kills without a matching cmdline.

---

### W5 — Context handling (D6 + D7)

- [x] **W5.1 Negative cache:** `contextWindowFor` caches a failed lookup (`contextWindows.has(model)` → return cached ?? fallback) so the probe runs at most once per model per process. (Still log the fallback warning once.)
- [x] **W5.2 Overflow classification + one fresh retry:**
  - Add `isContextOverflowError(message)` and `classifyError(message)` (`auth | rate_limit | model_unavailable | network | provider_outage | coding`) to `models.ts` (port `factory-archive/models/classify.ts`); unit tests (overflow patterns match; `simulated failure`, `primary model unavailable`, `execution failed` do not).
  - In the failure path: if not stopped and `isContextOverflowError(error)` and `task.dispatch !== 'fresh'`, leave the failed run, set the task back to `pending` with `dispatch = 'fresh'`, clear `error`, and enqueue it after `continueGapMs`. (One retry: the next attempt is `fresh`, so the same guard cannot trigger twice.)
  - Fake: when the prompt contains `contextoverflow` and args include `-s`, print a context-overflow error and exit 1; without `-s`, succeed. Add to all three fake copies.
- [x] **W5.3 Integration test:** seed `project.session_id` with a prompt task (e.g. `TODO.md` plan task or a plain prompt); then add prompt `contextoverflow retry` (dispatch continue) → first run fails with overflow (`-s`), factory retries fresh (no `-s`) → task `done`; assert 2 runs (failed, done) and the last args have no `-s` and include the prompt text unchanged.

**Acceptance:** 19/19; test passes; generic failures never trigger the retry.

---

### W6 — A retry requested while a stopped run unwinds is not lost

**Defect:** `enqueue` silently drops a request while `activeTaskIds` holds the task. `task.stop` marks the run/task `stopped` and returns before the child promise settles (SIGTERM is ignored by some agents, so ~2 s of force-kill grace remain). `task.retry` in that window sets the row `pending`, its enqueue is dropped, and no queue entry remains: the task sits `pending` until restart or an unrelated enqueue.

**Repro:** prompt `holdthen` on a fresh project → first run holds (no `-s`) → `task.stop` → `task.retry` immediately → the retried task never starts.

- [x] **W6.1 Deferred enqueue:** keep `pendingEnqueues` keyed by task id; when `runTask` settles, delete the active id, re-read `tasks JOIN projects`, and enqueue that row again. Clear the map on shutdown and skip the flush while shutting down.
- [x] **W6.2 Fake + integration test:** `holdthen` holds without `-s` and finishes with `-s` (added to all three fake copies); test waits for the first `holding` output, stops, retries before the run unwinds, and expects 2 runs (stopped, done).

**Acceptance:** 42/42; retried task reaches `done`; no duplicate run.

---

### W7 — Stream framing survives chunk and code-point boundaries

**Defect:** the adapter's stdout `data` handler treated every chunk as whole newline-delimited lines and decoded UTF-8 per chunk. A JSON event split across writes is emitted as raw garbage; its text, session id, context tokens, and error are lost. A split multi-byte character becomes U+FFFD.

**Repro:** fake `splitline` mode writes one event per line in two writes 40 ms apart, splitting inside `✓`. Before the fix the output contains `{"type":"step_start"…` raw and `run.session_id` is null.

- [x] **W7.1 `createLineSplitter`:** exported from `adapter.ts`; `StringDecoder` + newline buffer; `end()` flushes a final line without a newline; blank lines skipped.
- [x] **W7.2 Adapter wiring:** stdout through the splitter (flush on `end`), stderr through a `StringDecoder` so stderr text is not split mid-code-point.
- [x] **W7.3 Fake + tests:** `splitline` mode in all three fakes; unit tests for the splitter (chunk + code-point boundary, final line without newline); integration `keeps text and session id when a line spans chunks`.

**Acceptance:** 45/45; `run.get` output contains the full text, no raw `{"type"` fragment, and `session_id = ses_split`.

---

## 5. Backlog — optional improvements (after W0–W7)

Ordered by value; each one commit, keep green.

- [x] **B1 Git context helpers** (`factory-archive/git/ops.ts`): `headSha`, `recentLog`, `logSinceSha`, `statusPorcelain`, `changedFiles`, `isRepoRoot`; add `dirty` + `head` to `project.info`; unit tests on a temp repo. (Not needed by the core loop; opencode owns git.)
- [x] **B2 Light startup preflight** (`factory-archive/system/preflight.ts` subset): git, opencode, disk, enabled models → emit `system.preflight` (warn on failure), never pause the queue; integration test.
- [x] **B3 Docs & dead code:** fix stale `factory/` reference in `factory2/README.md`; add architecture map + command list; mark/move the v1 spec `TODO.factory.md`; audit unused `packages/core/src/index.ts` barrel + stale `dist` fields in `packages/core/package.json`; final verification.
- [x] **B4 UX extras:** dashboard display of `planProgress` / next item (from W2 payloads); coalesce WS `output` pushes (~150 ms) only if the UI lags; optional `task.stop` for a held pending task. (Shipped dashboard plan context on overview cards and lane header; fixed `app.js` syntax errors and lane-view layout regressions — full-width `main.lane-host` wrapper, GoldenLayout sidebar `content` entry, and layout storage key bump to `factory2.layouts.v2`; coalescing skipped — no observed UI lag; pending `task.stop` still optional.)
- [x] **B5 Longer-term (only if needed):** prompt templates/delta (must keep prompt task and `continue` invariants); context/session gauge; heavier preflight/recovery/retention from the archive. **(Deferred: core loop is complete; the existing context meter covers the current gauge need.)**
- [x] **B6 Live output + layout persistence:** output pane stayed empty because `state.outputRunId` was never assigned and WS `output` events never re-rendered the entries; now entries stream live (rAF-coalesced) and stored output loads through `run.get`. GoldenLayout saved `toConfig()` (resolved) output failed `loadLayout` (`trimStart`), blanking the lane; now save/load via `LayoutConfig.fromResolved`, guard `isInitialised`, fall back to the default layout on any load error, and use key `factory2.layouts.v3`. Lane header used `height: 60` (became ~60% empty space); now `10%` with a `64px` minimum. Context meter NaN guard and blank output lines fixed.
- [x] **B7 Hotkey legend in modal:** remove the always-visible hotkey legend from the output action bar; the existing Keyboard Shortcuts modal opens from `?`, the Help button, and the command palette. Also fixed stale modal stacking on re-render (Escape/Close left the old node in the DOM), removed the focus-scroll jump that hid the title, and kept the Close button visible with a scrollable shortcuts list.
- [x] **B8 Run robustness (from the 30-min plan timeout):** debounced live-output flush to `runs.output` (1 s, capped) so restart recovery keeps the transcript and appends `[run.failed] interrupted by restart`; terminal `[run.done]` / `[run.failed] <error>` / `[run.stopped]` lines; `planProgress` reported on failed runs; per-step `context` WS event updates the DB and the context meter live; single-instance lock (`<DB_PATH>.lock`, PID liveness, tested); `task.setDispatch` audit event.
- [x] **B9 UI/UX quick wins:** labeled dispatch select (`continue session` / `fresh` / `fork`) and a retry hint that says whether Retry resumes or starts fresh; output empty states (no run / loading / waiting / filter miss); copy + download transcript buttons; fixed disconnect banner when the WS drops (silent 1.5 s retries previously).
- [x] **B10 Remaining UI/UX:** queue position (`#N in queue`) and live running elapsed on task cards (shared 1 s ticker); audited every button for text or `aria-label` (none left bare); fixed tool expand/collapse (state now survives re-parse) with an expand/collapse-all toggle. (Meter color coding and modal focus trap already exist; ETA left out — duration varies too much to predict.)
- [x] **B11 Timeout recovery for plan tasks:** one auto-resume after a hard timeout (`result.timedOut`, plan only, keeps `continue` unless dispatch is `fresh`); a second timeout fails the task, and the dashboard toasts when a plan auto-resumes. Stall and first-output timeouts do not auto-resume because they indicate a real hang. Decision helper covered by unit tests.
- [x] **B12 Stop a held pending task:** `task.stop` accepts an optional `id`; a pending task is marked `stopped` without a run row (UI shows a Stop button on pending cards), and the active run still stops when no id is given. An in-flight enqueue guard (`activeTaskIds`) prevents duplicate queue callbacks when a stopped task is retried quickly; integration test stops a model-held task, checks `task.stopped`, retries, and asserts exactly one run.

**Remaining work (optional only):**

- **B5** stays deferred until a shown need appears (prompt templates/delta, heavier preflight/recovery/retention).
- **WS `output` coalescing** was skipped because the dashboard showed no lag; revisit only if profiling proves a problem.
- No unchecked W or B item remains. If new core-loop defects appear, add them as `W` items with a reproduction first. The streaming splitter now hides chunk boundaries; the next weakest link in that path is the 1 s output flush (B8), which bounds restart loss.

**Out of scope (dropped in v2):** provider registry/catalog, provider health, concurrency slots, interventions, backups, portfolio sync, review/verification gates, maintenance jobs, migrations.

---

## 6. Fresh-session protocol

1. Read `factory2/README.md`, `factory-archive/README.md` (Adoption Attempt Log), this file.
2. Run the baseline check; confirm 45/45.
3. Do W0 first, then the first unchecked W/B item; run its acceptance; commit. (All W0–W7 and B1–B12 boxes are checked; only optional items remain — see Remaining work.)
4. Tick the box, bump `<!-- factory:progress: N% -->` (count W0–W7 boxes), commit the plan.
