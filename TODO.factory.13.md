# Software Factory — Plan v15: Thin Wrapper, Toy Lab, Shared Core, UI/UX

**Date:** 2026-12-17 (revised after Phase 0)
**Supersedes:** `TODO.factory.12.md` (v14)
**Basis:** manual OpenCode TUI workflow (prompt doc) + factory2 + factory1 lessons

**Goal:** A thin, reliable wrapper around OpenCode sessions that mirrors the manual
TUI workflow, developed and validated on a toy project with automated UI checks
before the human ever tries a broken UI.

> **How to use this plan:** work top to bottom through the numbered work packages
> (WP). Each WP names the files, the change, and the pass condition. Run
> `cd factory2 && npm test` after every WP. Commit each WP when green.
> Do not start WP7+ until WP1–WP6 are green.

---

## 0. Progress (as of 2026-12-17)

### Phase 0 — DONE ✅

- [x] Toy project template `factory2/lab/toy-project/` + `npm run lab:new`
  (`git init -b main`, base commit, `lab/runtime/` gitignored).
- [x] Shared core extracted to `factory2/packages/core/src/`:
  `config.ts`, `store.ts`, `adapter.ts`, `presets.ts`, `git.ts`,
  `safety.ts`, `runner.ts`, `events.ts`, `logger.ts`, `index.ts`.
- [x] Low-level code replaced with maintained dependencies:
  `execa` (process tree kill + timeout), `better-sqlite3` (WAL, prepared
  statements), `zod` (config schema/merge), `p-queue` (serial lane queue,
  idle detection), `eventemitter3` (typed event bus), `pino` (+ `pino-pretty`),
  `fastify` + `@fastify/websocket` + `@fastify/static` (server + dashboard).
- [x] factory2 backend (`apps/backend/src/*`) is a thin shell over core.
- [x] `factory2/vitest.config.ts` scopes tests to `tests/**` (excludes `lab/**`).
- [x] `cd factory2 && npm test` → **10/10 pass** (fake CLI, temp repo:
  queue/stream/session/done, failure text, retry, continue/fresh/fork,
  prompt task, presets, TODO order+branch, event lifecycle, shutdown kill).

### Remaining (do in this order)

| WP | Scope | Phase | Effort |
|----|-------|-------|--------|
| WP1 | Stop control + stop-linger | 1 (P0) | S |
| WP2 | First-output + stall budgets | 1 (P0) | S |
| WP3 | Per-project model + fallback | 1 (P0) | M |
| WP4 | Auth wiring (loopback / token) | 1 (P0) | S |
| WP5 | Recovery test + JSONL log file | 1 (P0) | S |
| WP6 | Fault matrix (table-driven L1) | 1 (P0) | M |
| WP7 | UI/UX + Playwright screenshots | 2 | M |
| WP8 | Toy real-run acceptance | 3 | M |
| WP9 | factory3 only if triggered | 4 | — |

Exit gates: **Phase 1 exit** = WP1–WP6 green. **Phase 2 exit** = WP7 green +
screenshots reviewed. **Phase 3 exit** = WP8 two clean toy runs (fast + Ultra)
then one disposable SpaceGraphJS worktree run.

---

## 1. Direction (decided)

- The manual workflow is the spec: one OpenCode session per repo, paste a prompt
  (plan continuation, refactor, profile, revise plan, UI/UX audit), watch the
  output, follow up in the same session. The agent updates the plan and commits.
- `factory1` was overengineered: gates, plan parsing, commit enforcement,
  review/verification pipelines, interventions. Drop those from the wrapper.
- `factory2` is the current thin wrapper. This plan defines what it must become
  so it is not underengineered.
- **Shared core:** runner, store, OpenCode adapter, prompt presets, events and
  git info live in one package. Variants (factory2, optional factory3) are thin
  shells over that core. No forks unless proven necessary.
- **Safe lab first:** every experiment runs on a toy project or a disposable
  worktree. Never on the live SpaceGraphJS worktree.
- **Test before the human sees it:** automated tests, Playwright flows and
  screenshots must pass before manual UI review.

---

## 2. Safe lab: toy project

Create a tiny, disposable git repo for wrapper experiments.

- Template lives at `factory2/lab/toy-project/` (tracked, no `.git`).
- `npm run lab:new` copies it to `factory2/lab/runtime/toy-project-<ts>/`,
  runs `git init -b main`, configures user and commits the base.
- `lab/runtime/` is gitignored. Each experiment gets a fresh copy.
- The toy has: `AGENTS.md`, `README.md`, `package.json`, `src/math.js`,
  `test/math.test.js`, `TODO1.md`, `TODO2.md`. Zero dependencies; `npm test`
  uses `node --test`.
- `TODO1.md` is small and bounded: subtract, multiply, tests, README, commit.
  `TODO2.md` is a follow-up (docs + guard).
- Use a fast/fake model for wrapper smoke tests; use Nemotron Ultra only for
  the real model acceptance, with a first-output budget.

**Rule:** real repos only via `git worktree add` or a temp clone. SpaceGraphJS
partial work (TODO12 at 70%) is reviewed/committed/stashed by the human first;
the wrapper does not touch it until the toy acceptance passes.

**Toy acceptance:** queue the "Continue plan + commit" preset for `TODO1.md` in a
fresh toy copy → output streams → plan updated → commit exists → session id
stored → follow-up prompt continues the same session → no timeout/intervention.

---

## 3. Shared core: `factory2/packages/core`

One package, no UI. Variants import it by relative path (no build step; tsx/tsc).

| Module | Responsibility | State |
|--------|----------------|-------|
| `config.ts` | zod schema: port, model, timeouts (total/first-output/stall), stop grace, maxOutput, eventRetention; env defaults + merge | ✅ has all fields; add `fallbackModels`, `cooldownMs`, `logFile` in WP3/W5 |
| `store.ts` | better-sqlite3 schema v1: projects, tasks, runs, events; events retention | ✅; WP1 adds `stopped` status; WP3 reads `projects.model` |
| `adapter.ts` | `opencode run --format json` via execa; session id, text stream, stop-finish grace, error extraction | ✅ total timeout; **WP2 adds first-output/stall watchdogs** |
| `presets.ts` | prompt templates (`{{plan}}` substitution) | ✅ |
| `runner.ts` | p-queue concurrency 1; enqueue; continue/fresh/fork; retry; remove; healOnStartup; shutdown; emits events | ✅; **WP1 adds `stopActive`**, **WP3 adds model pick/fallback** |
| `git.ts` | branch, TODO files, status, log summary; no destructive commands | ✅ |
| `safety.ts` | git shim (no push/clean/reset), token check, log caps | ✅ not wired — WP4 |
| `events.ts` | typed eventemitter3 bus (`snapshot`, `event`, `output`, `run:*`) | ✅ |
| `logger.ts` | pino child loggers | ✅; WP5 adds JSONL file sink |

Rules:

- Core has no UI or variant-specific code.
- Core exports a narrow API, so a variant can swap the adapter (fake, replay,
  real) and the UI.
- Variants may add features, but any feature that both need moves to core.
- Migrations are versioned; effective config defaults are always merged.

**Shared by all variants:** prompt presets, session lifecycle, store/events,
timeout/stall diagnostics, model routing, git safety.

**Installed dependencies (factory2):** `ws`, `execa`, `better-sqlite3`, `zod`,
`p-queue`, `eventemitter3`, `pino` (+ `pino-pretty` dev), `fastify`,
`@fastify/websocket`, `@fastify/static`. UI test dep to add in WP7:
`@playwright/test`.

---

## 4. factory2 target contract

Must have (P0):

- [x] Lanes: register/remove repo, branch + TODO files.
- [x] Persistent session: continue is the default; fresh/fork available.
- [x] Queue: plan task (plan path) or prompt task (preset/custom), one queue
  per lane.
- [x] Run: spawn, stream text live, capture session, save output, events.
- [ ] **Stop** (WP1): stop the active run (process group), mark stopped; retry
  a failed task (retry ✅).
- [ ] **Timeouts** (WP2): total ✅ + first-output/stall budgets; message
  includes duration, last activity age and output tail; post-stop grace (✅ stop
  grace in adapter, keep).
- [ ] **Models** (WP3): per-project model preference, global default Ultra,
  fallback when a provider/model is cooling down or stalled.
- [ ] **Auth** (WP4): loopback default or `FACTORY_TOKEN`; no open control
  plane on LAN.
- [x] Recovery: kill/restart heals stale runs; queued tasks resume; config
  normalized. WP5 adds the test.
- [ ] **Logs** (WP5): JSONL events + run output; bounded retention.

Not in the wrapper: plan parsing/checkbox completion, commit gates, review and
verification pipelines, interventions, handoff generators.

**When to start factory3:** only if factory2 needs a different execution model
(e.g. parallel lanes, agents as first-class objects, multi-user) or its UI cannot
be evolved cleanly. factory3 must be a thin shell over the same `core`, never a
fork. Extract first; do not copy code.

---

## 5. UI/UX contract (the interface the human already uses)

- **Primary flow:** lane → pick plan → pick prompt preset → edit text → Queue →
  live output. No settings wall before this.
- **Lane header:** project name, repo path, branch, running state, session id,
  model. One stop button when running.
- **Prompt area:** preset dropdown (the doc prompts), plan chips from detected
  TODO files, `{{plan}}` auto-filled, freeform textarea, Queue prompt.
- **Queue:** task rows with kind, status, dispatch, runs, retry/remove; show the
  active run and its output without opening a modal.
- **Output:** live stream, auto-scroll, readable monospace, sticky status header.
- **Progressive disclosure:** advanced controls (model override, timeout,
  dispatch, session reset, raw events, activity) live behind Details.
- **States:** empty, waiting, running, done, failed, stopped; every failure shows
  the reason and the next action; no dead ends.
- **Visual:** clean light/dark; compact; readable; mobile-safe; keyboard access.
- **Validation:** Playwright smoke flows + screenshots on the toy project with
  the fake adapter; inspect before manual review. No UI change is "done" until
  the critical flow is screenshot-checked.

**Existing dashboard (`factory2/apps/dashboard/app.js`):** lane list + register,
preset dropdown, plan chips, dispatch select, queue with retry/remove, live
output panel, activity/events view, model badge, branch badge.
**Missing for the contract (WP1/WP7):** Stop button, sticky run status with
last-activity age, error reason + next action, Details section for advanced
controls, Playwright flows + screenshots.

---

## 6. Work packages (remaining work, in order)

### WP1 — Stop control + stop-linger  *(Phase 1, P0)*

Change:
- `store.ts`: add `'stopped'` to task/run status unions (or map to `failed`
  with `error='stopped'` if schema-stable is preferred).
- `runner.ts`: keep `runningChild`/`runningRunId`/`runningTaskId` (exists) and
  export `stopActive()`: mark stopped, emit `run.stopped`/`task.stopped`, kill
  group SIGTERM → 2 s → SIGKILL (execa `forceKillAfterDelay`), clear state.
- `handlers.ts`: `task.stop` (no id = active run).
- `app.js`: Stop button in lane header when running.

Pass: L1 test — queue `sleep` path, wait `running`+`pid`, call `task.stop`,
task status `stopped` (or failed/stopped error), process gone within 5 s; plus
linger variant (fake ignores SIGTERM) dies by SIGKILL. `npm test` green.

### WP2 — First-output and stall budgets  *(Phase 1, P0)*

Change (`adapter.ts`): one activity watchdog per run:
- `firstOutputTimer`: from spawn to first stdout/stderr byte; on fire → timeout
  message `first-output timeout after Ns; no output`.
- `stallTimer`: reset on every stdout/stderr chunk; on fire → `stall timeout
  after Ns — last activity Xs ago; last output: …`.
- Both call SIGTERM then SIGKILL (execa `forceKillAfterDelay`), settle result.
- Use `config.firstOutputTimeoutMs` (120 s) and `config.stallTimeoutMs` (300 s).

Pass: L1 tests — silent child (no output), stalled child (one line then quiet),
fast child (no false timeout); each error text matches the config budget.

### WP3 — Per-project model + fallback  *(Phase 1, P0)*

Change:
- `config.ts`: `fallbackModels: string[]` (env `FACTORY_FALLBACK_MODELS`,
  comma-separated), `cooldownMs` (default 120_000).
- `runner.ts`: model = `project.model ?? config.model`; on failure/timeout
  (not on stop), walk fallbacks once; skip cooling models; record
  `run.fallback {from,to,reason}`; mark failed model cooling until now+cooldownMs.
- `handlers.ts`: `project.setModel {id, model}`; expose `project.model` in
  snapshot (already in row).
- `adapter.ts`: accept model param instead of reading `config.model` only.

Pass: L1 — primary fails, fallback succeeds (output contains `hello`), event
`run.fallback` exists; next task skips primary while cooling; per-project model
used in argv (`--model`).

### WP4 — Auth wiring  *(Phase 1, P0)*

Change:
- `main.ts`/Fastify: bind `127.0.0.1` by default; when `FACTORY_TOKEN` set (or
  `HOST` non-loopback), require token: WS `?token=` or first WS message
  `{method:'auth', params:{token}}`; HTTP `x-factory-token`. Reject and close.
- Use `safety.ts` `validateAuth`.
- Keep `gitShim` unused (agent owns git; no push/clean/reset from wrapper).

Pass: L1 — no token configured → connect OK; token configured → connect without
token rejected; with token OK.

### WP5 — Recovery test + JSONL log file  *(Phase 1, P0)*

Change:
- Test: seed/mutate DB with a `running` run + `running` task (stale pid), start
  server, assert run→failed `interrupted by restart`, task→pending, resumed and
  finishes. Add kill -9/restart test with fake.
- `logger.ts`: optional JSONL file sink (`FACTORY_LOG_FILE`, default
  `data/factory2.jsonl`), size-capped/rotated; events also in DB (bounded).
- Run output already capped by `maxOutput`.

Pass: restart test green; log file exists and stays bounded after many events.

### WP6 — Fault matrix, one table-driven suite  *(Phase 1, P0)*

Change:
- Extend the test fake CLI (`tests/fake.ts` exported string or existing FAKE) via
  `FAKE_MODE`: `ok`, `silent`, `stall`, `flood`, `fail`, `rate-limit`,
  `slow-first`, `linger`, `no-commit`. One test file `tests/faults.test.ts`
  iterates a table: mode → expected status, error substring, fallback used.
- Cases: silent timeout, active timeout, stop-linger, kill -9/restart, rate
  limit, cooldown/model fallback; non-wrapper cases assert pass-through:
  missing commit (wrapper reports done), dirty tree (wrapper does not revert),
  config drift (env merged via zod).

Pass: full table green in < 60 s; no unexplained timeout; deterministic (no
sleep-based races beyond fixed small waits).

### WP7 — UI/UX  *(Phase 2)*

Change (`apps/dashboard/app.js` + `style.css`):
- Stop button (WP1), sticky status header with phase, started, last activity
  age, session, model.
- Error block: reason + suggested next action (Retry / New session / Check
  model).
- `<details>` block: model override, session reset, raw events, timeouts.
- Light/dark tokens, keyboard access (`:focus-visible`), narrow-screen layout.
- `@playwright/test` (dev dep): `factory2/tests/ui.spec.ts` + `playwright.config.ts`
  using fake CLI + toy lane. Flows: register lane, preset→prompt fill, queue,
  live stream, retry, stop, reload-persists. Store screenshots in
  `factory2/tests/screenshots/`.

Pass: `npm run test:ui` green; screenshots reviewed before manual use.

### WP8 — Toy real-run acceptance  *(Phase 3)*

Change:
- Script `factory2/scripts/accept-toy.mjs` (`npm run lab:accept`): `lab:new` →
  register → queue `continue-plan` preset for `TODO1.md` with fast model →
  wait done → assert commit exists, plan checked, session stored → queue
  follow-up (`TODO2.md`) → same session id.
- Run one fast model, one Ultra with first-output budget. Then one disposable
  `git worktree` of SpaceGraphJS (human-reviewed canary).
- Not part of `npm test` (needs real CLI/network); exits nonzero on failure.

Pass: two clean toy runs; one worktree run; metrics recorded (first-output
latency, duration, commits, retries, failures).

### WP9 — Phase 4 (only if triggered)

Shared core intact; factory3 as thin shell; no fork.

---

## 7. Testing & experiments

Test ladder (same as `factory/METHODOLOGY.md`):

- **L0** unit (presets, config, store, timeout formatting).
- **L1** fake CLI + real store/runner + temp repo (all failure knobs). **This
  is the main gate: runs in `npm test`.**
- **L2** raw JSONL replay fixtures (only if adapter parsing regresses).
- **L3** toy project with real CLI (fast model) — WP8 script.
- **L4** disposable real-repo worktree/clone (Ultra, watched, budgeted).
- **L5** canary on the live lane (human reviews diff/commit).

Efficiency: L0–L2 are one vitest suite with the fake CLI; do not add a second
harness. Use `p-queue` concurrency 1; keep fake CLI cases to single-line output.
UI checks: Playwright (lane register, preset fill, queue, live stream, retry,
stop, reload); screenshots reviewed before manual use.

Experiments: feature flags/env in one variant first; measure; promote to core
when proven; retire or keep as a variation. Never fork for an experiment.

---

## 8. Phases

- **Phase 0 — Toy lab + core extraction.** ✅ Done (10/10 tests).
- **Phase 1 — factory2 P0 feature set.** WP1–WP6. **Exit:** fault matrix and
  fake/toy tests green; no unexplained timeout.
- **Phase 2 — UI/UX.** WP7. **Exit:** automated UI checks + screenshot review
  pass.
- **Phase 3 — Toy real-run acceptance.** WP8. **Exit:** two clean toy runs,
  then one disposable SpaceGraphJS worktree run.
- **Phase 4 — Variations / factory3 only if triggered.** Shared core intact;
  no fork.

---

## 9. Definition of done

- Toy project acceptance passes with the real CLI (fast model and Ultra).
- Fault matrix passes deterministically: silent timeout, active timeout,
  stop-linger, kill -9/restart, rate limit, cooldown, missing commit (agent
  responsibility), dirty tree, config drift, model fallback.
- Playwright UI flows and screenshots pass before manual review.
- One disposable real-repo worktree run passes; one human-reviewed canary.
- Metrics recorded: first-output latency, duration, commits, timeout reasons,
  retries, failures.

---

## 10. Resume checklist (fresh session)

```bash
cd /home/me/bizagent/factory2
npm test                      # expect 10/10
git -C /home/me/bizagent status --short   # expect clean
# Start WP1: add 'stopped' status, stopActive(), task.stop, Stop button
```

Keep `npm test` at 10/10 or more after each WP. Commit per WP with
`factory2: WPn — <scope>`.
