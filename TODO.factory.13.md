# Software Factory — Plan v15: Thin OpenCode Wrapper

**Date:** 2026-12-17 (revised — simplified, use-ASAP)
**Supersedes:** `TODO.factory.12.md` (v14)
**Basis:** manual OpenCode TUI workflow + factory1 lessons + factory2 (v15)

**What this is:** a thin, reliable wrapper around OpenCode sessions. One lane per
repo, persistent session, prompt presets, live output. It mirrors what you do by
hand: open a session in a repo, paste a prompt, watch output, follow up in the
same session. The agent updates the plan and commits.

**Scope rule:** if the wrapper is not needed for that, drop it. No auth, no
gates, no plan parsing, no review/verification pipelines, no interventions.
Safe LAN operation — no token, no login.

---

## 0. State (2026-12-17)

### Done — usable core, `cd factory2 && npm test` → 10/10

- [x] Toy project `factory2/lab/toy-project/` + `npm run lab:new`.
- [x] Core package `factory2/packages/core/src/`:
  `config.ts` (zod), `store.ts` (better-sqlite3), `adapter.ts` (execa),
  `presets.ts`, `git.ts`, `runner.ts` (p-queue + eventemitter3), `events.ts`,
  `logger.ts` (pino), `index.ts`.
- [x] factory2 backend = thin shell; Fastify + WS + static dashboard.
- [x] Tests: 1 file, 10 loose tests, fake CLI + temp repo, ~3 s.
- [x] Dashboard usable now: register lane, plan chips, preset dropdown,
  queue (retry/remove, dispatch), live output, activity view.

### Not yet — really the only missing features

| Missing | Why it matters | Work |
|---------|----------------|------|
| Stop control | Need to stop a bad run | WP1 |
| First-output / stall budget | Nemotron silent stall burned 15 min (lesson 9) | WP2 |
| Per-project model + fallback | One stalled/limited model blocks lane (lesson 2) | WP3 |

**First usable gate = WP1 + WP2 + WP3 + one clean toy real run.** After that,
use it on a disposable real-repo worktree (SpaceGraphJS). Everything else is
optional polish.

### Deprioritized / dropped

- Auth: **dropped** — safe LAN. No token, no login, bind as you like.
- Migrations: **none** — single idempotent schema + additive columns.
- Gates, plan parsing, commit enforcement, review/verification pipelines,
  interventions, portfolio sync, provider/model tables, drizzle: **dropped**
  (factory1 overengineering).
- Full fault matrix: **dropped** — keep a few loose smoke cases (see §7).
- Playwright as a hard gate: **optional** — run screenshots only after UI
  changes; manual toy run covers the rest.

---

## 1. Direction (decided)

- The manual workflow is the spec: one OpenCode session per repo, paste a prompt
  (plan continuation, refactor, profile, revise plan, UI/UX audit), watch the
  output, follow up in the same session.
- `factory1` was overengineered (9k lines backend, 4.6k lines tests): gates,
  plan parsing, commit enforcement, review/verification pipelines,
  interventions, drizzle migrations, provider/model tables. Drop those.
- `factory2` is a thin shell over `packages/core`. Variants import core by
  relative path (no build step).
- **Shared core:** store, adapter, runner, presets, events, git info.
  Variants (factory2, optional factory3) add only UI or shell code.
- **Flexible, not extensible-on-spec:** clean seams (adapter takes a config and
  returns an `AdapterChild`; events are typed) — add features when needed.
- **Safe lab first:** toy project or disposable worktree; never live
  SpaceGraphJS.
- **Loose tests:** tests protect the main flow; they must not slow changes.

---

## 2. Safe lab: toy project

- Template `factory2/lab/toy-project/` (tracked, no `.git`).
- `npm run lab:new` → fresh copy under `factory2/lab/runtime/` (gitignored),
  `git init -b main`, base commit.
- Toy: `AGENTS.md`, `README.md`, `package.json`, `src/math.js`,
  `test/math.test.js`, `TODO1.md`, `TODO2.md`; zero deps; `node --test`.
- `TODO1.md`: subtract, multiply, tests, README, commit.
  `TODO2.md`: follow-up (docs + guard).

**Toy acceptance (real CLI, once):** `lab:new` → register → queue
`continue-plan` preset for `TODO1.md` with a fast model → output streams →
plan updated → commit exists → session stored → queue `TODO2.md` → same session.
Then one Ultra run with the first-output budget. No timeout/intervention.

---

## 3. Core: `factory2/packages/core`

| Module | Responsibility |
|--------|----------------|
| `config.ts` | zod schema + env defaults + merge (port, model, timeouts, stop grace, maxOutput, eventRetention) |
| `store.ts` | better-sqlite3 WAL; projects/tasks/runs/events; `CREATE TABLE IF NOT EXISTS`; `ensureColumns` add-only schema growth; events capped at 2000 |
| `adapter.ts` | `opencode run --format json` via execa; session id, text stream, stop-finish grace, total timeout, error extraction; returns `{pid, kill, promise}` |
| `presets.ts` | the prompt doc templates (`{{plan}}` substitution) |
| `runner.ts` | p-queue concurrency 1; enqueue; continue/fresh/fork; retry; remove; healOnStartup; shutdown; emits snapshot/event/output |
| `git.ts` | branch, TODO files, status, log summary (reads only; no push/clean/reset) |
| `events.ts` | typed eventemitter3 bus |
| `logger.ts` | pino child loggers |
| `index.ts` | barrel export |

**Database decision:** keep **better-sqlite3**. It already passes, is fast, and
needs no migration framework: the schema block is idempotent and
`ensureColumns` adds new columns on start. This workspace's data is small and
disposable. If schema-free documents ever become important, `@seald-io/nedb`
(embedded, Mongo-like queries, no schema) or `lowdb` (tiny JSON file) are the
drop-in alternatives — do not switch now.

**Installed dependencies:** `execa`, `better-sqlite3`, `zod`, `p-queue`,
`eventemitter3`, `pino` (+ `pino-pretty` dev), `fastify` +
`@fastify/websocket` + `@fastify/static`, `ws`. Add nothing until a WP needs it.

**Dependency candidates — adopt only if needed:**
- `@seald-io/nedb` / `lowdb` — schema-free store (alternative to SQLite).
- `preact` + `htm` — component UI if dashboard grows (no build step).
- `p-retry` — backoff for model fallback (simple loop is enough today).
- `playwright-core` — UI screenshots after UI changes (optional).

**Do not add:** drizzle/migrations, ORM, Redis/BullMQ, React build chain,
auth/JWT packages.

---

## 4. factory2 contract

- [x] Lanes: register/remove repo, branch + TODO files.
- [x] Persistent session: continue default; fresh/fork available.
- [x] Queue: plan task (plan path) or prompt task (preset/custom).
- [x] Run: spawn, stream live, capture session, save output, events.
- [x] Retry a failed task; remove a non-running task.
- [ ] **Stop** (WP1): stop the active run, kill process group, mark stopped.
- [ ] **Timeouts** (WP2): total ✅ + first-output/stall budget; message has
  duration, last activity age, output tail; keep stop-finish grace.
- [ ] **Models** (WP3): per-project model preference, global default Ultra
  (`FACTORY_MODEL`), fallback when stalled/limited (skip cooling model).
- [x] Recovery: healOnStartup kills stale runs, resets running tasks to
  pending, re-enqueues pending tasks.
- [ ] **Logs**: JSONL events (optional file) + run output (already capped).

Not in the wrapper: auth, plan parsing, commit gates, review/verification,
interventions, handoff generators.

**factory3:** only if a different execution model is really needed (parallel
lanes, agents as objects, multi-user) or the UI cannot evolve. Thin shell over
the same core; never a fork.

---

## 5. UI/UX contract

- **Primary flow:** lane → pick plan → pick preset → edit → Queue → live
  output. No settings wall before this.
- **Lane header:** name, repo path, branch, running state, session id, model,
  one **Stop** button while running.
- **Prompt area:** preset dropdown, plan chips, `{{plan}}` auto-filled,
  textarea, Queue prompt.
- **Queue:** rows with kind, status, dispatch, runs, Retry/Remove; active run
  output visible inline.
- **Output:** live stream, auto-scroll, monospace, status line.
- **Progressive disclosure:** advanced (model override, session reset, raw
  events, timeouts) behind `<details>`.
- **States:** empty, waiting, running, done, failed, stopped; failure shows
  reason + next action (Retry / New session).
- **Visual:** clean light/dark, compact, readable, mobile-safe, keyboard access.
- **Validation (loose):** when the UI changes, click through the toy lane once
  and check a screenshot; add Playwright smoke only if it stays cheap.

**Existing dashboard:** lane list/register, plan chips, preset dropdown,
dispatch, queue retry/remove, live output, activity view, model + branch.
**Add:** Stop button (WP1), status age + error next action + `<details>`
(WP4, after first usable gate).

---

## 6. Work packages (in order — stop when usable)

### WP1 — Stop control  *(S, do first)*

- `store.ts`: allow status `'stopped'` for tasks/runs (or keep `failed` with
  error `stopped`; simplest passes are fine).
- `runner.ts` (`createRunner`): keep the running child; add `stopActive()`:
  kill SIGTERM then SIGKILL (execa `forceKillAfterDelay`), mark run/task
  stopped, emit `run.stopped`, snapshot.
- `handlers.ts`: `task.stop` (no id = active run).
- `dashboard/app.js`: **Stop** button in lane header while running.
- Loose test: queue sleep task → wait `running` + pid → `task.stop` → task
  status not running, pid gone. (No exact status/error string unless trivial.)

### WP2 — First-output and stall budgets  *(S)*

- `adapter.ts`: add two timers to the current execa child:
  - first-output: until first stdout/stderr byte → message
    `first-output timeout after Ns; no output`.
  - stall: reset on every stdout/stderr chunk → message
    `stall timeout after Ns — last activity Xs ago; last output: …`.
  - both: SIGTERM, then SIGKILL (`forceKillAfterDelay`), settle result.
- Use existing `config.firstOutputTimeoutMs` (120 s) and `stallTimeoutMs`.
- Loose tests: fake CLI mode `silent` dies with `/timeout/`; `stall` dies with
  `/stall|timeout/`; normal run still passes. (Do not assert exact wording.)

### WP3 — Per-project model + fallback  *(S–M)*

- `config.ts`: `fallbackModels: string[]` (`FACTORY_FALLBACK_MODELS`,
  comma-separated), `cooldownMs` (default 120 s).
- `adapter.ts`: take `model` as an argument (do not read `config.model`).
- `runner.ts`: model = `project.model ?? config.model`; on failure/timeout
  (not stop), try each fallback once; skip models cooling; record
  `run.fallback {from,to,reason}`; cool the failed model.
- `handlers.ts`: `project.setModel {id, model}`.
- Loose test: primary fails → fallback succeeds → `run.fallback` event exists;
  argv `--model` matches the fallback; per-project model wins.

### WP4 — Toy real-run acceptance → **usable here**

- `scripts/accept-toy.mjs` (`npm run lab:accept`): `lab:new` → register →
  queue preset for `TODO1.md` with fast model → wait done → check plan updated
  + commit exists + session stored → queue `TODO2.md` → same session.
- Then one Ultra run with a first-output budget.
- Then one disposable `git worktree` of SpaceGraphJS (human-reviewed).
- Not in `npm test`; needs real CLI. Keep checks loose (exit nonzero on
  failure; print outputs).

### WP5 — UI polish (after first usable gate)

- Stop button ✅ (WP1); status line with last activity age; error reason +
  next action; `<details>` for model override / session reset / raw events.
- Optional Playwright smoke + screenshot after UI changes. Do not gate work
  on it.

### WP6 — factory3 only if triggered

---

## 7. Testing — keep it loose

- **Main tests (keep):** one vitest file with fake CLI + temp repo covering the
  happy path, failure text, retry, dispatch modes, presets, shutdown.
  Already green (10/10, ~3 s).
- **New tests:** one test per WP, outcome-level only. Use generous `waitFor`
  timeouts, not sleeps for ordering. Use `toMatch(/timeout|stall/)` style.
- **Avoid:** exact wording on timeouts, timing-tight assertions, full fault
  matrices, per-scenario fixture files, Playwright as a blocker.
- If a test is flaky or brittle, relax or delete it (per `AGENTS.md`). A quick
  manual toy run is acceptable evidence for real-CLI behavior.
- Real CLI runs are scripts (`lab:accept`), not unit tests.

---

## 8. Phases / exit

- **Phase 0 — Core + toy lab.** ✅ Done; 10/10.
- **Phase 1 — Usable (WP1–WP3).** Exit: stop, budgets, fallback pass loose
  tests. `npm test` green.
- **Phase 2 — Real use (WP4).** Exit: one clean toy run (fast model), one
  Ultra run, one disposable worktree run. **Factory usable on real repos.**
- **Phase 3 — Polish (WP5).** Details, status/error actions, optional
  screenshots.
- **Phase 4 — factory3 only if triggered.**

---

## 9. Definition of done (pragmatic)

- Toy acceptance passes with real CLI (fast model, Ultra).
- Stop works; a timed-out run says why (duration, age, tail) and a fallback
  model can take over; restart recovers pending tasks.
- Worktree run completes; one human-reviewed canary.
- `npm test` stays green and fast; no brittle failure blocks a change.
- Metrics available in events/DB: duration, session, error, model.

---

## 10. Resume checklist (fresh session)

```bash
cd /home/me/bizagent/factory2
npm test                      # expect 10/10, ~3 s
git -C /home/me/bizagent status --short   # expect clean
# Start WP1: stop button + task.stop + runner.stopActive
```

Commit per WP (`factory2: WPn — <scope>`). Keep tests loose; keep it thin.

---

## 11. factory1 → factory2 lessons carried forward

**Adopt (cheap, proven by real failures):**
- First-output budget + fallback provider (Nemotron never output; lesson 9).
- Timeout must explain: duration, last activity age, output tail.
- Model cooldown/fallback instead of permanent block (lesson 2).
- WAL SQLite, bounded events/output (works well).
- Restart recovery: stale running runs → failed, running tasks → pending.
- Toy smoke script for real-CLI end-to-end (`factory:toy` → `lab:accept`).
- No branch gymnastics / no push / agent owns commits.

**Reject (costly, overengineered):**
- Gates, plan parsing/checkbox enforcement, review/verification pipelines,
  interventions, portfolio auto-sync, per-provider health tables,
  drizzle migrations, large React dashboard + 20 components.
