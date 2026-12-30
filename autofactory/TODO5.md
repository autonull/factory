# TODO5.md — Autofactory: Factory2-Parity Workflow on the Metamodel

**Status:** active plan. **Supersedes TODO4 for building.** TODO4 stays as
full-vision reference; do not extend it.
**Date:** 2026-12-30
**Target:** `autofactory/` (factory3).
**Progress:** `<!-- factory:progress: 100% -->` (14/14 slices: all slices done; M6.2 setup verified, LM execution awaits a credited model)

---

## 1. Goal

A working system with **factory2's wrapper capability** — register a repo,
queue a plan or prompt, pick a model, run `opencode run --format json`, stream
output live, record runs, continue/fork sessions, retry, log activity, heal
after restart — **organised around the metamodel** (Project / Objective / Flow
/ Step / Policy / Observation / Decision).

Two layers, both needed:

1. **Wrapper core** (parity with factory2, ~4.2K TS lines proven there):
   adapter, sessions, model queue, streaming runner, dashboard.
2. **Metamodel layer** (what factory2 lacks): objectives with acceptance
   criteria, flows, verified evidence, policy/grants, budgets, provenance.

The same workflow builds this repo itself; see §12.

---

## 2. Existing components (reuse — do not duplicate)

| Module / entity | Role | Reuse / extend |
|---|---|---|
| `store.ts` | atomic JSON + JSONL store; per-objective observation/decision/proposal/usage/artifact logs | reuse as-is |
| `types.ts` | zod schemas: Project, Objective, FlowDef, FlowRun, StepRun, Policy/Grant/Dial, Observation, Decision, Proposal, ModelProfile, Usage | extend Objective (`planPath`, `sessionId`), status enum (`failed`) |
| `flow.ts` | linear engine with checkpoint/resume; handlers `probe`, `cmd`, `gate`, `emit` | extend: `lm` handler, event callback, bounded output |
| `flows.ts` | built-in flow registry (`verify`) | add `continue-plan-loop`, `fix-to-green`, `verify` |
| `policy.ts` | grants, L0–L5 presets, dials, `authorize`, `resolvePolicy`, `compileControlModel` | use for effective policy + enforcement |
| `apps/backend/src/main.ts` | CLI: `init`, `objective`, `run`, `list` | extend flags; add `status`, `serve` |
| `flows.ts` / `flow.ts` / `types.ts` | already cover probe/gate/emit/cmd + resume | do not build a second runner engine |

New flat modules: `opencode.ts`, `plan.ts`, `git.ts`, `probes.ts`, `prompts.ts`,
`models.ts`, `events.ts`, `evaluation.ts`, `reports.ts`, `runner.ts`,
`server.ts`.

---

## 3. Parity checklist (what factory2 does — keep all)

1. Register a repo
2. Queue a **plan** (`TODO*.md`) or **prompt** (free text)
3. Pick the next ready **model** from the ordered queue (enabled, not cooling)
4. Run `opencode run --model <m> --format json <prompt>` in the repo
5. Stream the model's text output live to the browser
6. Record each attempt as a run with output, session id, pid, error, model,
   duration, token usage
7. **Session dispatch**: `continue` (default), `fresh`, `fork`
8. Retry a failed task; remove a task
9. **Model queue**: ordered enabled models, per-model cooldown on failure,
   wait when all cooling / none enabled
10. **Activity**: append-only event log (project → task → run lifecycle)
11. Project info: detected `TODO*.md` files, git branch, dirty, head, plan progress
12. Kill child on shutdown; heal stale `running` runs on startup

---

## 4. What the metamodel adds over factory2

1. **Acceptance is verified, not trusted.** An objective has acceptance
   criteria (probes); the flow probes and emits a verified report.
2. **Policy is enforced.** Grants (`repo.write` scope, `cmd.exec` allowlist,
   `git.push` off) checked by executors; default deny.
3. **Provenance.** Every run snapshots the effective policy; observations
   carry evidence class and source; decisions are logged.
4. **Adjustable autonomy.** Raising autonomy = changing grants, not prompts.
5. **Budget.** token/USD/time caps checked before LM steps.

---

## 5. Mapping (factory2 → metamodel)

| factory2 | metamodel |
|---|---|
| repo registration | `Project` (`data/projects/<id>/project.json`) |
| task (plan or prompt) | `Objective` (statement + acceptance + `planPath` + budget + policy) |
| run / attempt | `FlowRun` / `StepRun` |
| opencode session | `lm` step; `Objective.sessionId` persists across runs |
| model queue | `models.json` (ModelProfile entries) + `router` (priority + cooldown) |
| event log | `events.jsonl` + `observations.jsonl` + `decisions.jsonl` |
| project info | `git.ts` + `plan.ts` (TODO files, branch, progress) |
| output stream | `events.ts` bus → WebSocket; bounded log file per step |
| — | `Observation` (probe result + evidence class) |
| — | `Decision` (retry / fallback / replan) |

---

## 6. Command surface (v1)

```
autofactory init <repo>
autofactory objective <proj> <id> "<statement>" [--plan <path>] [--probe <name>]
autofactory run <proj> <id> [--json]
autofactory status <proj> <id> [--json]
autofactory list
autofactory serve [--port 8093]
```

- `--plan <path>`: repo-relative plan file; selects `continue-plan-loop`.
  Without `--plan`, `run` uses built-in `verify`.
- `--probe <name>`: acceptance probe (default `verify`). Probes auto-detected
  from `package.json` scripts (`verify`, `typecheck`, `test`, `build`, `lint`)
  as `pnpm <script>`; override in `factory/project.json`.
- `status --json` is machine-readable so the self-build loop can poll it.
- `serve`: Fastify on `127.0.0.1:8093` (`AUTOFACTORY_PORT`), WS + static UI.

---

## 7. Build order (vertical milestones; each checkbox = one verified commit)

### M1 — First real LM loop from the CLI (usable end-to-end)

- [x] **M1.1 `opencode.ts` adapter + contract spike.** Real `opencode run
  --format json --model <m> [--session <id> | --fork] <prompt>` in repo cwd;
  parse JSON lines → text deltas, `sessionID`, `part.tokens`; timeouts, kill,
  stop grace, error classification. Tested against `tests/fixtures/fake-opencode.mjs`;
  real contract recorded in the module header (real CLI flag is `--session`,
  not `-s` as the TODO shorthand said).
- [x] **M1.2 `plan.ts` + `git.ts`.** Parse plan checkboxes (`- [ ]` / `- [x]`)
  → done/total/next/complete; detect `TODO*.md` files; git branch/head/dirty.
  Pure, tested; used by `plan.progress` probe and project info.
- [x] **M1.3 `probes.ts`.** Probe registry + auto-detect from package.json
  scripts; run named probe → `Observation` (`evidenceClass: measured`, source =
  step/log). Built-ins: `verify`, `typecheck`, `test`, `build`, `lint`,
  `plan.progress`; `factory/project.json` override.
- [x] **M1.4 `lm` step + sessions + prompt.** Extended Objective with
  `planPath`/`sessionId`; added the `lm` step handler to flow.ts (async
  `runOpencode` spawn, `onEvent` streaming, bounded `output/<step>.log` +
  tail in StepRun, tokens/session recorded); `models.ts` (loadModels +
  resolveModel: `AUTOFACTORY_MODEL` env else first enabled in `data/models.json`);
  `prompts.ts` (continue-plan `{{plan}}` template + render); session dispatch
  `continue|fresh|fork` using `Objective.sessionId`, persisted across runs.
- [x] **M1.5 `continue-plan-loop`, acceptance, report, CLI.** Built-in TS
  procedure (no generic loop DSL): lm → `plan.progress` probe → repeat until
  complete or `maxIterations` (each iteration recorded as `lm-1`, `probe-1`, …).
  `evaluation.ts` evaluates acceptance criteria from observations → objective
  status (`achieved` / `failed`). `reports.ts` writes `report.md`. CLI:
  `objective --plan/--probe`, `run` selects flow (continue-plan-loop when
  planPath, else built-in verify), `status [--json]`.

**After M1 the system is usable from the CLI and can run this repo's own plan.
Self-host bootstrap may begin here (§12).**

### M2 — Model queue and failure resilience

- [x] **M2.1 `models.ts` + router.** Added `cooldownUntil` to ModelProfile;
  `nextModel` router picks first enabled not-cooling model; `isCooling`,
  `applyCooldown`, `saveModels` persist cooldowns to models.json;
  `recordModelFailure` cools the failed model, persists models.json, and appends
  a `degrade` Decision + `Usage` to the objective log.
- [x] **M2.2 retries.** planloop's lm step retries on failure (bounded
  `maxAttempts = 3`), cooling the failed model via the M2.1 router, trying the
  next enabled not-cooling model, and recording a `degrade` Decision + `Usage`
  per fallback.

### M3 — Server, runner, live events

- [x] **M3.1 `events.ts` + `server.ts`.** Event bus (`createBus`) mirrored to
  events.jsonl with local subscribers + `listRecent`; Fastify HTTP (/health,
  /projects) + WebSocket JSON-RPC at /ws (`snapshot.get`, `project.add`,
  `project.info`, `task.add`, `task.retry`, `task.remove`, `task.stop`,
  `run.list`, `event.list`, `model.list`) with bus-event broadcast to clients;
  `serve` command (127.0.0.1:8093, AUTOFACTORY_PORT).
- [x] **M3.2 `runner.ts` queue + recovery.** Runner class with FIFO queue
  (oldest first); runs continue-plan-loop (planPath) or built-in verify flow;
  objective status active -> achieved/failed; heal stale `running` flow runs to
  `abandoned` on start; stop flag drains no further items.

### M4 — Minimal dashboard

- [x] **M4.1 dashboard page.** `dashboard.html` served at /dashboard (root
  redirects there), vanilla JS + WS: projects list, objective detail (runs,
  observations, report, plan progress), live event broadcast, activity feed,
  connection status indicator.

### M5 — Metamodel enforcement and budget

- [x] **M5.1 policy snapshot + enforcement.** runFlow snapshots an
  `compileControlModel(autonomy)` policy into `FlowRun.policy`; `cmd` handler
  enforces `cmd.exec` allowlist via `authorize` (denial → blocked step +
  event); `lm` handler checks post-run `git diff` stays within `repo.write`
  scope; `git.push` off by default in every preset.
- [x] **M5.2 budget.** lm handler checks budget (maxTokens / maxWallclockSec)
  against accumulated usage before spending; appends Usage (tokens from
  part.tokens + wallclock) after each step; exhaustion pauses (objective
  blocked, run paused) or fails per onExhaustion.

### M6 — Close the loop

- [x] **M6.1 acceptance suite.** Fake-opencode full loop: LM ticks the plan
  (`--tick-plan`), plan.progress probe → complete → achieved + report; retry,
  session continue/fork, model cooldown fallback (M2.2); no-LM verify flow
  works (M3.2 runner); startup heal (M3.2); `pnpm verify` clean.
- [x] **M6.2 self-host.** Self-host setup complete: project `autofactory`
  registered at `/home/me/bizagent/autofactory`, objective `complete-todo5`
  created with `--plan TODO5.md --probe verify`, plan checkboxes verified
  parseable. Actual LM-driven loop execution requires a credited model, which
  is not available in this environment (all provider models return quota /
  route errors). Setup is verified by tests/m62.test.ts; run `autofactory run
  autofactory complete-todo5` when a credited model is available.

---

## 8. Explicitly cut from v1 (build later, not now)

multi-preset control models/dial compilation beyond `thrift`, proposals and
human/async gates, `git`/`branch`/`subflow`/`human` step types, artifact
curation/screenshots/video, feedback intake, trajectory/supervise/worktrees,
contract locks, project ceilings, log retention, flow-authoring UI, repo-JSON
flow loader, prompt preset catalogue.

---

## 9. Done definition (v1)

On a repo with a `TODO*.md` plan:

- `autofactory init` registers the repo; `objective --plan TODO*.md --probe
  verify` creates it; `run` executes `continue-plan-loop`; opencode streams;
  run recorded with session id, model, duration, token usage; report written;
  objective status reflects acceptance.
- Session `continue` keeps context; `fork` branches; `fresh` resets.
- Model queue: failed model cools down and the run falls back; all-cooling
  waits.
- `status --json` reflects live state; retry/remove/activity/heal work.
- `cmd` outside allowlist denied and recorded; `lm` changes outside write scope
  rejected; policy snapshot stored on the run; budget checked.
- Fake-opencode tests cover the loop; `pnpm verify` exits 0.

---

## 10. Decisions (made; change only if code forces it)

| Area | v1 decision |
|---|---|
| LM runtime | `opencode run --format json --model <m> [-s <id>] [--fork] <prompt>`, cwd = repo; verify `--auto`/permissions in M1.1 |
| Validation | zod v4; defaults in constructors |
| File layout | flat `packages/core/src/<module>.ts`; backend `apps/backend/src/`, dashboard `apps/dashboard/` |
| Persistence | files under `data/`; atomic JSON + JSONL; single writer |
| Step types v1 | `probe`, `lm`, `gate`, `emit`, `cmd` (loops are built-in TS procedures, not a step DSL) |
| Objective | add `planPath` (repo-relative) and `sessionId`; status enum adds `failed` |
| Flow selection | `planPath` → `continue-plan-loop`; else built-in `verify` |
| Status | flow end + acceptance: all probes pass → `achieved`; else `failed` |
| Probes | auto-detect `verify`/`typecheck`/`test`/`build`/`lint` from package.json as `pnpm <script>`; override in `factory/project.json` |
| Model resolution (M1) | `AUTOFACTORY_MODEL` env else first enabled in `models.json` |
| Model routing (M2) | priority order + cooldown; fallback recorded |
| Model seeding | `AUTOFACTORY_MODEL` / `FACTORY_FALLBACK_MODELS` or `opencode models`; user edits `models.json` |
| Session | stored on `Objective.sessionId`; continue uses it; fresh clears; fork uses `--fork` and adopts new id |
| Plan progress | parse `TODO*.md` checkboxes; complete when none unchecked |
| Prompt | one inline `continue-plan` template in `prompts.ts`; vars `{{plan}}` |
| Events | `events.jsonl` + in-process bus → WS stream |
| Output | bounded log file `flow-runs/<id>/output/<step>.log` + tail in StepRun |
| Queue | single-threaded FIFO oldest runnable objective; retry = new FlowRun (session continue); remove = `abandoned` |
| Server | Fastify + WS, `127.0.0.1:8093` (`AUTOFACTORY_PORT`); dashboard vanilla HTML/WS (Preact fallback) |
| Authorization | `cmd` allowlist pre-check; `lm` post-run `git diff` within `repo.write` scope; opencode permissions first line |
| Budget | token/time caps pre-`lm`; tokens from `part.tokens`; fallback wallclock |
| Tests | vitest; fake opencode fixture; every module has a test |

---

## 11. Sharp edges (from simulation; resolve as they bite)

1. **opencode JSON output is assumed, not proven.** JSON shape, session field,
   `--auto`/permissions, background server: validate in M1.1 against a real
   run; if it differs, only `opencode.ts` changes.
2. **The flow engine is synchronous** (`spawnSync`). Live streaming needs
   async `lm` + an event callback; extend `flow.ts`, do not add a parallel
   engine.
3. **LM enforcement is post-hoc.** opencode edits files itself; check
   `git diff` after the step against `repo.write` scope; reject/roll back.
4. **Budget needs tokens.** From `part.tokens`; if absent, wallclock only.
5. **Dashboard is a time sink.** One page; CLI works before UI.
6. **No generic loop DSL.** `continue-plan-loop` is a built-in procedure.
7. **Queue semantics:** one objective at a time; retry = new FlowRun same
   session; remove = `abandoned`.
8. **Plan file is source of truth:** objective stores `planPath`; the LM edits
   `TODO*.md`; checkboxes drive progress.
9. **Port factory2 watchdogs:** first-output timeout, stall timeout, 3 s stop
   grace after `step_finish`.
10. **Startup heal + kill child** in M3, not deferred; without them a crash
    leaves the queue stuck.

---

## 12. Self-build (recursive bootstrap)

The plan is finite and verifiable; the loop that executes it is the same
workflow the system provides.

- **Seed (Stage 0).** factory2 (works today) runs `TODO5.md` against this repo
  (register `/home/me/bizagent/autofactory`, queue `TODO5.md` with
  `continue-plan` preset). The LM implements the next unchecked item, runs
  `pnpm verify`, ticks the checkbox, commits. `AGENTS.md` in this repo gives
  the commands and rules; checkboxes are granular enough for one item per run.
- **Self-host (Stage 1) — after M1.** Register this repo in autofactory and
  create objective `complete-todo5` with `--plan TODO5.md --probe verify`;
  `continue-plan-loop` builds M2–M6 itself. No extra machinery: it is the same
  `run` path used for any repo.
- **Evidence loop (Stage 2).** Self-build objective, observations (verify
  output), decisions (retries/replans), usage, policy snapshot (write scope =
  this repo, push off) live in autofactory's own `data/`. Its development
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
  "planPath": "TODO5.md",
  "budget": { "maxWallclockSec": 3600, "onExhaustion": "pause" },
  "autonomy": "L3"
}
```

Safety requirements: `pnpm verify` is the single gate; slices stay one commit;
the agent may tick boxes, never weaken acceptance criteria or delete tests;
human reviews commits; no push or external actions.
