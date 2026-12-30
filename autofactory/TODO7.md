# TODO7.md — Autofactory: Acceptance + Dashboard Models (self-host round)

**Status:** follow-up to `TODO6.md`; first plan to be run by autofactory itself.
**Date:** 2026-12-30
**Target:** `autofactory/` (factory3).

---

## 1. Why this exists

Found by manual verification after TODO6 (147 tests were green):

- **CLI `objective --probe verify` can never pass.** The CLI creates acceptance
  `{probe, op:"pass", target:true}`. `evaluation.ts` `scalarOf` returns the
  numeric `exitCode` (0) for command probes, and `compare("pass", 0, true)`
  is false. `plan.progress` works only because its output has a boolean
  `complete`. A green `verify` probe is scored as failed.
- **Dashboard has no Models view.** M4.1 asked for a Models page (enabled,
  priority, quality, price, cooldown); the page has projects, objective,
  activity only. Objective detail also lacks model/session/plan progress.
- **No integration test for a named probe through the plan loop.** The two
  probe bugs fixed in commit `4cb913c` slipped through because only
  `plan.progress` was exercised end-to-end.

---

## 2. Slices (one verified commit each)

- [x] **H1 — Acceptance `pass` works for command probes.**
  - `probes.ts`: include `passed: boolean` in the command-probe
    `Observation.output` (add to the existing exitCode/signal/stdout/stderr/
    durationMs object; `plan.progress` may include `passed: complete`).
  - `evaluation.ts`: choose the value by operator — for `pass`, use a boolean
    `passed`/`complete`, or `exitCode === 0` when only `exitCode` exists; for
    `==`/`!=`/`>`/`<`/`contains` keep the current scalar (exitCode preferred).
  - Tests: a probe observation with `{passed: true, exitCode: 0}` satisfies
    both `{op:"pass", target:true}` and `{op:"==", target:0}`; a failed probe
    satisfies neither; `plan.progress` acceptance still works.

- [x] **H2 — Dashboard Models view + objective metadata.**
  - `dashboard.html`: add a Models nav/view loaded via the `model.list` RPC
    (show identifier, enabled, priority, quality, price, cooldown); show the
    objective's model and session on the objective detail, and plan progress
    (done/total/next) if available.
  - Keep it vanilla HTML/JS, no new dependency.
  - Tests: server RPC `model.list` returns `models.json` entries (write a
    temp models.json in the test); dashboard HTML contains the Models view
    hooks.

- [x] **H3 — Integration test: `continue-plan-loop` with named `verify` probe.**
  - Create a temp repo with `package.json` scripts `{ "verify": "node
    verify.mjs" }`, a `verify.mjs` that checks a file/exit code, and a one-item
    `TODO.md`.
  - Use the fake-opencode `--tick-plan` to tick the plan; run
    `continuePlanLoop` with `probe: "verify"` and acceptance
    `{probe:"verify", op:"pass", target:true}` → objective `achieved`,
    observation output has `passed: true`, report written.
  - Failing verify script → objective `failed`.
