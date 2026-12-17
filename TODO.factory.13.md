# Software Factory — Plan v15: Thin Wrapper, Toy Lab, Shared Core, UI/UX

**Date:** 2026-12-17
**Supersedes:** `TODO.factory.12.md` (v14)
**Basis:** manual OpenCode TUI workflow (prompt doc) + factory2 + factory1 lessons

**Goal:** A thin, reliable wrapper around OpenCode sessions that mirrors the manual
TUI workflow, developed and validated on a toy project with automated UI checks
before the human ever tries a broken UI.

---

## 1. Direction (decided)

- The manual workflow is the spec: one OpenCode session per repo, paste a prompt
  (plan continuation, refactor, profile, revise plan, UI/UX audit), watch the
  output, follow up in the same session. The agent updates the plan and commits.
- `factory1` was overengineered: gates, plan parsing, commit enforcement,
  review/verification pipelines, interventions. Drop those from the wrapper.
- `factory2` is the current thin wrapper. This plan defines what it must become
  so it is not underengineered.
- **Shared core:** runner, store, OpenCode adapter, prompt presets and git info
  live in one package. Variants (factory2, optional factory3) are thin shells
  over that core. No forks unless proven necessary.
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

| Module | Responsibility |
|--------|----------------|
| `config.ts` | port, model default (Ultra), timeout, first-output/stall budget, output cap |
| `store.ts` | SQLite schema v1: projects, tasks, runs, events, sessions; recover on start |
| `adapter.ts` | `opencode run --format json`; session id, usage, text stream, timeout diagnostics, stop-finish grace, process-group kill |
| `presets.ts` | the prompt doc templates (`{{plan}}` substitution) |
| `runner.ts` | one run per lane; queue/tick; continue/fresh/fork; stop; retry; timeout/stall failure; model fallback |
| `git.ts` | branch, TODO files, status, commit summary; no destructive commands |
| `safety.ts` | optional git shim (no push/clean/reset), token/loopback auth, log caps |

Rules:

- Core has no UI or variant-specific code.
- Core exports a narrow API (`createFactory({ store, adapter, config })`), so a
  variant can swap the adapter (fake, replay, real) and the UI.
- Variants may add features, but any feature that both need moves to core.
- Migrations are versioned; effective config defaults are always merged.

**Shared by all variants:** prompt presets, session lifecycle, store/events,
timeout/stall diagnostics, model routing, git safety.

---

## 4. factory2 target contract

Must have (P0):

- Lanes: register/remove repo, branch + TODO files + session/current model.
- Persistent session: continue is the default; fresh/fork available.
- Queue: plan task (plan path) or prompt task (preset/custom), one queue per lane.
- Run: spawn, stream text live, capture session/usage, save output, events.
- Stop: stop the active run (process group), mark stopped; retry a failed task.
- Timeouts: total + first-output/stall budgets; message includes duration, last
  activity age and output tail; post-stop grace settles completed.
- Models: per-project model preference, global default Ultra, fallback when a
  provider/model is cooling down or stalled.
- Auth: loopback default or `FACTORY_TOKEN`; no open control plane on LAN.
- Recovery: kill/restart heals stale runs; queued tasks resume; config normalized.
- Logs: JSONL events + run output; bounded retention.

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
- **Validation:** Playwright smoke flows + screenshots on the toy project with the
  fake adapter; inspect before manual review. No UI change is "done" until the
  critical flow is screenshot-checked.

---

## 6. Testing & experiments

Test ladder (same as `factory/METHODOLOGY.md`):

- **L0** unit (presets, config, store, timeout formatting)
- **L1** fake CLI + real store/runner + temp repo (all failure knobs)
- **L2** raw JSONL replay fixtures
- **L3** toy project with real CLI (fast model)
- **L4** disposable real-repo worktree/clone (Ultra, watched, budgeted)
- **L5** canary on the live lane (human reviews diff/commit)

UI checks: Playwright (lane register, preset fill, queue, live stream, retry,
stop, reload); screenshots reviewed before manual use.

Experiments: feature flags/env in one variant first; measure; promote to core
when proven; retire or keep as a variation. Never fork for an experiment.

---

## 7. Phases

- **Phase 0 — Toy lab + core extraction.** Create the toy project + `lab:new`;
  extract store/adapter/runner/presets from factory2 into `packages/core`;
  existing 10 tests still pass; add toy acceptance script. **Exit:** core API and
  toy run working with the fake adapter; no live repo touched.
- **Phase 1 — factory2 P0 feature set.** Stop, first-output/stall budget, model
  fallback, per-project model, auth, recovery, config merge, logs. **Exit:**
  fake/toy tests cover the fault matrix; no unexplained timeout.
- **Phase 2 — UI/UX.** Preset dropdown, progressive disclosure, stuck/running
  status with last activity, error actions, Playwright flows + screenshots.
  **Exit:** automated UI checks + screenshot review pass.
- **Phase 3 — Toy real-run acceptance.** Fast model then Ultra on the toy;
  follow-up prompt in the same session; commit lands; plan updated.
  **Exit:** two clean toy runs, then one disposable SpaceGraphJS worktree run.
- **Phase 4 — Variations / factory3 only if triggered.** Shared core intact;
  no fork.

---

## 8. Definition of done

- Toy project acceptance passes with the real CLI (fast model and Ultra).
- Fault matrix passes deterministically: silent timeout, active timeout,
  stop-linger, kill -9/restart, rate limit, cooldown, missing commit (agent
  responsibility), dirty tree, config drift, model fallback.
- Playwright UI flows and screenshots pass before manual review.
- One disposable real-repo worktree run passes; one human-reviewed canary.
- Metrics recorded: first-output latency, duration, commits, timeout reasons,
  retries, failures.
