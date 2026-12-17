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
  `FAKE_MODE` silent/stall in tests. Loose tests match `/timeout/` and
  `/stall|timeout/`.
- [x] **WP3 — Per-project model + fallback** (`4163625`):
  `fallbackModels` (`FACTORY_FALLBACK_MODELS`), `cooldownMs`
  (`FACTORY_COOLDOWN_MS`, 120 s), `run.fallback` event, `project.setModel`;
  adapter takes `model` argument; cooldown Map in runner; shutdown stops the
  chain (no fallback during shutdown). Test: project model wins, primary fails
  → fallback succeeds, event recorded.
- [x] **WP4 — Toy real run** (`ec7d1f3`): `npm run lab:accept`
  (`scripts/accept-toy.mjs`). Passed with fast model
  `openscale/deepseek/deepseek-v4.1-flash`: TODO1 done in 35 s (commit
  `7c0720c`, plan ticked 100%), TODO2 done in 25 s (commit `8295629`, same
  session `ses_d7b6fcd52fferhwlrAYAavQACJ`). Toy kept under
  `lab/runtime/toy-project-2026-12-17T15-12-51-396Z` for review.

### Remaining / blocked

| # | Item | State |
|---|------|-------|
| WP4b | Ultra run with first-output budget | **Blocked by provider**: raw `opencode run --model nvidia/nvidia/nemotron-3-ultra-550b-a55b` gives 0 bytes for 170 s. factory2 watchdog correctly failed the toy run: `first-output timeout after 121s; no output`. Need a working fast/slow model ID. |
| WP4c | Disposable SpaceGraphJS worktree canary | Not run (human-reviewed; `repos/spacegraphjs7` is dirty). Use a worktree + `project.setModel` fast model. |
| WP5 | UI polish (optional) | Not started: status line age, error next action, `<details>` advanced (model override/session reset/raw events). |
| Logs | JSONL file (optional) | Not done; events live in SQLite (`event.list`), run output capped by `maxOutput`. |

**First usable gate (WP1 + WP2 + WP3 + clean toy run) is met.** Use it on a
disposable SpaceGraphJS worktree; everything else is optional.

### Pre-implementation review (done)

- **Ready now:** dashboard primary flow (register lane → plan chip/preset →
  Queue → live output), recovery on restart, event log, per-lane session.
  Use with `cd factory2 && npm run factory` → `http://localhost:8092`.
- **Blocking for real use (only WP1–WP3):** stop, timeout explanation,
  model fallback. Nothing else is required to start using it on a toy copy.
- **Non-blocking watch-outs:** repo path must be absolute; `FACTORY_MODEL`
  defaults to Nemotron Ultra (set the env for a different default until WP3);
  `run.get` output is saved on completion (live view comes from the WS output
  stream); `project.remove` cascades tasks/runs, events remain.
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
- [ ] **Logs**: JSONL events (optional file) + run output (capped by
  `maxOutput`; JSONL file not done).

Not in the wrapper: auth, plan parsing, commit gates, review/verification,
interventions, handoff generators. factory3 only if a different execution model
is truly needed; thin shell over the same core; never a fork.

---

## 5. UI/UX contract

- **Primary flow:** lane → pick plan → pick preset → edit → Queue → live
  output. No settings wall before this.
- **Lane header:** name, repo path, branch, running state, session id, model,
  one **Stop** button while running.
- **Prompt area:** preset dropdown, plan chips, `{{plan}}` auto-filled,
  textarea, Queue prompt.
- **Queue:** kind, status, dispatch, runs, Retry/Remove; active output inline.
- **Output:** live stream, auto-scroll, monospace, status line.
- **Progressive disclosure:** advanced (model override, session reset, raw
  events, timeouts) behind `<details>`.
- **States:** empty, waiting, running, done, failed, stopped; failure shows
  reason + next action.
- **Visual:** clean light/dark, compact, readable, mobile-safe, keyboard access.
- **Validation (loose):** after a UI change, click through the toy lane once and
  check a screenshot; Playwright only if cheap.

Existing dashboard covers all except: Stop button, status age, error next
action, `<details>`, and `stopped` badge.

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

### WP5 — UI polish (optional; Stop button done, rest not started)

Stop button ✅; status line (started + last activity age); error reason + next
action; `<details>` for model override / session reset / raw events. Optional
Playwright smoke + screenshot after UI changes; never a blocker.

### WP6 — factory3 only if triggered

---

## 7. Testing — loose

- Keep `tests/factory.test.ts` (fake CLI + temp repo, 14 tests, ~8 s).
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
- **Phase 1 — Usable (WP1–WP3).** ✅ Exit met: 14/14 loose tests green
  (`npm test`), fallback/timeout/stop covered.
- **Phase 2 — Real use (WP4).** In progress: clean toy run ✅ (fast model);
  Ultra run ❌ blocked by provider (Ultra model gives 0 bytes); disposable
  SpaceGraphJS worktree run pending (human-reviewed, repo dirty).
- **Phase 3 — Polish (WP5), optional.**
- **Phase 4 — factory3 only if triggered.**

---

## 9. Definition of done (pragmatic)

- Toy acceptance passes with the real CLI (fast model, Ultra).
- Stop works; timeouts explain why (duration, age, tail); fallback takes over;
  restart recovers pending tasks.
- Worktree run completes; one human-reviewed canary.
- `npm test` green and fast; no brittle test blocks a change.
- Metrics in events/DB: duration, session, model, error.

---

## 10. Resume checklist

```bash
cd /home/me/bizagent/factory2
npm test                      # 14/14, ~8 s
git -C /home/me/bizagent status --short   # clean
npm run factory               # dashboard: http://localhost:8092
npm run lab:accept            # toy real run, fast model (~60 s)
npm run lab:accept -- <model> # other model (e.g. Ultra; currently no output)
```

Next actions:
- Pick a working slow/Ultra model ID (or fix the Ultra provider); rerun
  `lab:accept -- <model>`.
- Disposable worktree canary on SpaceGraphJS: `git -C repos/spacegraphjs7
  worktree add <tmp> -b canary` → register lane → `project.setModel` fast
  model → continue the next plan file → review the diff, then remove the
  worktree.
- WP5 polish if needed while using it (status age, error next action,
  `<details>` advanced).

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
