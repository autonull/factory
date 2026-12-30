# TODO5.md — Autofactory: Factory2-Parity Workflow on the Metamodel

**Status:** active plan. **Supersedes TODO4 for building.**
**Date:** 2026-12-29
**Target:** `autofactory/` (factory3). TODO4 stays as full-vision reference;
do not extend it.

---

## 1. Goal

A working system that does **what factory2 does** — register a repo, queue a
plan or prompt, pick a model from a queue, run `opencode run --format json`,
stream the output live, record the run, continue/fork sessions, retry, log
activity, heal after a restart — **but organised around the metamodel**
(Project / Objective / Flow / Step / Policy / Observation / Decision).

factory2 proves the wrapper is the working core (~4.2K TS lines + dashboard).
We are not rebuilding a toy CLI. We are keeping that capability and giving it
the metamodel.

Why the previous swing was wrong: cutting to `probe → lm → report` threw away
everything factory2 already makes work (models, streaming, sessions, retry,
recovery, dashboard). The metamodel should layer onto a working wrapper.

---

## 2. Parity checklist (what factory2 does)

1. Register a repo
2. Queue a **plan** (`TODO12.md`) or **prompt** (free text)
3. Pick the next ready **model** from the ordered queue (enabled, not cooling)
4. Run `opencode run --model <m> --format json <prompt>` in the repo
5. Stream the model's text output live to the browser
6. Record each attempt as a run (`running → done | failed`) with output,
   session id, pid, error, model, duration
7. **Session dispatch** per task: `continue` (default), `fresh`, `fork`
8. Retry a failed task; remove a task
9. **Model queue**: ordered enabled models, per-model cooldown on failure,
   wait when all are cooling / none enabled
10. **Activity**: append-only event log (project → task → run lifecycle)
11. Project info: detected `TODO*.md` files + git branch
12. Kill child on shutdown; heal stale `running` rows on startup

---

## 3. What the metamodel adds over factory2

1. **Acceptance is verified, not trusted.** An objective carries acceptance
   criteria (probes); a flow probes before/after and emits a verified report.
2. **Policy is enforced.** Grants (`repo.write` scope, `cmd.exec` allowlist,
   `git.push` off) are checked by step executors; default deny.
3. **Provenance.** Every run snapshots the effective policy; observations
   carry evidence class and source; decisions are logged.
4. **Adjustable autonomy.** Raising autonomy = changing grants, not editing
   prompts.
5. **Budget.** token/USD/time caps checked before LM steps.

These are the "metamodel shit": they sit on top of the factory2 wrapper
capabilities, not in place of them.

---

## 4. Mapping (factory2 → metamodel)

| factory2 | metamodel |
|---|---|
| repo registration | `Project` |
| task (plan or prompt) | `Objective` (statement + acceptance + budget + policy) |
| plan file / prompt text | `Objective.flowPlan` or built-in flow selection |
| run / attempt | `FlowRun` / `StepRun` |
| opencode session | `lm` step + `session` config (`continue|fresh|fork`) |
| model queue | `models.json` + routing by `thrift` (v1: priority order + cooldown) |
| event log | `events.jsonl` + `observations.jsonl` + `decisions.jsonl` |
| — | `Observation` (probe result + evidence class) |
| — | `Decision` (retry / replan / escalate) |

---

## 5. What carries over from existing `autofactory/` code

Keep, do not rewrite: `store.ts` (atomic JSON + JSONL), `types.ts` (zod
schemas), `flow.ts` (linear engine with checkpoint/resume: probe/cmd/gate/
emit), `flows.ts` (`verify`), `policy.ts` (grants, L0–L5 presets, authorize,
resolvePolicy), CLI `init`/`objective`/`run`/`list`.

Add: `opencode.ts` adapter, `lm` + `loop` handlers, `models.json` + router,
`runner.ts` (single-threaded queue + live events), backend WS API, dashboard,
`authorize()` wired into `cmd`/`lm`, startup recovery.

---

## 6. Build order (thin slices, risk first)

- [ ] **S1 — opencode adapter spike.** Ground the contract in the real CLI.
  - `opencode run --format json --model <m> [-s <session>] [--fork] <prompt>`
    (v2.7: also `--auto`, `--title`, `--archived`, `-f`).
  - Stream JSON lines → parse text deltas + sessionID + usage; timeout,
    kill, exit grace; error classification (transient vs coding).
  - Deliverable: `packages/core/src/opencode.ts` + test against a fake binary.

- [ ] **S2 — `lm` step + sessions.** Add `lm` to step types and handler.
  Render prompt from objective + context; call adapter; session dispatch
  (`continue|fresh|fork`); store provenance (model, session, tokens, duration)
  on the step run. One inline prompt template (`continue-plan`).

- [ ] **S3 — `loop` step + built-in flows.** Bounded loop (`until`,
  `maxIterations`, time/budget cap). Built-in flows: `continue-plan-loop`
  (plan objective → lm loop) and `fix-to-green` (probe → lm loop → probe →
  gate → report). Objective with a plan file maps to `continue-plan-loop`.

- [ ] **S4 — model catalogue + queue.** `models.json` (enabled, priority,
  quality, price, context window); `router.ts` v1 = priority order among
  enabled, not cooling; per-model cooldown on failure; wait when all cooling
  or none enabled; fallback `from`/`to` recorded.

- [ ] **S5 — runner + live events.** Single-threaded queue: pick next
  objective/flow, run, record; append `events.jsonl`; WS stream of run
  events + text output; retry a failed run; remove an objective. Kill child
  on shutdown; heal stale `running` on startup.

- [ ] **S6 — dashboard (minimal parity).** Objectives list (status),
  objective detail (live output, session, model, observations, report),
  Models page (enable/priority/quality/price/cooldown), Activity.
  Preact + htm over Fastify WS (or vanilla if faster).

- [ ] **S7 — enforcement (metamodel).** `authorize()` in `cmd`/`lm`/`git`
  executors; `repo.write` scope via picomatch; `cmd.exec` allowlist;
  `git.push` default off; denial → blocked step + event. Snapshot effective
  policy into `FlowRun.policy`. Budget check before `lm` step.

- [ ] **S8 — close the loop.** Startup recovery test; toy-repo acceptance:
  queue plan → LM edits → probe verifies → report; retry; session continue;
  model cooldown fallback; no-LM verify flow still works.

Ship after each slice; S1–S5 is the working core; S6–S7 make it complete.

---

## 7. Explicitly cut from v1 (build later, not now)

multi-preset control models (`interactive/balanced/flow/overnight`),
dials compilation beyond `thrift`, proposals and human/async gates,
`git`/`branch`/`subflow`/`human` step types, artifact curation /
screenshots / video, feedback intake, trajectory / supervise / worktrees,
contract locks, project ceilings, log retention, flow-authoring UI.

---

## 8. Done definition (v1)

On a repo with a `TODO*.md` plan:

- Register the repo; the dashboard/TODO list shows the plan.
- Queue the plan as an objective → flow run starts → opencode streams live →
  run recorded `done` with session id, model, duration, token usage.
- Session `continue` keeps context on the next plan task; `fork` starts a
  branch; `fresh` resets.
- Model queue: a failed model cools down and the run retries on the next
  ready model; all-cooling waits.
- Retry, remove, activity log, and stale-`running` heal on restart work.
- Probe-based acceptance: a `verify` flow reports green/red with evidence.
- Enforcement: a `cmd` step outside the allowlist is denied and recorded.
- A fake-opencode test covers the whole loop; `tsc --noEmit` clean.

---

## 9. Decisions (made; change only if code forces it)

| Area | v1 decision |
|---|---|
| LM runtime | `opencode run --format json --model <m> [-s <id>] [--fork] <prompt>`, cwd = repo; test `--auto` / permissions in S1 |
| Validation | zod v4; defaults in constructors |
| File layout | flat `packages/core/src/<module>.ts` |
| Persistence | files under `data/`; atomic JSON + JSONL; single writer |
| Step types v1 | `probe`, `lm`, `gate`, `emit`, `cmd`, `loop` |
| Loop v1 | built-in `continue-plan-loop`: lm → plan-progress probe → repeat until done / `maxIterations` (no generic loop DSL) |
| Model routing | priority order + cooldown (other modes later) |
| Model seeding | seed `models.json` from `FACTORY_MODEL`/`FACTORY_FALLBACK_MODELS` (factory2) or `opencode models`; then user edits |
| Plan progress | parse `TODO*.md` checkboxes: done when no unchecked box remains |
| Dashboard | minimal: objectives, detail/live output, models, activity |
| Authorization | `cmd` allowlist pre-check; `lm` post-run `git diff` must stay inside `repo.write` scope (opencode permissions are the first line) |
| Autonomy | grants + effective policy snapshot; no preset switch UI yet |
| Budget | token/USD/time caps checked before `lm`; tokens read from opencode JSON `part.tokens` |
| Dashboard stack | Fastify + WS + Preact/htm (vanilla fallback) |
| Tests | vitest; fake opencode binary; every module has a test |

---

## 10. Rules of engagement

- Plan stays short; edit this file, do not spawn more plan docs.
- No deferred-decision table; decide in the code or in §9.
- Risk-first: adapter spike before anything else.
- Ship each slice with a test; do not start the next until green.
- Update the plan from the code, not the other way around.
- Reuse factory2 patterns (adapter, process kill, cooldown, recovery) — ideas,
  not code.

---

## 11. Known sharp edges (from simulation; resolve as they bite)

1. **opencode JSON output is assumed, not proven.** JSON line shape, session
   capture, permissions (`--auto`), and the background server are all
   validated in S1 against a real run. If it differs, S1 fixes the adapter
   only — no engine change.
2. **The flow engine is synchronous today** (`spawnSync`). Live streaming
   needs async `lm` + an event callback in the handler context. Plan for that
   in S2; do not add a separate runner that duplicates the engine.
3. **LM enforcement is post-hoc.** opencode edits files itself; we can only
   check `git diff` after the step against `repo.write` scope and reject /
   roll back. Do not promise pre-emptive interception.
4. **Budget needs tokens.** Tokens come from `part.tokens` in the JSON stream
   (input/output/reasoning/cache). If absent in a spike, fall back to wallclock
   budget only and say so.
5. **Dashboard is a time sink.** One page, vanilla or minimal Preact; no
   replication of factory2's view files. CLI first; UI after S5 works.
6. **Don't build a generic loop DSL.** `continue-plan-loop` as a built-in
   procedure is enough; a general `loop` step waits until a second caller
   exists.
7. **Queue semantics:** one objective at a time; retry = rerun same flow and
   session (`continue`); remove = objective `abandoned`. Define before S5.
8. **Plan file source of truth:** the objective stores the plan path and a
   snapshot of the prompt; the repo's `TODO*.md` is what the LM edits.
9. **Watchdogs from factory2 are valuable:** first-output timeout, stall
   timeout, stop grace (3 s after `step_finish`). Port the behavior.
10. **Startup heal + kill child on shutdown** must be in S5, not deferred;
    without them a crash leaves the queue stuck (TODO4 deferred this and it
    stayed a known gap).

---

## 12. Self-build (recursive bootstrap)

The system is built by its own kind: a plan file, an LM loop, a deterministic
verify gate. Stage 0 uses the working ancestor (factory2); once autofactory
can run LM loops (S1–S5) it builds its remaining slices itself.

- **Seed (Stage 0).** factory2 (works today) runs `TODO5.md` against this repo
  (`/home/me/bizagent/autofactory`) using its plan loop: register the repo,
  queue `TODO5.md` with the `continue-plan` preset. The LM implements the next
  unchecked slice, runs `pnpm verify`, ticks the box, commits. The gate is
  `pnpm verify` (tsc + vitest), not trust. `AGENTS.md` in this repo tells the
  LM the task, commands, and rules.
- **Self-host (Stage 1).** After S1–S5, register this repo in autofactory and
  run the same plan as an objective whose acceptance is the verify probe and
  whose flow is `continue-plan-loop`. S6–S8 are built by autofactory itself.
- **Evidence loop (Stage 2).** The self-build objective, its observations
  (verify output), decisions (retries/replans), and policy (write scope = this
  repo, push off) live in autofactory's own `data/`. The system's development
  trajectory is its first real trajectory.
- **Autonomy ladder.** L0–L2: human-authored plan executed by the agent
  (factory2/TODO5 checkboxes). L3: agent plans within acceptance. L4+: agent
  proposes/revises flows. The system climbs this ladder to build itself.

The self-build objective (Stage 1 shape):

```json
{
  "id": "complete-todo5",
  "title": "Complete TODO5 slices",
  "statement": "Implement TODO5.md slice by slice, verified by pnpm verify.",
  "acceptance": [{ "probe": "verify", "op": "==", "target": 0 }],
  "budget": { "maxWallclockSec": 3600, "onExhaustion": "pause" },
  "autonomy": "L3"
}
```

Requirements for the loop to stay safe:

1. `pnpm verify` is the single gate; a slice is not done if it fails.
2. Slices stay small (one commit each); failures localize and roll back via git.
3. The plan is the spec; the agent may tick boxes, never weaken acceptance
   criteria or delete tests.
4. The human reviews commits; pushes and external actions stay off.


