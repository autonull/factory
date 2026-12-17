# Software Factory — Plan v15: Thin OpenCode Wrapper

**Date:** 2026-12-17 (revised — minimal code, use-ASAP)
**Supersedes:** `TODO.factory.12.md` (v14)

**What this is:** a thin, reliable wrapper around OpenCode sessions. One lane per
repo, persistent session, prompt presets, live output. It mirrors the manual TUI
workflow: open a session in a repo, paste a prompt, watch output, follow up in
the same session. The agent updates the plan and commits.

**Scope rule:** if the wrapper is not needed for that, drop it. No auth (safe
LAN), no gates, no plan parsing, no review/verification pipelines, no
interventions.

**Build rule:** reuse one existing mechanism per capability. No new dependency
unless a WP names it. Prefer deleting code to adding it.

---

## 0. State (2026-12-17)

### Done — `cd factory2 && npm test` → 11/11 (~2.5 s)

- [x] Toy project `factory2/lab/toy-project/` + `npm run lab:new`.
- [x] Core `factory2/packages/core/src/`: `config.ts` (zod), `store.ts`
  (better-sqlite3 + `ensureColumns`), `adapter.ts` (execa), `presets.ts`,
  `git.ts`, `runner.ts` (p-queue + eventemitter3), `events.ts`, `logger.ts`
  (pino), `index.ts`.
- [x] factory2 backend thin shell; Fastify + WS + static dashboard.
- [x] Dashboard: register lane, plan chips, preset dropdown, queue
  (retry/remove, dispatch), live output, activity view.
- [x] Dead code removed: `safety.ts` (auth/git shim), backend `bus.ts`,
  backend `presets.ts` re-export, unused git helpers; handlers slimmed.
- [x] Fixed: snapshot broadcast after project add/remove; `task.setDispatch`
  now calls core; queue truly serializes tasks (awaits the child, loose test
  added); shutdown pauses the queue.

### Done after state review (2026-12-17, `npm test` → 14/14, ~8 s)

- [x] **WP1 — Stop** (`6d894ad`): `'stopped'` status, `runner.stopActive`,
  `task.stop`, Stop button in lane header, Retry also offered for `stopped`.
  Loose test: sleep task → stop → `stopped`, pid gone.
- [x] **WP2 — First-output / stall watchdog** (`244c4c5`): one 1 s interval in
  adapter; messages include elapsed, last-activity age, output tail;
  silent/stall fake modes in tests. Loose tests match `/timeout/` and
  `/stall|timeout/`.
- [x] **WP3 — Per-project model + fallback** (`4163625`):
  `fallbackModels` (`FACTORY_FALLBACK_MODELS`), `cooldownMs`
  (`FACTORY_COOLDOWN_MS`, 120 s), `run.fallback` event, `project.setModel`;
  adapter takes `model` argument; cooldown Map in runner; shutdown stops the
  chain (no fallback during shutdown). Test: project model wins, primary fails
  → fallback succeeds, event recorded.
- [x] **WP4 — Toy real run** (`ec7d1f3`): `npm run lab:accept`
  (`scripts/accept-toy.mjs`). Passed with `openscale/deepseek/deepseek-v4.1-flash`:
  TODO1 done in 35 s (commit `7c0720c`, plan ticked 100%), TODO2 done in 25 s
  (commit `8295629`, same session `ses_d7b6fcd52fferhwlrAYAavQACJ`). Re-run
  after default change: 35 s + 20 s, same session
  `ses_d7b65c6c9ffeyxHKiM2T4CERtt`.
- [x] **WP4b — Model default → OpenScale deepseek** (`fea3e66`). Ultra
  (`nvidia/nvidia/nemotron-3-ultra-550b-a55b`) gives 0 bytes (raw `opencode
  run`: 170 s timeout); the watchdog failed it correctly
  (`first-output timeout after 121s; no output`). OpenScale models:
  `deepseek/deepseek-v4.1-flash` works; `qwen/qwen3.8-27b` and
  `z-ai/glm-5.3-flash` are not in the plan. Default `FACTORY_MODEL` and
  `lab:accept` default are now `openscale/deepseek/deepseek-v4.1-flash`.
- [x] **WP4c — Disposable SpaceGraphJS worktree canary**: worktree
  `/tmp/opencode/spacegraphjs-canary` (branch `factory-canary`, from HEAD
  `5d226879`). Registered the lane, model OpenScale deepseek, docs-scoped
  prompt on `TODO12.md`: done in 135 s (`ses_d7b633d9fffelJwY32qNaDm4LM`),
  commit `79148bdd` "docs(zoom-terminal): reconcile TODO12 plan counts"
  (TODO12.md only, no source, no e2e). Reviewed: counts verified against the
  tree (53 files / 9,660 lines, `main.ts` 843, `workspace.ts` 666,
  `permalink.ts` 62). Worktree and branch removed; `repos/spacegraphjs7` is back
  to its prior dirty state.
- [x] **WP5 — UI polish** (`ccc6cbb`): status line (started age + last output
  age, or final status/duration/error); error next action ("Retry, or set
  another model in Advanced."); lane header effective model; `<details>`
  Advanced (model override → `project.setModel`, Clear session →
  `project.clearSession`, timeouts from snapshot `limits`, raw events).
  Also fixed dashboard static root (`main.ts` path was `apps/` → 404; now `/`
  and `/app.js` return 200).
- [x] **Logs — JSONL event log** (`6d29f78`): optional `FACTORY_EVENT_LOG`
  file; every `recordEvent` (handlers + runner) appends one JSON line; errors
  ignored; test asserts `run.done` / `run.failed` lines in the file.
- [x] **UI smoke — headless Chromium, one-off** (`d688edb`): real CLI
  OpenScale deepseek: empty overview → register lane → header model/chip →
  preset fills prompt → Queue prompt → running (status line ages + live +
  Stop) → done 36–44 s (session stored, output mentions `subtract`) →
  Advanced (model, Clear session, timeouts, raw events) → queue TODO2 and
  Stop → `stopped` (3 s, badge). Fixed two bugs it found: presets/events now
  load on WS open (not before connect); broadcast snapshots keep `limits`.
  No dependency added.
- [x] **Dark-mode screenshot set** (`25c810b`): 10 PNGs in
  `factory2/screenshots/`, taken with headless Chromium + dark color
  scheme + real CLI. Fixed the squeezed task label (`.task > .error` now
  wraps to its own line; `strong` flexes). Listed in README UI section.
- [x] **Lane view redesign on GoldenLayout** (`48052fa`): output is the
  focus; header (name, path, status, branch, session, model, counts, sidebar
  toggle) above a GoldenLayout dock. Output pane = status line + live stats
  + output + action bar (Stop `Esc`, Continue `C`, Retry `R`; hints
  `B` sidebar, `Ctrl+Enter` queue from the sidebar). Sidebar = stack tabs
  Enqueue / Queue / Advanced / Events; collapsible (`B` or header button),
  collapsed = header + full-size output only. Panes drag/resize/maximise;
  layout saved per lane in `localStorage`; sidebar state global. Components
  update in place on snapshots (no teardown); `syncOutput` survives pane
  recreation.
  - GoldenLayout 2.6.0 dependency, vendored ESM bundle + base CSS in
    `apps/dashboard/vendor/` (`npm run vendor`, esbuild devDependency).
  - Gotchas fixed: `loadLayout` needs `LayoutConfig.fromResolved(saveLayout())`;
    `updateSizeFromContainer()` + ResizeObserver needed (custom container does
    not auto-resize); reload on a lane hash kept the lane (wait for first
    snapshot before redirecting); tab titles overflow → tighter tabs + tab
    dropdown themed; favicon 404 silenced.
  - Screenshot set refreshed (13 PNGs incl. `lane-collapsed`, `lane-events`,
    `lane-queue`); headless Chromium smoke (`/tmp/opencode/smoke-gl.mjs`)
    passed: register → preset → running → collapse/expand → done → `C`+`Esc`
    stopped → tabs → reload restores layout → overview/activity → remount.
- [x] **Live output fix** (`7bf3a03`): opencode's JSON stream emits no `text`
  during tool steps (`tool_use` events: read/write/shell/edit), so a plan run
  showed nothing until the final answer. Adapter now forwards each tool call
  as one line: `[tool] detail` (e.g. `[shell] ls -la`, `[read] path`,
  `[write] path`), with `failed` on error state; `lastText` includes them.
  Also fixed a race: `syncOutput`'s `run.get` (empty for a running run) must
  not overwrite text already streamed over WS. Test: fake `with-tool` prompt →
  `[read] /tmp/example.md` + text in run output (15 tests). Real CLI toy run:
  first output at 9 s (first shell tool) instead of ~33 s; final output 924
  chars incl. tool lines.
- [x] **Log all visible responses** (`29b9d43`): output now carries model
  text, `[tool] detail` + indented tool output (clipped 2 KB), `[thinking]`
  blocks, `[error]` lines. Tags allow a later per-type filter.
- [x] **Plan loop (auto-continue)**: plan tasks and continue-plan prompts
  (plan path recorded at queue time) loop until the plan reports 100%.
  Prompt rule `Plan progress: <N>%`; also reads `factory:progress: N%` from the
  plan file. No report → assumed complete + `plan.progressMissing` warning.
  `< 100` → new task per iteration: prompt `continue` in the same session;
  above `FACTORY_CONTEXT_THRESHOLD` (30%) of the model window (last
  `step_finish` tokens ÷ `opencode api GET /api/model?providerID=...`,
  fallback `FACTORY_CONTEXT_WINDOW_TOKENS` 1M) → fresh session with the
  original full prompt. 1 s gap (`FACTORY_CONTINUE_GAP_MS`), no cap
  (`FACTORY_MAX_ITERATIONS` 0 = unlimited), fail/timeout/stop ends the loop.
  Events `plan.continue`, `plan.complete`, `plan.progressMissing`,
  `plan.capReached`; Advanced tab shows the settings. Tests 17/17 (fake loop
  same-session + fresh).
- [x] **Plan loop UI smoke** (headless Chromium, fake CLI): preset plan prompt
  → `Plan progress: 50%` → auto continuation (`continue TODO1.md`, same
  session) → `Plan progress: 100%` → `plan.complete`; Stop marked the sleep
  task stopped. Fixed the Advanced plan-loop block wrapping
  (`white-space: pre-line`).
- [x] **Code pass — typed events, dedup, dead code**: one DB+WS event path
  (`emitEvent`/`logEvent`); `RunnerDependencies` → `{ db, config }`; shared
  `requireProject`/`requireTask`; `SnapshotLimits`/`limitsOf`; typed event
  map; trimmed adapter callbacks/fields; removed unused exports and dead CSS.
  `pnpm typecheck` clean; `pnpm test` 17/17 (~9 s); Chromium smoke OK;
  `pnpm run lab:accept` OK (44 s + 17 s, same session).
- [x] **Cleanup pass 2**: dashboard helpers (`dispatchOptions`, `taskLabel`,
  `applyPreset`, `registerLaneForm`, shared `tasksOf`/`runsOf`, event list
  render); the lane Events tab now filters to that lane; `git.ts`
  helper; handler param/queue helpers; adapter error parse; removed unused
  backend config exports. `pnpm typecheck` clean; `pnpm test` 17/17 (~10 s);
  Chromium smoke OK.
- [x] **Run observations pass**: live `run.get` for running runs and a per-run
  dashboard output cache keep the buffer across lane/tab switches; stopped runs
  save `session_id`; context-window lookup retries and never caches a miss;
  fallback window now 1M (30% ≈ 300k). Explains the false fresh TODO12 run:
  106,809 tokens ÷ 128k fallback = 83.4%. Resumed the stopped TODO12 task
  with `continue`; live output verified and it landed commits `cb283014` and
  `fc019b49`. The test server shell hit its 10 min limit (exit 143) while the
  background e2e job was still running.
- [x] **LAN bind** (`45a20f8`): `FACTORY_HOST` config (default `0.0.0.0`;
  `127.0.0.1` for local only); startup prints localhost + all LAN IPv4 URLs
  and the bind address. Verified: `0.0.0.0:PORT` listening, `/` and
  `/vendor/golden-layout.js` return 200 via `http://192.168.1.172:PORT`.
  The browser client uses `location.host` for WS, so LAN access works as-is.

### Remaining

None mandatory. Optional follow-ups: re-run the UI smoke after future UI
changes; set `FACTORY_EVENT_LOG` for a durable audit log.

**Usable gate met:** WP1–WP5 + logs done; toy runs and the SpaceGraphJS
canary passed with OpenScale deepseek. Plan loop verified by fake-CLI tests
(17/17) and a headless Chromium UI smoke after the plan-loop UI change.
Fallback re-check: OpenScale `qwen/qwen3.8-27b` and `z-ai/glm-5.3-flash`
return `not included in your plan` (400), so `FACTORY_FALLBACK_MODELS` stays
env-only.

### Pre-implementation review (done)

- **Ready now:** dashboard primary flow (register lane → plan chip/preset →
  Queue → live output), recovery on restart, event log, per-lane session.
  Use with `cd factory2 && npm run factory` → `http://localhost:8092`.
- **Ready now:** Stop, timeout explanation, model fallback/cooldown,
  per-lane model, Advanced details, static dashboard fixed.
- **Non-blocking watch-outs:** repo path must be absolute; `FACTORY_MODEL`
  defaults to OpenScale deepseek; the Nemotron Ultra model does not respond in
  this environment; `run.get` output is saved on completion (live view comes
  from the WS output stream); `project.remove` cascades tasks/runs, events
  remain.
- **No new dependencies, no schema change, no auth, no migrations.** Tests
  stay loose: 11 tests, one per main behavior; no fault matrix, no Playwright
  blocker.

### Dropped (no capability lost for the manual workflow)

Auth, migrations/drizzle, gates, plan parsing, commit enforcement,
review/verification pipelines, interventions, portfolio sync, provider tables,
full fault matrix, Playwright as a hard gate.

---

## 1. Direction (decided)

- The manual workflow is the spec. The wrapper adds: LAN dashboard, persistent
  sessions, prompt presets, live output, timeout explanation, stop, fallback.
- `factory1` overengineered (9k backend + 4.6k tests: gates, plan parsing,
  verification, interventions, drizzle, providers). Do not repeat.
- `factory2` = shell; `packages/core` = shared store/adapter/runner/presets.
  Variants import core by relative path; no build step.
- Clean seams, not speculative extensibility: adapter returns
  `{pid, kill, promise}`; typed event bus; plain columns + `ensureColumns`.
- Safe lab first: toy project or disposable worktree; never live
  SpaceGraphJS.
- Loose tests: protect the main flow; never slow a change.

---

## 2. Safe lab: toy project

- Template `factory2/lab/toy-project/` (tracked, no `.git`).
- `npm run lab:new` → fresh copy under `factory2/lab/runtime/` (gitignored),
  `git init -b main`, base commit.
- Toy: `AGENTS.md`, `README.md`, `package.json`, `src/math.js`,
  `test/math.test.js`, `TODO1.md`, `TODO2.md`; zero deps; `node --test`.
- `TODO1.md`: subtract, multiply, tests, README, commit.
  `TODO2.md`: follow-up (docs + guard).

**Toy acceptance (WP4):** `lab:new` → register → queue `continue-plan` preset
for `TODO1.md` with a fast model → output streams → plan updated → commit
exists → session stored → queue `TODO2.md` → same session. Then one Ultra run
with the first-output budget.

---

## 3. Core: `factory2/packages/core`

| Module | Responsibility |
|--------|----------------|
| `config.ts` | zod schema + env defaults + merge |
| `store.ts` | better-sqlite3 WAL; projects/tasks/runs/events; idempotent schema + `ensureColumns`; events capped |
| `adapter.ts` | execa `opencode run --format json`; session id, text stream, stop grace, total timeout, error text; returns `{pid, kill, promise}` |
| `presets.ts` | prompt doc templates (`{{plan}}` substitution) |
| `runner.ts` | p-queue concurrency 1; enqueue; continue/fresh/fork; retry; remove; healOnStartup; shutdown; events |
| `git.ts` | branch, TODO files, repo validation (reads only) |
| `events.ts` | typed eventemitter3 bus |
| `logger.ts` | pino child loggers |

**Database:** keep **better-sqlite3**. No migration framework: `CREATE TABLE IF
NOT EXISTS` + `ensureColumns` (add-only). Data is small and disposable. If
schema-free documents ever matter, `@seald-io/nedb` or `lowdb` are drop-in
alternatives — do not switch now.

**Dependencies (keep):** `execa`, `better-sqlite3`, `zod`, `p-queue`,
`eventemitter3`, `pino` (+ `pino-pretty` dev), `fastify` +
`@fastify/websocket` + `@fastify/static`, `ws`. Add nothing until a WP needs it.
Candidates only if needed: `@seald-io/nedb`/`lowdb`, `preact`+`htm`, `p-retry`,
`playwright-core`. Do not add: ORM/migrations, Redis/BullMQ, React build chain,
auth packages.

---

## 4. factory2 contract

- [x] Lanes: register/remove repo, branch + TODO files.
- [x] Persistent session: continue default; fresh/fork available.
- [x] Queue: plan task or prompt task; retry; remove; dispatch change.
- [x] Run: spawn, stream live, capture session, save output, events.
- [x] **Stop** (WP1): stop active run, kill process group, mark stopped.
- [x] **Timeouts** (WP2): total ✅ + first-output/stall budget; message has
  duration, last activity age, output tail; keep stop-finish grace.
- [x] **Models** (WP3): per-project model, global default (`FACTORY_MODEL`),
  fallback when stalled/limited, cooldown skip.
- [x] Recovery: healOnStartup kills stale runs, resets running tasks to
  pending, re-enqueues pending tasks.
- [x] **Logs**: JSONL events via `FACTORY_EVENT_LOG` + run output capped by
  `maxOutput`.

Not in the wrapper: auth, plan parsing, commit gates, review/verification,
interventions, handoff generators. factory3 only if a different execution model
is truly needed; thin shell over the same core; never a fork.

---

## 5. UI/UX contract

- **Lane layout (GoldenLayout dock):** header + output only when the sidebar
  is collapsed; output fills all remaining space. Sidebar is an optional dock
  stack of tabs (Enqueue, Queue, Advanced, Events); panes drag/resize/maximise
  and the layout is saved per lane.
- **Primary flow:** lane → Enqueue tab (plan chip + preset) → Queue prompt →
  live output → Stop/Continue/Retry under the output. Collapsed sidebar keeps
  Continue/Retry/hotkeys usable without opening a panel.
- **Lane header:** name, repo path, status badge, branch, session id, model,
  queue/failed counts, sidebar toggle.
- **Output pane:** status line (started / last output age, final status /
  error / duration), live stats (running, queued, failed, done, runs),
  monospace stream, action bar (Stop, Continue, Retry + hotkey hints).
- **Sidebar tabs:** Enqueue (dispatch, plan chips, plan form, preset, prompt,
  Queue prompt), Queue (kind, status, dispatch, runs, Retry/Remove, error +
  next action), Advanced (model override, Clear session, timeouts), Events
  (raw lane events).
- **Hotkeys:** `Esc` stop, `C` continue-plan, `R` retry last failed/stopped,
  `B` toggle sidebar, `Ctrl/Cmd+Enter` queue from the focused sidebar form.
- **States:** empty, waiting, running, done, failed, stopped; failure shows
  reason + next action.
- **Visual:** clean light/dark, compact, readable, mobile-safe, keyboard access.
- **Validation (loose):** after a UI change, click through the toy lane once and
  check a screenshot; Playwright only if cheap.

Lane view is on GoldenLayout (vendor bundle); overview/activity stay plain
DOM. No `<details>` remains in the lane view (Advanced is a dock tab).

---

## 6. Work packages (minimal implementation)

### WP1 — Stop control  *(done — `6d894ad`)*

- `store.ts`: add `'stopped'` to task/run status type (TEXT column, no schema
  change). UI badge.
- `runner.ts`: keep `runningChild` (exists) and `runningRunId`; add
  `stopActive()`: `child.kill('SIGTERM')`; set run/task `stopped`; emit
  `run.stopped` + snapshot. execa escalates to SIGKILL via `forceKillAfterDelay`
  (set once, e.g. 2 s) — no manual timer.
- `handlers.ts`: `task.stop`.
- `app.js`: Stop button in lane header when a run is active.
- Loose test: queue `TODO-sleep.md`, wait `running` + pid, `task.stop`, expect
  status `stopped` and pid gone (generous wait; no exact timing).

### WP2 — First-output + stall budgets  *(done — `244c4c5`; one watchdog)*

- `adapter.ts`: one `setInterval(1000)` while the child lives; track
  `startedAt`, `lastActivityAt`, `firstByteAt`, `lastText`.
  - if `!firstByteAt && now - startedAt > firstOutputTimeoutMs` → fail
    `first-output timeout after Ns; no output`.
  - if `firstByteAt && now - lastActivityAt > stallTimeoutMs` → fail
    `stall timeout after Ns — last activity Xs ago; last output: …`.
  - on fail: `child.kill('SIGTERM')` (execa force-kills after delay); settle
    result. Clear interval on exit.
- Set execa `timeout: config.timeoutMs`, `forceKillAfterDelay: 2000`; keep
  stop-finish grace (already in adapter).
- Loose tests (fake CLI env `FAKE_MODE`): `silent` → `/timeout/`; `stall` →
  `/stall|timeout/`; normal run still passes. No exact wording.

### WP3 — Per-project model + fallback  *(done — `4163625`)*

- `config.ts`: `fallbackModels: string[]` (`FACTORY_FALLBACK_MODELS`),
  `cooldownMs` (default 120 s).
- `adapter.ts`: take `model` argument instead of `config.model`.
- `runner.ts`: `models = [project.model, config.model, ...fallback]` unique;
  skip models with `cooldown.get(m) > Date.now()`; try each; on non-stop
  failure record `run.fallback {from,to,error}`, cool the failed model by
  `cooldownMs` (in-memory `Map`, no DB change), retry next; stop when one
  succeeds or list ends.
- `handlers.ts`: `project.setModel` (one SQL UPDATE), optional.
- Loose test: primary fails → fallback succeeds (`hello` in output);
  `run.fallback` event exists; argv `--model` = fallback; per-project model
  wins.

### WP4 — Toy real run → **usable here**  *(done — `ec7d1f3`; Ultra/worktree pending)*

- `scripts/accept-toy.mjs` (`npm run lab:accept`): `lab:new` → start server
  or call handler directly → add project → queue `continue-plan` preset for
  `TODO1.md` with fast model → wait done → check plan changed, `git log` has a
  commit, project session stored → queue `TODO2.md` → same session.
- Then one Ultra run with the first-output budget; then one disposable
  `git worktree` of SpaceGraphJS (human-reviewed).
- Not in `npm test` (needs real CLI); exit nonzero on failure.

### WP5 — UI polish  *(done — `ccc6cbb`)*

Stop button ✅; status line (started + last activity age); error reason + next
action; `<details>` for model override / session reset / raw events. Optional
Playwright smoke + screenshot after UI changes; never a blocker.

### WP6 — factory3 only if triggered

---

## 7. Testing — loose

- Keep `tests/factory.test.ts` (fake CLI + temp repo, 17 tests, ~9 s);
  `pnpm typecheck` stays clean.
- New tests: one outcome-level test per WP; generous `waitFor`; regex matches
  on timeout text. Test env: `FACTORY_FALLBACK_MODELS=fake/spare`,
  `FACTORY_COOLDOWN_MS=10` (short to avoid cross-test cooldown pollution),
  first-output/stall budgets 1500 ms. One 20 ms sleep after a failed run so
  the cooldown expires before retry.
- Fake CLI modes: `failprimary` (fails only for primary model), `failalways`,
  `failonce` (marker per model), `sleep` (ignores SIGTERM + heartbeat so it
  does not trip the stall budget), `silent`, `stall`.
- Avoid: exact timeout wording, timing-tight assertions, fault matrices,
  per-scenario fixtures, Playwright blockers.
- Flaky/brittle test → relax or delete (`AGENTS.md`); real-CLI evidence comes
  from `lab:accept`.

---

## 8. Phases / exit

- **Phase 0 — Core + toy lab.** ✅ Done; 11/11.
- **Phase 1 — Usable (WP1–WP3).** ✅ Exit met: 17/17 loose tests green
  (`npm test`), fallback/timeout/stop covered.
- **Phase 2 — Real use (WP4).** ✅ Exit met with OpenScale deepseek: clean
  toy run + SpaceGraphJS worktree canary (`79148bdd`, docs-only, reviewed and
  worktree removed). Ultra model replaced (0 bytes from provider).
- **Phase 3 — Polish (WP5).** ✅ Status line, error next action, Advanced
  details; static root fix.
- **Phase 4 — factory3 only if triggered.**

---

## 9. Definition of done (pragmatic)

- Toy acceptance passes with the real CLI (OpenScale deepseek).
- Stop works; timeouts explain why (duration, age, tail); fallback takes over;
  restart recovers pending tasks.
- Worktree run completes; canary commit reviewed (docs-only) and removed.
- `pnpm typecheck` and `pnpm test` green and fast; no brittle test blocks a
  change.
- Metrics in events/DB: duration, session, model, error.

---

## 10. Resume checklist

```bash
cd /home/me/bizagent/factory2
pnpm typecheck                # strict tsc --noEmit
pnpm test                     # 17/17, ~9 s
git -C /home/me/bizagent status --short   # clean
pnpm run factory              # dashboard: http://localhost:8092
pnpm run lab:accept           # toy real run, OpenScale deepseek (~60 s)
pnpm run lab:accept -- <model> # override model
```

Next actions:
- Use the dashboard against a disposable worktree (`git -C repos/spacegraphjs7
  worktree add <tmp> -b canary` → register → pick plan/preset → Queue → Stop /
  watch status → Advanced for model/session).
- Set `FACTORY_EVENT_LOG=/path/events.jsonl` for a durable audit log.
- After future UI changes: re-run the headless Chromium smoke (register →
  preset → Queue → Stop → Advanced) and check a screenshot.

Commit per WP (`factory2: WPn — <scope>`). Delete code when a feature no longer
needs it.

---

## 11. factory1 → factory2 lessons

**Adopt:** first-output budget + fallback (lesson 9), timeout explanation,
model cooldown/fallback (lesson 2), WAL + bounded events/output, restart
recovery, toy real-run script, agent owns commits.

**Reject:** gates, plan parsing, verification pipelines, interventions,
portfolio sync, provider tables, drizzle, large React UI.

---

## 12. Code size guardrails

- Core ≈ 900 lines; backend shell ≈ 300; dashboard ≈ 450; tests ≈ 350.
- Each WP ≤ ~70 new lines incl. test; delete dead code when found.
- New file only if it owns a distinct responsibility; otherwise extend.
- No new dependency unless the WP names it and it deletes more code than it
  adds.
