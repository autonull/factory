# TODO5.md — Autofactory: Working System

**Status:** active plan. **TODO5 supersedes TODO4 for building.**
**Date:** 2026-12-29
**Target:** `autofactory/` (factory3).
TODO4 remains the full-vision reference. Do not extend it. Do not add rows to
its decision table. Build only what is below.

---

## 1. What TODO4 got wrong

- The plan grew to 936 lines / 37 open decisions before the core loop worked.
- Forward simulation added decisions faster than code was written.
- Phases 0–1 shipped the deterministic shell; the differentiator — the **LM
  ingredient** — never started.
- Detail for future features (dashboard, dials, contract locks, gate modes)
  crowded out shipping.
- Plan-vs-code drift: the plan described fields and behaviours the code never
  had.
- "Open decisions" piled up instead of being decided.

**Therefore, for TODO5:**
1. This plan stays short. If it needs more, it is wrong.
2. No deferred-decision table. Decide now or pick a default inline.
3. Build order = risk order: validate the riskiest unknown first.
4. Done = a concrete command produces a concrete result.
5. Update the plan from the code, never the other way around.

---

## 2. The one thing we are building

A CLI that takes a repo and an objective, runs an LM to make the repo pass the
objective's check, verifies with a probe, and writes a report.

```
autofactory init <repo>                                   # register project
autofactory objective <proj> <id> "<statement>" --probe typecheck
autofactory run <proj> <id>                               # probe -> lm loop -> gate -> report
autofactory status <proj> <id>                            # status + report path
```

That is the whole system. Everything else is later.

### The core loop (`fix-to-green`, built-in flow)

1. **probe** baseline check (typecheck / test) → record `Observation`
2. **lm** step → render prompt with objective + failing output + repo context,
   call opencode, let the agent edit files
3. **probe** after
4. **loop** (bounded, `maxIterations`): repeat 2–3 until the check passes
5. **gate** pass? → emit report; else fail with last probe output

No-LM mode stays first-class: with no model configured, `run` does the
deterministic probe and reports; it does not error.

---

## 3. Done definition (v1)

On a toy repo with one failing test:

- `autofactory init toy` succeeds and writes `data/projects/toy/project.json`.
- `autofactory objective toy fix-it "Make the test pass" --probe test` writes
  the objective.
- `autofactory run toy fix-it` invokes opencode via the adapter, the agent
  edits the repo, the test passes, `report.md` is written, exits 0.
- Running again on an already-passing repo short-circuits after the probe
  (no LM call).
- With no model configured, `run` still does probe + report, no LM call.
- `autofactory status toy fix-it` prints status and the report path.

A test with a fake-opencode covers the whole loop without a real model.

---

## 4. Build order (thin slices, risk first)

- [ ] **S1 — opencode adapter spike.** Prove we can call the LM CLI and get
  structured output back. This is the riskiest unknown; do it first.
  - Discover the real interface: check `which opencode`, `opencode --help`,
    `opencode run --help`.
  - Adapter: spawn, capture output, timeout, kill, extract text + token usage,
    classify errors (transient vs coding).
  - Deliverable: `packages/core/src/opencode.ts` + a test against a fake
    binary on PATH. No flow-engine changes yet.

- [ ] **S2 — `lm` step.** Add `lm` to the step types and handler. Render a
  prompt from objective + failed probe output; call adapter; write the reply
  into the step run. Store provenance (model, duration, tokens if available).
  - No prompt-template catalogue yet; one inline template.
  - Deliverable: unit test with fake adapter.

- [ ] **S3 — `loop` step.** Bounded loop over a step block until a probe
  passes or `maxIterations` is hit. Reuse step-run checkpointing.
  - Deliverable: test where the fake LM "fixes" the repo on iteration 2.

- [ ] **S4 — `fix-to-green` flow + CLI `run`.** Wire probe → loop(lm → probe)
  → gate → report as a built-in flow. `run` selects it by default.
  - Verify against the real adapter on a toy repo (S1 validated it).

- [ ] **S5 — `status` command + report.** `status` prints objective status,
  last probe result, report path. Report is markdown with the probe result and
  the loop summary.

- [ ] **S6 — stop here.** Run the done-definition checklist. Then decide what
  is next from evidence, not from a plan.

---

## 5. Decisions (made now; change only if code forces it)

| Area | v1 decision |
|---|---|
| LM runtime | `opencode` CLI v2.7: `opencode run [--format json] [--session <id>] [--fork] [--model <p/m>] [--auto] "<message>"`; sessions per objective. S1 confirms JSON output shape. |
| File layout | flat `packages/core/src/<module>.ts` |
| Validation | zod v4; defaults in constructors (no `.default()` on schemas) |
| Step types v1 | `probe`, `lm`, `gate`, `emit`, `cmd`, `loop` only |
| Not in v1 step types | `git`, `branch`, `subflow`, `human` |
| Human interaction | none in v1 — no waiting gates; CLI only |
| Authorization | keep `authorize()` helper; do not wire into executors yet |
| Control models / dials | none in v1 — one implicit policy |
| Budget | optional wallclock cap at most; token/USD later |
| Persistence | files under `data/`; atomic JSON + JSONL; single process |
| Resume | repeat from last completed step; `emit` overwrites; keep simple |
| Dashboard | none — JSON files, CLI, and a markdown report |
| Tests | vitest; every module has a test that proves it |

---

## 6. Explicitly cut from v1 (do not build yet)

dashboard, dials compilation, proposals, human gates, async gates,
control-model presets, artifact curation, screenshots, video, feedback intake,
trajectory/supervise, branch/worktrees, contract locks, ceilings, startup
recovery, log retention, models catalogue, router, usage accounting beyond a
counter, repo-JSON flow loading.

Revisit a cut item only when a real run shows it is needed.

---

## 7. What carries over from the existing code

Already working in `autofactory/` (keep, do not rewrite):
- `store.ts` — atomic JSON + JSONL store, per-objective logs
- `types.ts` — zod schemas for project/objective/flow/step/observation
- `flow.ts` — linear flow engine with checkpoint/resume (`probe`, `cmd`,
  `gate`, `emit`)
- `flows.ts` — built-in `verify` flow
- CLI `init` / `objective` / `run` / `list` (extend, keep)

Adds needed: `opencode.ts` (S1), `lm` + `loop` handlers (S2–S3),
`fix-to-green` flow (S4), `status` command (S5).

---

## 8. Rules of engagement

- No new plan document; edit this one.
- No decision tables. Decide in the code or in §5.
- A feature is not started until the previous slice's test is green.
- If something is unclear, spike it in ≤ 1 small file, record the answer in
  §5, and move on.
- Ship the loop before polishing anything around it.
