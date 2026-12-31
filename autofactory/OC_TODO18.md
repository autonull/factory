# OC_TODO18.md — OpenCode handoff: per-project lanes and model concurrency

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-31.

> `OC_TODO18.md` is briefing/context, not a factory plan. `TODO18.md` is the
> short executable checkbox plan consumed by `continue-plan-loop`. Tick slices
> there as verified.

## 1. Mission

Let each project progress independently (its own inbox/queue) while keeping a
project serial internally. Concurrency across projects is limited by shared
model capacity: if the model pool has only one usable, uncontended slot, two
projects are effectively serial without losing queue position.

## 2. Current state (facts)

- `pnpm verify` green: 38 files / 311 tests after TODO17.
- `packages/core/src/runner.ts` is one global serial FIFO: `queue: QueuedObjective[]`,
  single `current`, one `start()` loop awaiting `runObjective`; `runner.status`
  returns `{running, current, queue}`.
- `packages/core/src/server.ts` calls `runner.enqueue/cancel/start/stop` and
  serves `runner.status`.
- `packages/core/src/planloop.ts` and `flow.ts` call `runOpencode` directly;
  model selection is per run via `loadModels` / `resolveUsableModel` /
  `selectModel`, with no notion of slots or concurrency limits.
- `packages/core/src/types.ts` `ModelProfileSchema` has `id`, `provider`,
  `quality`, `price`, `enabled`, `priority`, `contextWindow`, `cooldownUntil`.
- Dashboard runner header renders `runner.status`; Models view lists profiles.
- `data/models.json`: #1 Ultra, #2 Super (priority 0/1, enabled).

## 3. Scope → slices

- **L1 per-project runner lanes** (`runner.ts`, `tests/runner.test.ts`):
  - Replace the single global queue/current with per-project lanes
    (`Map<pid, {queue, current}>`); a project runs at most one objective at a
    time, different projects start concurrently.
  - `start()` schedules any project lane that is idle and has work; waits while
    lanes run; `stop()` aborts all lanes and still resolves `waitForStop()`;
    `cancel(pid, oid)` only affects that objective/lane; retries re-enqueue in
    the same lane; `recover()` restores all lanes.
  - Keep `enqueue`, `cancel`, `stop`, `getCurrent`, `getQueue`, `isRunning`,
    `waitForStop`, `heal`, `recover` backward compatible. `getCurrent()` can
    return one active objective (e.g. first lane current) for legacy callers;
    add `getLanes()` returning `{pid, current, queue}[]`.
  - Tests: two projects run concurrently (use fake opencode fixture with slow
    timing or a blocking script); two objectives in one project remain serial;
    cancelling one lane leaves the other running; recovery fills each lane.
- **L2 model concurrency slots** (`models.ts`/new flat module, `planloop.ts`,
  `flow.ts`, tests):
  - Add optional `maxConcurrency` (positive int; default 1) to
    `ModelProfileSchema`.
  - Add a shared slot pool keyed by store data root so all project lanes in a
    process share capacity. Acquire a slot for the chosen model around each
    `runOpencode` call and always release in `finally` (success/error/abort/
    timeout).
  - Slot-aware routing: prefer the configured/preferred usable model if it has
    free capacity; otherwise fall back to the next enabled, non-cooling model
    with a free slot; if all usable models are saturated, wait in FIFO order
    until a slot frees (abortable). Keep existing priority/routing/cooldown
    behavior when slots are available. Record a decision when routing around a
    saturated preferred model; avoid spammy decisions while merely waiting.
  - Fail cleanly if no usable model exists (existing actionable error).
  - Tests: two objectives in different projects with one model and
    `maxConcurrency: 1` do not overlap LM execution; with `maxConcurrency: 2`
    (or two models each capacity 1) they overlap; slots release on failure;
    same-project serial order remains.
- **L3 dashboard/status visibility** (`server.ts`, `dashboard.html`, tests):
  - `runner.status` returns `lanes` (per-project current/queue) in addition to
    legacy `current`/`queue`; header/status shows per-lane state (e.g.
    `runner: online · lanes P1: current/queued · ...`).
  - Models view/LIST shows each profile's `maxConcurrency` (default 1) and
    model list JSON preserves it; update model add/update RPC to accept
    `maxConcurrency` (additive) if straightforward.
  - UI marker tests updated; keep existing tests green.
- **L4 CLI/docs/verification** (`main.ts`, `README.md`, `OC_TODO18.md`):
  - `pnpm factory models` prints a `maxConcurrency` column (and docs example
    showing `maxConcurrency` in `models.json`).
  - Document: per-project lanes are concurrent; same project is serial;
    effective parallelism is bounded by total model slots; add a decision
    example. Record outcome/verification in `OC_TODO18.md`.
  - Final clean-shell `pnpm verify` (no `AUTOFACTORY_MODEL` env).

## 4. Commands

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory models
unset AUTOFACTORY_MODEL
pnpm factory objective autofactory todo18 "TODO18 project lanes and model concurrency" --plan TODO18.md --probe verify --max-iterations 8
pnpm factory run autofactory todo18
```

## 5. Non-goals

- No multi-objective parallelism inside one project.
- No cross-process distributed slot coordination (single server/CLI process).
- No new dependencies; additive schema/RPC changes only.
- No external communication/pushes; stay inside `autofactory/`.

## 6. Outcome / Verification

**L1 per-project runner lanes:** ✅ Complete. `runner.ts` uses `Map<pid, {queue, current}>`; legacy APIs preserved; tests pass.

**L2 model concurrency slots:** ✅ Complete. `maxConcurrency` in `ModelProfileSchema`; slot pool in `models.ts`; integrated in `planloop.ts` and `flow.ts`; decisions recorded for saturation waits.

**L3 dashboard and model visibility:** ✅ Complete. `runner.status` returns `lanes`; `model.slotStatus` RPC; dashboard shows per-lane state and model `maxConcurrency`/slot usage.

**L4 CLI and docs:** ✅ Complete. `pnpm factory models` prints `maxConcurrency` column; `--max-concurrency <id>:<n>` flag; README documents concurrency semantics and config examples.

**L5 watchdog defaults:** ✅ Complete. Removed `Math.max(..., overall timeout)` clamp; first-output default 120s, stall default 900s; env overrides direct; tests for early stall detection.

**L6 context-window readiness:** ✅ Complete. Preflight warns when enabled models lack `contextWindow` (fresh-switch inert); CLI shows `contextWindow` column; `--context-window <id>:<n>` setter added; tests cover both.

**L7 model health visibility:** ✅ Complete. `model.health` RPC aggregates successes/failures/tokens/seconds/last error/last-at across all project runs; dashboard Models view shows health line per model; server test verifies aggregation.

**L8 integration replay and docs:** ✅ Complete. Three integration tests in `tests/ui.test.ts` covering real-shaped token usage (--step-finish), stall watchdog retry (proven pattern from opencode.test.ts), and failed-run session safety (provider error rejects session); OC_TODO18.md updated with outcome.

**Final verification:** `pnpm verify` green (clean shell, no `AUTOFACTORY_MODEL`).

## 7. Lessons and additional work (follow-up, 2026-12-31)

What the TODO18 run taught us:

1. ~~**Watchdog defaults are currently inert.** In `opencode.ts`,
   `DEFAULT_FIRST_OUTPUT_TIMEOUT_MS` and `DEFAULT_STALL_TIMEOUT_MS` use
   `Math.max(configured-or-default, DEFAULT_TIMEOUT_MS)`. With the default
   30-minute overall timeout, both default to 30 minutes — identical to the
   overall timeout, so stalls are not detected early unless env overrides are
   set. Fix defaults to ~120s first-output and ~900s stall, independent of the
   overall timeout (factory2 TODO3 Phase 1a/1d guidance).~~ **FIXED in L5.**
2. ~~**Token accounting now works but context switching is still inert without
   `contextWindow`.** TODO18 confirms real runs record ~37M tokens, but model
   profiles have no `contextWindow`, so the 30% fresh-switch check never fires.
   Surface missing context windows in preflight/Models and CLI.~~ **FIXED in L6.**
3. ~~**Model health is not visible.** With model fallback and concurrency slots,
   operators need per-model success/failure counts, last error, tokens, and
   time. LM step output currently omits the model id, so aggregate health from
   runs/usage and show it in Models.~~ **FIXED in L7.**
4. ~~**Integration coverage for the combined resilience path is thin.** We have
   unit tests for T1–T3, but not one replay test combining token usage, stall
   watchdog retry, and session safety.~~ **FIXED in L8.**

Remaining `factory2/TODO3.md` ideas mapping:
- Phase 1a/1d (patience defaults, watchdog fairness) → **L5** ✅ Done.
- Phase 2.4 (fresh-switch/context-window accuracy) → **L6** ✅ Done.
- Phase 2.5 (model health in Models rows) → **L7** ✅ Done.
- Phase 5.1/5.2 (unit/integration replay) → **L8** ✅ Done.
- Phase 0.2 controlled provider comparison and Phase 1c `opencode serve` mode
  remain deferred (network/manual and evidence-gated). Phase 2.2 add-model
  validation remains a candidate if typos become a problem; dashboard CSS and
  factory2 scheduler/sqlite logic remain out of scope for autofactory.

**All factory2 TODO3 phases mapped to TODO18 slices are complete.** The autofactory now has the core resilience infrastructure from factory2 TODO3 implemented and tested.
