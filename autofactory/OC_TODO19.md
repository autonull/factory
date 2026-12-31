# OC_TODO19.md — OpenCode handoff: loop hygiene and model guardrails

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-31.

> `OC_TODO19.md` is briefing/context, not a factory plan. `TODO19.md` is the
> short executable checkbox plan consumed by `continue-plan-loop`. Tick slices
> there as verified.

## 1. Mission

Reduce avoidable decision noise, prevent duplicate plan loops, stop plan loops
that stagnate, and warn on mistyped model ids — improvements exposed by the
TODO18/TODO18b self-host runs.

## 2. Lessons from the self-host process (evidence)

1. **Decision noise from slot waits.** TODO18b's `decisions.jsonl` contains
   entries like `model slot wait: acquired slot for ... after 1ms`. In
   `models.ts` `releaseModelSlot` records a `retry` decision whenever
   `waitMs > 0`; `planloop.ts` and `flow.ts` also record decisions for waits
   >100ms, so even meaningful waits can duplicate and trivial waits clutter
   the trajectory/UI.
2. **Duplicate plan loops are possible via new objective ids.** We repeatedly
   created `todo16`/`todo16b` and `todo18`/`todo18b` against the same plan
   file. Nothing stops two non-terminal objectives in one project from
   targeting the same `planPath`, which could race checkbox edits/commits.
   factory2 TODO3 post-review hardening already added a duplicate-plan-task
   guard; port the idea to `task.add`.
3. **Max iterations is the only stop guard.** TODO18b took ~52 minutes / 46M
   tokens for 4 slices; a plan loop with unchanged checkbox progress could
   spin until `maxIterations`. Add a stagnation guard (factory2 TODO3 3.3/3.4
   loop-budget visibility).
4. **Model ids fail only at run time.** factory2 TODO3 2.2 added non-blocking
   add-model validation; autofactory has `model.fetch`/`model.sync` but
   `model.add`/dashboard do not warn about unknown ids.

## 3. Relevant factory2 TODO3 ideas → TODO19 slices

- Post-review hardening (duplicate plan tasks) → **M2**.
- Phase 3.3/3.4 loop budgets / retry visibility → **M3**.
- Phase 2.2 add-model validation → **M4**.
- Phase 4.3 gap markers in live output, Phase 0.2 controlled provider
  experiment, Phase 1c `opencode serve` invocation mode, Chinese rate-limit
  classification, and factory2 dashboard CSS/scheduler/sqlite remain deferred
  or out of scope for autofactory (provider fallback already routes around
  failed models).

## 4. Current state (facts)

- `pnpm verify` green: 38 files / 335 tests after TODO18b.
- `packages/core/src/models.ts`: slot pool (`acquireModelSlot`,
  `releaseModelSlot`) records a decision on any `waitMs > 0`.
- `packages/core/src/planloop.ts` / `flow.ts`: record slot-wait/fallback
  decisions with a 100ms threshold.
- `packages/core/src/server.ts` `task.add` rejects existing objective ids only.
- `packages/core/src/planloop.ts` loops up to `maxIterations`; `parsePlanProgress`
  gives `done`/`total`.
- `packages/core/src/server.ts` has `model.add`, `model.fetch`, `model.sync`;
  `fetchOpencodeModels` lists opencode ids.
- `data/models.json`: #1 Ultra, #2 Super; no `contextWindow` set (preflight
  warns).

## 5. Scope → slices

- **M1** (`models.ts`, `planloop.ts`, `flow.ts`, tests): remove/raise slot-wait
  decision threshold so trivial waits (e.g. 1ms) never append decisions and
  each meaningful wait/fallback yields at most one decision.
- **M2** (`server.ts`, `dashboard.html` if needed, tests): in `task.add`, look
  for non-terminal objectives (`draft`, `active`, `blocked`, `awaiting`) in the
  same project with the same normalized `planPath`; reject with an actionable
  message unless `allowDuplicatePlan === true`. Add tests for same/different
  plan paths and override.
- **M3** (`planloop.ts`, tests): track progress `done` across iterations; after
  N consecutive iterations with no increase (option/env
  `AUTOFACTORY_STAGNATION_LIMIT`, default 3), stop with `failed` and record an
  `escalate`/`degrade` decision including done/total and last verify/probe
  result. Do not trigger when plan is complete.
- **M4** (`server.ts`, `dashboard.html`, CLI if straightforward, tests): add
  `model.validate` RPC using `fetchOpencodeModels` returning
  `{ id, known, matches }`; Models add flow validates (non-blocking toast or
  warning) when the list is available; tests with fake/explicit binary or
  mocked list.
- **M5** (`README.md`, `OC_TODO19.md`, tests): document all new behavior and
  record outcome; final clean-shell `pnpm verify`.

## 6. Commands

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory models
unset AUTOFACTORY_MODEL
pnpm factory objective autofactory todo19 "TODO19 loop hygiene and model guardrails" --plan TODO19.md --probe verify --max-iterations 8
pnpm factory run autofactory todo19
```

## 7. Non-goals

- No new frontend framework/dependencies; additive RPC/schema changes only.
- No change to project-lane/model-slot concurrency semantics.
- No external communication/pushes; stay inside `autofactory/`.
