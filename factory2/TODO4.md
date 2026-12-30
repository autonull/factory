# TODO4.md — Autofactory (factory3): Control Metamodel & Adjustable-Autonomy Development

**Status:** SUPERSEDED by `TODO5.md` for building; retained as full-vision reference. Do not extend this file.
**Status was:** draft — §10 decisions resolved 2026-12-29; §14 open decisions added 2026-12-29; phases re-scoped 2026-12-29.
**Date:** 2026-12-29
**Target:** a **clean reimplementation** in a new top-level `autofactory/` directory (factory3). `factory2/` and `factory-archive/` are reference only: borrow ideas and proven algorithms (opencode JSON-stream adapter, timeout/stop/orphan handling, prompt presets, progress derivation), **not** code, schema, RPCs, or tests. No backwards compatibility, no migrations, no legacy paths.
**Evidence input:** `factory2` architecture and prompts, `factory-archive` orchestration/prompt notes, workspace evidence-class convention.

---

## 1. Vision

An **autofactory** is a software-project control plane built on a small
**metamodel**. It runs deterministic procedures with no LM at all, and treats
the LM as one ingredient that can be engaged at adjustable, revocable levels
of autonomy.
The target is not "a better prompt queue". It is a system that can:

1. Express an **outcome** (objective), its **acceptance criteria**, and its
   **policy** (how much control is delegated and how work is judged).
2. Execute **flows** made of commands, git actions, probes, gates, LM calls,
   human gates, branches, and bounded loops.
3. Measure the codebase state before/after with evidence, not vibes.
4. Track **token and money cost** against budgets and route models using
   **manual** model rankings and prices.
5. Present reports, screenshots, and recordings for **voluntary feedback**,
   curate durable artifacts into designated repo paths, and expose live status
   for observation and intervention.
6. Manage its own **trajectory** — replan, retry, explore, backtrack, degrade,
   or escalate — within explicit bounds.
### Invariants
1. **No-LM operation is first-class.** A flow of commands, probes, gates, git
   actions, reports, and status runs with zero models configured.
2. **LM is an ingredient, not the engine.** Every LM call is a flow step with
   an explicit contract, context, budget, and provenance.
3. **Grants, not vibes.** Autonomy levels are named presets over explicit
   capability grants and dials. **Enforcement is concrete:** every executor
   calls `authorize()` before acting; default is deny.
4. **Evidence over scores.** Observations and evaluations carry evidence class
   (`measured | observed | hypothesized | asserted`) and a source reference.
5. **Human can always observe and intervene.** Pause, stop, revoke a grant,
   change a dial, edit a plan, approve/reject, keep/discard artifacts — any
   time.
6. **Bounded autonomy.** Every loop has iteration, time, and budget caps.
   Destructive actions are default-deny.
7. **One metamodel, multiple control models.** The same entities and engine
   support interactive scrutiny, ambient/game-like flow, and overnight batch
   autonomy; a control model is a project/objective profile, not a fork.
8. **Agility over micro-performance.** Single-node, single-process; no database
   migrations; editable/readable state files; small dependency set.
9. **Small.** A clean implementation should stay far below the archived v1
   footprint (~15.5K lines). Delete dead code as it appears.
10. **Easy by default.** A fresh project can reach a report/status in ≤ 3
    actions with no config editing and no flow authoring; advanced controls
    stay out of the primary path.
11. **Local only.** No external communication, publishing, or push without
    explicit human approval. Durable artifact curation stays workspace-local
    and never commits video files.

---

## 2. Persistence: file-based workspace (no SQLite)

Performance is not critical; development agility is. Use **plain JSON
documents + append-only JSONL logs on the filesystem** as the source of truth.
Load into in-memory indexes on startup; write atomically (temp file + rename),
single writer process.

### Startup recovery
On startup, scan all `flow-run.json` documents. Any flow run with
`status === 'running'` whose step runs are all terminal (`completed`/`failed`/
`skipped`) is re-derived to `completed`/`failed`; any `running` flow run with
non-terminal step runs is marked `interrupted` and its resume path is offered.
No orphan process recovery in v1 (a killed child leaves its step `running`;
the next resume re-runs from the last completed step).

### Layout
```
data/
  projects/<project-id>/project.json
  control-models/<id>.json                 (global control models)
  models.json                              (manual model catalogue)
  events.jsonl                             (global append-only audit)
  objectives/<objective-id>/
    objective.json
    flow-runs/<flow-run-id>/
      flow-run.json
      steps/<step-id>.json                 (one file per step run)
    observations.jsonl
    decisions.jsonl
    proposals.jsonl
    feedback.jsonl
    usage.jsonl
    artifacts.jsonl
<repo>/factory/flows/*.json                (repo flow definitions, versioned)
```
Reusable definitions are versioned with the target repo; built-in flows,
probes, and control-model presets live in `autofactory/packages/core/src/`.

---

## 3. Metamodel

```
Project
 └─ ControlModelId? (project-scoped profile; preset + overrides; ceiling)
 └─ Objectives
    ├─ Acceptance criteria
    ├─ Budget + policy + grants + autonomy
    ├─ FlowPlan? (optional means)
    └─ FlowRuns (one execution/trajectory)
       └─ StepRuns (probe | gate | emit | cmd | git | lm | human |
                     branch | loop | subflow)
          └─ Runs (internal execution record; folded into StepRun)
       ├─ Observations (probe result + evidence class + source)
       ├─ Decisions (replan | retry | branch | backtrack | degrade | escalate)
       ├─ Proposals (grant/budget/dial/flow/objective change; pending|accepted|rejected)
       ├─ Artifacts (report/screenshot/recording/log; scratch or durable)
       ├─ Feedback (voluntary human or implicit signal)
       └─ Usage / Budget
```

### 3.1 Entity rules
- `Objective.acceptance` is a list of criteria `{ probe, op, target }`.
  `op` ∈ {`==`, `!=`, `>`, `<`, `contains`, `pass`}. `target` is compared
  against the named probe's output field using dot notation
  (e.g. `{probe: "typecheck", op: "==", target: 0}` compares against
  `typecheck.exitCode`; `{probe: "test", op: "pass", target: true}` compares
  against `test.passed`). Optional `reviewRequired: boolean` means human
  verdict is required in addition to any probe.
- `Objective.status` is **derived** by `deriveStatus(objective, flowRuns,
  observations, budget)`:
  - `achieved`: all acceptance criteria pass (or reviewRequired verdict is
    `approve`) and no flow run is `failed`/`interrupted`.
  - `blocked`: a gate or proposal is pending and no flow run is `running`.
  - `active`: a flow run is `running` and no acceptance failure.
  - `awaiting`: a flow run is `paused`/`awaiting` on a human gate.
  - `abandoned`: budget exhausted with `onExhaustion: stop`, or explicit
    abandon decision.
  - `draft`: no flow run started.
  Status is recomputed on every store write to an objective or flow run.
- `Objective.flowPlan` is **optional**. At L0–L2 the user supplies it; at L3+
  a planner step synthesizes it (recorded as `Decision` + `Artifact`).
- `Objective.controlModelId` references a project or global control model; an
  objective can opt out of the project default. Effective level inherits
  project → objective → run snapshot.
- Every `Observation` records `evidenceClass`, probe version, and a source
  pointer.
- Every LM step stores rendered prompt hash + ingredient ids + model + usage.
- Every policy/grant/dial change stores before/after with actor and reason.
- Every entity is zod-validated on load and write. Zod v4: defaults are
  applied in constructors, not `.default()` on schemas (§14 D3).

### 3.2 Granularity contract: ends over means
The metamodel is split into two layers. Only the intent layer is required.
| Layer | Specifies | Does not specify | Owner |
|---|---|---|---|
| **Intent / contract** | outcome, acceptance criteria, budget, hard constraints, values (dials), autonomy grants | steps, commands, prompts, file plan, models | user (objective); agent may propose refinements |
| **Means / plan** | flow plan, steps, prompt ingredients, context, model roles, command scripts | whether the outcome is achieved | user at L0–L2; agent at L3+; always inspectable and revisable |

Rule: any field that describes *how* work is done is optional and belongs to a
flow/plan. A field belongs in the core metamodel only if it changes
**enforcement, evaluation, routing, or provenance**. Everything else is a
flow/step concern or a free-form note.

### 3.3 Minimum viable objective (progressive disclosure)
A usable objective needs four things; everything else inherits defaults:
```json
{
  "title": "Make the dashboard load without console errors",
  "statement": "Fix regressions introduced by the layout refactor.",
  "acceptance": [{ "probe": "typecheck", "op": "==", "target": 0 }],
  "budget": { "maxUsd": 2, "maxWallclockSec": 1800 },
  "autonomy": "L2"
}
```
- **Minimum:** statement, acceptance (or `reviewRequired`), budget, autonomy.
- **Optional overrides:** flow plan, dials, gates, context hints, model subset.
- **Advanced:** exact flow graph, custom probes, per-model constraints.
- Dials live at the policy/objective level only (inherited global → project →
  objective). Steps may set only **execution parameters** (timeout, model role,
  retry cap), never dials.

### 3.4 Declarative vs imperative mode
- **Imperative (L0–L2):** the user supplies a flow/plan; steps are
  authoritative; the LM fills declared slots or executes approved plan items.
- **Declarative (L3+):** the objective alone is sufficient. A planner step
  synthesizes a flow/plan (recorded as a `Decision` + `Artifact`); the agent
  may revise it; execution is judged against acceptance criteria, not against
  the existence of a pre-authored procedure.
- Mode is changed by autonomy level/grants, not by a different schema. An
  existing plan remains inspectable and editable when autonomy increases.

### 3.5 Inheritance, locks, and versioning
- Policy resolution: **built-in preset → project → objective → run snapshot**.
- At flow-run start, snapshot the effective policy, acceptance criteria, and
  grants into `FlowRun.policy`. Later default changes never retroactively
  rewrite past runs.
- **Contract locks:** acceptance, budget, hard constraints, and grants are
  locked during a run. The agent may only **propose** changes (§4.4); accepting
  them is a human act in v1 (bounded auto-apply is deferred). The store
  rejects any write to a locked field on an objective with an active flow run
  unless it arrives as an accepted `Proposal`. The flow plan itself is mutable
  within policy.
- Flow/plan versions and policy snapshots are referenced by every flow run,
  observation, and decision.

### 3.6 Granularity guardrails
| Keep coarse | Avoid |
|---|---|
| Acceptance at check level (probe, rubric, human review) | Prescribing how tests must be implemented |
| Capability scopes: family + path glob + command allowlist + caps | Approving every individual command or file edit |
| Gates at boundaries: plan, commit, spend, scope expansion, external action, completion | A gate on every step or every diff |
| Coarse step families + typed actions | Encoding line-by-line scripts in the flow DSL (use a `cmd` script escape hatch) |
| Dials as 3-value ordinals at policy/objective level | Continuous sliders or per-step dial tuning |
| Automatic observations/artifacts/usage; voluntary feedback | Mandatory form-filling by the agent to "prove" process |
| Nested objectives decomposed at runtime by the agent | Pre-defining a micro-task breakdown the agent must follow |
| Proposals for grant/budget/dial/flow changes | Hard-coded escalation that requires a redesign |

Review checklist for every new field/entity: *Does it change enforcement,
evaluation, routing, or provenance?* If not, leave it out of the core.

---

## 4. Autonomy, capabilities, dials, and control models

### 4.1 Capability grants (source of truth)
Control is relinquished per capability, with scope and limits. **Default
deny.** Every executor calls `authorize(capability, scope, policy) →
allow | deny | needs_approval` before acting. `needs_approval` becomes a
`human` gate. Revocation applies before the next action.

| Capability | Scope / limits examples |
|---|---|
| `repo.read` | project root |
| `repo.write` | paths / globs (picomatch) |
| `cmd.exec` | command allowlist, timeout, cwd |
| `git.commit` | branch restrictions |
| `git.branch` | allowed prefixes |
| `git.push` | explicit approval only (default off) |
| `plan.write` | plan file paths |
| `objective.create` | project, max children |
| `flow.author` | `none | propose | edit | edit-and-run`; scope = repo flow dir |
| `model.select` | allowed model subset / routing mode |
| `budget.spend` | token/USD/time caps per task/objective |
| `dial.adjust` | which dials, bounds, propose vs apply |
| `human.request` | always allowed; rate-limited |
| `artifact.publish` | workspace-local only in v1 |

`Project` may declare a **ceiling**: `maxAutonomy` (L0–L5) and
`push: boolean` (default false). No model or proposal may exceed it.

### 4.2 Autonomy levels (named presets over grants + dials)
Levels are monotonic UI presets: each level only **adds** grants, and any
individual capability can be granted independently of the level. Grants are the
enforced source of truth; the effective level is informational
("L3 · 9 grants · 2 limits"). Capabilities are scoped families, not per-action
approvals.

| Level | Name | Means authority | LM role | Default grants | Gates |
|---|---|---|---|---|---|
| L0 | Ordered | human authors flow | none | read, allowlisted cmd, probes | human authors flow |
| L1 | Assisted | human flow; LM fills slots | content slots only, no side effects | + LM transform slots | human commits |
| L2 | Plan-following | approved plan/flow | execute approved plan items | + repo.write, git.commit | plan edits, risky cmd |
| L3 | Goal-directed | agent plans + uses flows | plan + sequence within acceptance | + plan.write, flow use | policy-selected (plan, commit, spend) |
| L4 | Self-directed | agent authors/revises flows | choose/revise work items, explore | + objective.create (child), branch | observe-only; exceptions escalate |
| L5 | Self-managing | agent proposes policy shifts | manage trajectories, propose dial/budget shifts | + dial.adjust (bounded) | out-of-policy only |

### 4.3 Dials (adjustable values/ideals)
Ordinal knobs compiled by `policy/dials.ts` into concrete runtime parameters.
Every mapping is explicit and unit-tested; no opaque weights.

| Dial | Values | Concrete compile effect |
|---|---|---|
| `rigor` | `0/1/2` (lean/standard/strict) | required probes (`typecheck`; + targeted tests; + full tests/lint/coverage threshold); commit blocked on missing evidence |
| `robustness` | `0/1/2` | retry limits, rollback-to-last-green, regression-test requirement, experiment isolation |
| `exploration` | `0/1/2` | alternatives per decision (1/2/N), branch experiments allowed, probe-compare before keep |
| `creativity` | `0/1/2` | prompt modifiers + diff scope: minimal/conventional → refactor allowed → architectural novelty allowed |
| `curiosity` | `0/1/2` | side-quest budget: none / log opportunities only / bounded investigation of unknowns |
| `oversight` | `0/1/2` | gate set: plan+commit+spend / milestones+exceptions / exceptions only |
| `thrift` | `0/1/2` | model-routing mode (frugal → balanced → quality) and max cost per task |
| `risk` | `0/1/2` | command allowlist, write scope, branch/push rights |
| `reporting` | `0/1/2` | report cadence, artifact types (summary / + screenshots / + recordings), verbosity |

Dials apply at the policy/objective level, inherited global → project →
objective; they are not per-step knobs. The user can change any dial at
runtime. At L5 the agent may propose dial changes inside declared bounds;
changes are logged as `Proposal` rows and always visible.

### 4.4 Proposals and escalation (how autonomy grows)
Autonomy grows by ratcheting grants and limits — not by schema changes. When
policy blocks progress or the agent finds a better route, it emits a `Proposal`:

| Proposal kind | Example |
|---|---|
| `scope.expand` | write outside current glob; add a command allowlist entry |
| `grant.request` | `git.push`, `cmd.exec`, `objective.create`, `flow.author` |
| `budget.increase` | raise objective USD/token/time cap |
| `dial.change` | raise `exploration`/`rigor` within declared bounds |
| `flow.create` / `flow.revise` | adopt or replace the current plan |
| `objective.refine` | add an acceptance criterion or split a child objective |

- Proposals are `pending` until a human accepts/rejects; v1 requires explicit
  human approval for all proposals (bounded auto-apply is deferred). Each
  records rationale, requested scope, and effect; rejections become feedback.
- A human can raise/lower the level or individual grants at any time without
  interrupting a run; changes apply to the next gated action and are
  snapshotted.
- Acceptance criteria and hard constraints can never be weakened by an agent
  at any level; only a human can change them.

### 4.5 Control models (project-scoped operating modes)
A **ControlModel** is a named collaboration/operating profile that composes the
same primitives — autonomy level, dials, gate resolution, feedback prominence,
presentation, and proposal policy. It adds **no new enforcement mechanisms**;
it compiles into the same effective policy, authorize layer, and gate engine.

| Field group | Controls | Examples |
|---|---|---|
| `defaults` | autonomy preset, dial overrides, default budget/exhaustion | `autonomy: L3`, `dials.exploration: high` |
| `interaction` | gate default resolution, gate set, check-in cadence, interruption budget, session/window | `gateDefault: async`, `checkIn: milestone`, `sessionMinutes: 60` |
| `feedback` | prominence and cadence of voluntary review | `prominence: optional`, `cadence: milestone` |
| `presentation` | default view, report cadence, artifact level, engagement style | `engagement: ambient \| gameful \| detailed \| sober` |

**Gate resolution modes** (two modes only):
| Mode | Behavior |
|---|---|
| `blocking` | Pause that flow run at the gate; mark `awaiting`; wait for human action via that project's Inbox. |
| `async` | Record the pending item in that project's Inbox; mark the flow run `awaiting`; the single-threaded scheduler continues other flow runs/objectives; surface at the next check-in/digest. Resumed when the human handles the inbox item. |

`async` does **not** mean parallel execution; it means non-blocking waiting in
the single-threaded event loop.

**Built-in presets** (four one-click project defaults; overrides optional):
| Preset | Default autonomy | Gates & cadence | Dials emphasis | Feedback & presentation | Bounds / safety |
|---|---|---|---|---|---|
| `interactive` | L1–L2 | Plan + commit + risky cmd + spend, `blocking`; check-in step/plan | rigor strict; robustness high; exploration low | `always`; `detailed` | No unattended progression; each slice reviewed |
| `balanced` | L2–L3 | Plan/commit/milestone (`blocking` or `async`); check-in milestone | standard | optional; `sober`/`ambient` | Project grants/ceiling apply |
| `flow` | L3 | Milestone gates, `async`; check-in session/milestone | exploration high; creativity medium | optional milestones; `ambient`/`gameful` | Session time/budget cap; no external actions |
| `overnight` | L4 | Exception-only gates → `async`; no blocking waits; end-of-run | robustness high; thrift frugal/balanced | `digest`; `batch`; wake-up summary | Hard USD/token/wallclock window; no push/external; auto-stop on repeated failure |

No-LM operation is not a separate control model: run built-in deterministic
flows at autonomy L0 with no models configured. Presets are seeds, not cages:
a project can override individual fields; an objective can select a different
model via `controlModelId`.

```json
// factory/project.json
{
  "controlModel": { "preset": "flow", "overrides": { "interaction": { "sessionMinutes": 45 } } },
  "maxAutonomy": "L4",
  "push": false,
  "artifacts": { "screenshots": "screenshots/", "reports": "reports/" }
}
```

Experimentation: every objective/flow run records effective `controlModelId`,
version, and snapshot hash. Metrics are comparable per model:
acceptance/completion rate, cost per accepted outcome, wallclock, intervention
count/latency, proposals accepted/rejected, revert rate, exploration yield,
abandonment, feedback ratings. Model choice is manual in v1 (no auto-selection).

---

## 5. Flow engine (deterministic core)

### 5.1 Step types
Unified `StepRun` carries both the step identity and its execution record
(kind, input, output, error, timestamps). Step types:

| Type | Family | Behavior |
|---|---|---|
| `probe` | observe | run named probe; write `Observation` with value/passed/evidence class |
| `gate` | control | evaluate boolean expression over vars/observations; branch or pause for approval |
| `emit` | artifact | write report/artifact to scratch path; emit event; optional durable curation |
| `cmd` | act | spawn argv (cwd, env allowlist, timeout); enforce `authorize('cmd.exec')`; capture bounded log artifact |
| `git` | act | typed ops: status, diff, commit, branch, checkout, revert; enforce `authorize('git.*')` |
| `lm` | act | render prompt ingredient + context, call opencode adapter, enforce output contract + `authorize('model.select')` |
| `human` | control | create review packet + `Proposal`; pause flow run (`awaiting`); resume on inbox approval |
| `branch` | control | conditional jump over step ids based on vars/observations |
| `loop` | control | repeat steps with `until`, `maxIterations`, time, and budget caps |
| `subflow` | control | invoke another `FlowDef` with scoped variables |

Flow definition: small JSON graph (zod discriminated union). Sequential steps,
explicit branches, bounded loops, subflows. No arbitrary code in the flow
language; the escape hatch is a `cmd` step running a script.

Built-in flows and repo `factory/flows/*.json` are reusable procedures. An
agent-authored plan at L3+ is saved as a flow def and referenced by the flow
run; revising the plan is a `Decision`, not a schema change. Structured
objectives without a flow enter a planner step (L3+) or wait for a
human-authored flow (L0–L2).

### 5.2 Probe contracts
Each probe declares a name, command/parser, and output shape. Built-ins:
`git.status`, `git.diffstat`, `typecheck`, `test` (pass/fail/count), `lint`,
`build`, `plan.progress`, `coverage`, `bench` (baseline delta), `screenshot`,
`custom` (command + exit/JSON parse).

Probe output shape:
```json
{ "exitCode": number, "signal": string|null, "stdout": string,
  "stderr": string, "durationMs": number, "passed": boolean }
```
`passed` = `exitCode === expectExitCode` (default 0). Each probe run emits an
`Observation` with `evidenceClass=measured`, duration, and an artifact/log
reference. Objective acceptance compares the named probe output field against
`target`.

### 5.3 Execution semantics
- Checkpoint `flow-runs/<id>/flow-run.json` and each `steps/<id>.json` after
  every step; idempotent retry/resume from the last completed step.
- Stop/pause cancels the active child and leaves the flow resumable.
- Failed gate/probe triggers branch, retry, escalate, or stop per flow def.
- `needs_approval` resolves via the effective control model's gate mode:
  `blocking` pauses the flow run; `async` records a pending item in that
  project's Inbox and marks the thread `awaiting`.
- Startup scan marks stale `running` flows/steps as `interrupted` (§2).
- Built-in flows at launch: `verify`, `continue-plan-loop`,
  `commit-if-green`, `status-report`, `screenshot-report`, `supervise`.

### 5.4 Prompt ingredients (LM step contract)
- **Prompt ingredients:** parameterized templates with declared input
  variables and output contracts (seeded from factory2 presets:
  continue-plan, continue-plan-agents, refactor, cleanup, profile,
  revise-plan, ui-ux). New clean ids/names.
- **Context ingredients:** `plan`, `git.diff`, `git.status`,
  `failing_tests`, `last_run_summary`, `trajectory_summary`, `objective`,
  `feedback`, `policy_effective`. Assembled from step needs, bounded by token
  budget.
- **Output contract:** progress line + optional JSON schema; provenance
  (prompt hash, ingredients, model, usage) stored on the `StepRun`.

### 5.5 Opcode adapter interface (v1)
The LM runtime is `opencode` sessions only. Adapter contract:
- `opencode run --format json <session-id> "<prompt>"` → JSON lines on stdout
  with `{type, content, tokens?, done}`.
- Capture session id from first output line; continue/fresh/fork via session
  id.
- Timeouts, stop, token usage extraction, error classification
  (transient vs coding).
- No direct provider API in v1 (D4, §10).

---

## 6. Economic awareness (manual model catalogue)

Manual first; no automatic quality inference or "epistemological" ranking.

### 6.1 Model catalogue (UI-editable)
`models.json` — one entry per provider/model:
```json
{
  "id": "provider/model-id",
  "label": "Model label",
  "provider": "provider",
  "enabled": true,
  "priority": 3,
  "quality": 80,
  "pricing": { "inputPerMTok": 0.5, "outputPerMTok": 1.5, "local": false, "free": false },
  "contextWindow": 200000,
  "notes": ""
}
```
`quality` (0–100%) is manually set by the user. Local/free flags and prices
are manual too. Per-role quality is deferred.

### 6.2 Metering and budgets
- **Metering:** adapter records input/output (and reasoning if available)
  tokens per LM step in `usage.jsonl`; cmd wall time recorded in step run.
- **Budgets:** scope = task / objective / project; limits in tokens, USD,
  wallclock (and future compute units via generic `unit`);
  `onExhaustion = pause | stop | escalate`; soft warning threshold. Unknown
  prices → token caps only, flagged as estimate.
- **Routing modes** (`thrift` dial):
  - `priority`: manual priority order among enabled/eligible models.
  - `frugal`: cheapest model meeting manual quality floor, **escalating on
    failure/probe fail** (this is outcome-driven escalation; see §14 D20).
  - `balanced`: rank by manual quality per cost (deterministic formula).
  - `quality`: highest manual quality within remaining budget.
  All modes filter by budget, context window, enabled state, and allowed model
  subset.
- **Visible stats only:** cost per task/objective, cost per accepted outcome,
  acceptance rate per model/role — recorded and displayed, **not** used to
  silently change preferences.
- **Context thrift:** delta continuation, context ingredient selection, cheap
  model summarization, avoid resending unchanged files.
- **Generalized resources (schema-ready):** `usage.unit` supports
  `tokens | usd | seconds | gpu-hours | ...`; no GPU logic in v1.

---

## 7. Evaluation, artifacts, feedback, status

### 7.1 Acceptance evaluation
`evaluation.ts`: compare baseline vs latest probe output for each acceptance
criterion; apply evidence-class rules; optional human review when
`reviewRequired`. Emits `Decision` rows for pass/fail/regress.

### 7.2 Artifacts and curation boundary
Project config designates artifact paths in the target repo
(`screenshots/`, `reports/`, `.autofactory/recordings/`).

- **Scratch artifacts** default to the workspace data dir (or ignored temp
  path): recordings, raw logs, intermediate captures. No automatic commit.
- **Durable artifacts** are curated into designated repo paths. Promotion
  ("keep") happens through feedback/curation, not automatically unless the
  flow/policy explicitly requests a report path.
- **Video files are never durable/committed.** Recording paths must resolve
  inside an ignored/scratch directory; a config guard rejects video extensions
  in durable paths. Retention prunes scratch recordings.
- Every artifact has metadata (`kind`, `path`, `mediaType`, `durability`,
  `createdBy`, `curatedBy`, timestamps) in `artifacts.jsonl`.

### 7.3 Voluntary feedback
- Dashboard review card per artifact/objective: optional verdict
  (`approve | needs-work | reject | note`), optional ratings/notes. Never
  required unless a gate demands a decision.
- **Implicit signals** recorded with `source=implicit`: edit plan, stop/retry
  flow, reject gate, change dial, discard/keep artifact, reorder work.
- Feedback is fed into: (a) next LM context ingredient, (b) report review,
  (c) user-visible policy suggestions (not silently applied), and (d)
  acceptance evaluation when review is required.

### 7.4 Reports and status
`reports.ts` builds a report packet (markdown) + artifact references: outcome
summary, probe table (before/after), diffstat, budget/burn, trajectory
excerpt, screenshots/recording links, open questions, requested decision.

---

## 8. Self-managing trajectories

A trajectory is the ordered record for an objective: flow runs, step runs,
observations, decisions, artifacts, feedback, policy changes.

- **Controller:** `supervise` flow evaluated on events/milestones.
  Deterministic rules cover baseline behavior; optional LM replanning is
  contracted. Actions: continue, replan, retry, branch/explore, backtrack to
  last green, degrade (cheaper model/narrower scope), escalate, stop.
- **Exploration/creativity/curiosity** map to concrete behaviors: alternative
  generation under `exploration`; bounded branch experiments compared by
  probes; opportunity notes under `curiosity`.
- **No-progress detection:** iterations without acceptance progress, repeated
  identical failures, or budget-only burn trigger degrade/escalate/stop.
- **Rollback:** git branch per objective; worktree per exploration experiment;
  failed experiments discarded, winner kept per policy.
- **L5 bounds:** agent may create child objectives and propose dial/budget/flow
  changes only inside declared bounds and grants; every proposal is a visible
  `Proposal` (`Decision` when acted on).

---

## 9. Dashboard, API, and dependencies

### 9.1 Dashboard/API (greenfield)
- Backend: Fastify + `@fastify/websocket`; JSON-RPC over WS + REST/static
  where simpler; events streamed live. No compatibility constraints.
- Views (Simple tier by default; Advanced toggle reveals settings):
  - **Objectives** (status list)
  - **Goal detail** (flow timeline, probe badges, artifacts, budget,
    trajectory, feedback)
  - **Project Inbox** (per project: gates + proposals + reviews + wake-up
    items; pending items persist until handled; no auto-expiry)
  - **Models** (inline edit of quality 0–100%, price, priority, enabled)
  - **Policy & dials** (grant list + revoke)
  - **Control models** (project preset/overrides, ceiling, comparison metrics)
  - **Flows** (loaded defs + runs)
  - **Budget/usage**
- Presentation skins follow the control model: `detailed` for interactive
  scrutiny, `ambient`/`gameful` for flow sessions, `batch` for overnight with
  a wake-up digest. Evidence, probes, budgets, and gates are never hidden by
  a skin.
- Intervention always visible on active goals: pause, stop, retry, approve /
  reject gate, adjust dials, switch control model, revoke grant, edit plan,
  keep/discard artifact.
- Artifact browser distinguishes scratch vs durable paths and links to repo
  files; report markdown renders inline.
- Manual workflow is a first-class flow: queue a plan/prompt → run → stream →
  continue (implemented as built-in flows, not legacy code).

### 9.2 Dependency shortlist
| Need | Choice | Notes |
|---|---|---|
| Language/runtime | TypeScript + `tsx` + `typescript` | Node 26. |
| Validation | `zod` | Flow defs, entities, config; single source of schemas. |
| Backend | `fastify` + `@fastify/websocket` + `@fastify/static` | WS RPC + streaming. |
| Process spawn | `execa` | opencode + `cmd` steps; timeouts/kill/streams. |
| Scheduling | own single-concurrency loop | Keep single-threaded; small. |
| Path scope / globs | `picomatch` | Grant path scopes, artifact path guards. |
| Markdown rendering | `marked` | Render reports in dashboard (sanitize client-side). |
| Tests | `vitest` | Unit + integration against temp dirs/toy repos. |
| Dashboard view layer | `preact` + `htm` (via `esbuild`) | Agile reactive views; vanilla fallback. |
| Screenshots/recordings | Playwright (optional tool) | Screenshot probe; scratch-only recordings. |
| CLI args / IDs / time | `node:util` parseArgs, `crypto.randomUUID`, `Date` | Built-ins. |
| Logging | pino or JSONL events + console | Events are the audit trail; logger optional. |
| **Avoid** | SQLite/ORM/migrations, YAML, statechart/workflow engines, heavy UI frameworks, vector/graph DBs | Not needed at this scale. |

Atomic-write and JSONL helpers are small enough to own (temp+rename; append);
no `lowdb`/`fs-extra` needed.

---

## 10. Decision record

| ID | Decision | Choice | Rationale / notes |
|---|---|---|---|
| D1 | Build boundary | Clean reimplementation as `autofactory/` (factory3); factory2 is reference only | No backwards compatibility, legacy code, schema, RPCs, or tests. |
| D2 | Flow definitions | Repo JSON (`factory/flows/*.json`) + built-in TS | Versioned with target repo; zod-validated; no flow-editor UI in v1. |
| D3 | Autonomy source of truth | Capability grants + level presets (L0–L5) | Grants enforced; levels named presets; UI shows both. |
| D4 | LM runtime | `opencode` sessions only in v1 | Reuse session/continue/fork/context patterns; direct API adapter deferred. |
| D5 | Isolation & rollback | Branch per objective; worktree per exploration experiment; no containers in v1 | Roll back to last green commit on probe failure. |
| D6 | Feedback & gates | Voluntary reviews always available; blocking gates only where policy requires | Implicit signals also become feedback. |
| D7 | Cost & model ranking | Manual model catalogue (quality 0–100%, price, priority, enabled) + explicit routing modes; outcome stats shown only | No automatic/epistemological ranking. |
| D8 | First slice | Deterministic flow + probes + report (no LM) on a toy repo | Proves store, engine, observations, artifacts, status before autonomy/cost. |
| D9 | Naming | `Objective / Flow / Step / Grant / Dial / Observation` | Provisional; can rename before schema work. |
| D10 | Persistence | File-based JSON docs + JSONL logs (no SQLite) | Agility, inspectability, zero DB/migration tooling. |
| D11 | Artifact boundary | Designated repo paths for curated durable artifacts; scratch/ignored paths for others; video never committed | Curation via feedback; path guards + retention. |
| D12 | Dashboard view layer | Preact + htm (esbuild) recommended; vanilla fallback | Agile reactive views without JSX toolchain. |
| D13 | Operational granularity | Ends over means: minimal objective + optional flow plan; coarse step families; grants by scoped capability; gates at boundaries; dials at policy level only; proposals for growth | Avoids micromanaging while keeping enforcement/evaluation/routing/provenance precise. |
| D14 | Control models | One metamodel; `ControlModel` is a composable project/objective profile; four presets; manual selection + metrics comparison | Enables coarse-through-granular methodologies without schema forks or auto-selection. |
| D15 | Ease of use | Default path ≤ 3 actions with zero config/flow authoring; Simple UI + Advanced toggle; one Inbox per project; 4 presets; 2 gate modes; v1 all proposals human-approved | Keeps complexity in the engine/policy layer. |
| D16 | Zod v4 defaults | Defaults in constructors, not `.default()` on schemas | Zod v4 removed instance `.default()`. |
| D17 | File layout | Flat `packages/core/src/<module>.ts` | Simpler than nested directories; matches current implementation. |
| D18 | `Run` entity | Folded into `StepRun` (no separate `Run` table) | `StepRun.kind` distinguishes cmd/lm/probe/etc.; reduces schema surface. |
| D19 | Async gates | Non-blocking wait in single-threaded event loop; flow run marked `awaiting` | Resolves §4.5 vs §13 contradiction: async ≠ parallel. |
| D20 | Frugal routing escalation | Outcome-driven escalation on failure is allowed | Contradicts "no outcome-driven reordering" in §6.2; escalation is explicit, not silent preference learning. |

---

## 11. Phases / work packages

Each phase is independently shippable and testable. **Done** for a phase means:
`tsc --noEmit` clean, all phase tests pass, and the phase's "Verify" line is
satisfied. Phase bullets are the work to get there.

### Phase 0 — Scaffold and spike
- [x] **0.1** Create `autofactory/` package skeleton (backend, dashboard, core,
  tests, scripts) with TypeScript/tsx/vitest; base config. (done: commit
  `6eb5af7`)
- [x] **0.2** Implement tiny file-store helpers (atomic JSON write/read,
  JSONL append, workspace layout) and prove with a temp-dir test. (done)
- [x] **0.3** Spike a 3-step no-LM flow (`probe typecheck` → `gate` → `emit`)
  against a toy repo; validate checkpoint/resume layout. (done)
- [x] **0.4** Freeze metamodel glossary in `autofactory/README.md`; record naming
  (D9). (done)
- [x] **0.5** Review the schema/steps against §3.6 guardrails. (done)
- **Verify:** scaffold builds; store and spike tests pass; no LM configured.
  **Status: complete.** `tsc --noEmit` clean; 10/10 vitest tests pass.
  Backend CLI: `init <repo>` + `list`. Next: Phase 1.

### Phase 1 — Metamodel, store, policy (complete: commit `1614536`)
- [x] **1.1** zod schemas in `packages/core/src/types.ts`: Project, ControlModel,
  Objective, Grant, Dial, Policy, FlowDef/FlowRun/StepRun, Observation,
  Decision, Proposal, Artifact, Feedback, Usage, ModelProfile.
- [x] **1.2** Store loaders/writers for control models + per-objective JSONL
  logs in `packages/core/src/store.ts`. Startup scan (stale `running →
  interrupted`) per §2.
- [x] **1.3** `packages/core/src/policy.ts`: capability catalog, L0–L5 preset
  grant/dial/gate compilation, `authorize()`, `resolvePolicy()` with
  global→project→objective inheritance, `snapshotPolicy()`, `PRESETS`,
  `maxAutonomy`/`push` ceiling fields.
- [x] **1.4** Events/status emission: every store write appends to
  `events.jsonl`.
- [x] **1.5** Tests: `tests/policy.test.ts` + store log tests; 25/25 pass.
- **Verify:** unit suite green; `tsc --noEmit` clean. **Status: complete.**

### Phase 2 — Deterministic flow engine (no LM)
- [ ] **2.1** Extend `StepRun.type` enum: add `git`, `branch`, `loop`,
  `subflow`. Extend `flow.ts` handlers for `cmd` (done), `git` (new),
  `branch`, `loop`, `subflow`, `human` (pause/resume stub).
- [ ] **2.2** `packages/core/src/flows.ts`: built-in `verify` (done), plus
  `continue-plan-loop`, `commit-if-green`, `status-report`,
  `screenshot-report`, `supervise` skeletons. Repo JSON loader for
  `factory/flows/*.json`.
- [ ] **2.3** `packages/core/src/probes.ts`: probe registry + built-in parsers
  (typecheck/test/lint/build/git/plan.progress) + `Observation` emission +
  baseline diff helper.
- [ ] **2.4** Wire `authorize()` into `cmd` and `git` executors; denial →
  blocked step + event; `needs_approval` → `human` gate (D4 resolved:
  enforce now).
- [ ] **2.5** Default-path smoke: `init` → `objective` → `run verify` → report
  in 3 CLI actions, zero config, zero models. (done end-to-end; extend to
  cover `git` commit-if-green flow)
- [ ] **2.6** Unit + integration tests: validation, branch/loop caps, gates,
  resume, no-LM completion.
- **Verify:** toy-repo no-LM flow passes; default-path smoke passes; full suite
  green. **Status: in progress.**

### Phase 3 — LM ingredient and prompt library
- [ ] **3.1** Opcode adapter per §5.5 contract: session id capture, timeouts,
  stop, token usage extraction, error classification (transient vs coding).
- [ ] **3.2** `lm` step: prompt ingredient rendering, context ingredients
  (plan, diff, failing tests, trajectory, feedback), output contracts
  (progress line, JSON schema), provenance (prompt hash, ingredients, model,
  usage).
- [ ] **3.3** Prompt ingredient catalog with declared vars + contracts; port
  useful templates from factory2/workflow docs.
- [ ] **3.4** Built-in `continue-plan-loop` flow with session continue/fresh/
  fork, context-threshold behavior, progress derivation from reply/plan file.
- [ ] **3.5** Tests: lm contract success/failure/malformed output, transient
  errors, stop/timeout, session dispatch, loop continuation.
- **Verify:** plan loop works end-to-end with fake-opencode; no regression to
  no-LM flows.

### Phase 4 — Autonomy enforcement, gates, dials
- [ ] **4.1** Enforce `authorize()` in `cmd`/`git`/`lm`/budget/plan executors;
  denial → blocked step + event; `needs_approval` → `human` gate.
- [ ] **4.2** Gates: pause flow at required checkpoints; UI approve/reject;
  timeout policy; feedback/grant recorded.
- [ ] **4.3** RPCs + UI for policy/dials/levels, grant list/revocation; audit
  events.
- [ ] **4.4** Proposals: store `Proposal` rows (`pending|accepted|rejected`);
  RPC/UI inbox to accept/reject; actor/reason audit (v1: no auto-apply);
  enforce contract locks (acceptance/budget/constraints/grants cannot be
  weakened by an agent).
- [ ] **4.5** Tests: per-level allow/deny matrix; gate pause/resume; dial
  change mid-run; revoke stops next action; proposal accept/reject; contract
  lock rejection.
- [ ] **4.6** Control-model enforcement: gate resolution modes (`blocking`,
  `async`), interruption budget, project/objective model selection RPC+UI,
  mid-run switch audit; tests for each gate mode and ceiling clamp.
- **Verify:** L0–L3 scenarios on toy repo; default-deny destructive actions;
  autonomy ratchet works by grant changes without code/schema changes; gate
  modes behave per preset.

### Phase 5 — Economic awareness (manual model catalogue)
- [ ] **5.1** `models.json` catalogue + UI inline edit: enabled, priority,
  quality 0–100%, price, local/free, context window.
- [ ] **5.2** Metering: usage capture per LM step + cmd duration; `usage.jsonl`.
- [ ] **5.3** `budget.ts`: scoped budgets, spend check before LM step, warning
  threshold, exhaustion policies.
- [ ] **5.4** `router.ts`: `priority | frugal | balanced | quality` modes using
  manual quality/price + budget/capability filters; escalation on failure.
- [ ] **5.5** Visible stats: cost per task/objective, cost per accepted
  outcome, acceptance rate per model (display only).
- [ ] **5.6** Tests: token accounting, free/local pricing, budget stop/pause,
  each router mode, escalation, unknown-price behavior.
- **Verify:** fake-usage tests; Models page edits persist; default routing
  obeys manual priority.

### Phase 6 — Evaluation, artifacts, feedback, status UI
- [ ] **6.1** `evaluation.ts`: acceptance evaluation (probe criteria + optional
  review), baseline/after delta, evidence-class rules.
- [ ] **6.2** Artifacts + `reports.ts`: report packet, scratch store, designated
  repo paths, curation (`keep`/`discard`), video guard/retention, screenshots
  probe capture.
- [ ] **6.3** `feedback.ts`: voluntary feedback API/UI, implicit signals,
  feedback → context ingredient, curation events.
- [ ] **6.4** Derived status + snapshot/events; Objectives views, goal detail,
  per-project Inbox (gates + proposals + reviews + wake-up items), Control
  models page, artifact browser, intervention controls, budget/usage views.
- [ ] **6.5** Presentation profiles per control model (`sober/ambient/gameful/
  detailed`), flow-session/quest framing from opportunity notes, overnight
  wake-up digest; tests/headless smoke; docs/screenshots.
- [ ] **6.6** Control-model comparison metrics + project default/model switch
  UI (manual selection only; record model/version/hash on runs).
- [ ] **6.7** Simple/Advanced UI tiers with progressive disclosure; defaults
  for empty config; usability smoke (≤ 3 actions from fresh project to report).
- [ ] **6.8** Per-project Inbox isolation: items scoped to their project, never
  mixed; project switcher shows per-project pending counts; pending items
  persist until handled; switching preserves state.
- **Verify:** no-LM flow produces report + status; review card writes feedback;
  keep promotes to durable path; video stays scratch; status reflects
  probes/budget; presets render distinct interaction behavior.

### Phase 7 — Self-managing trajectories
- [ ] **7.1** `trajectory.ts`: decision log, bounded summary builder,
  no-progress/repeat-failure detectors.
- [ ] **7.2** `supervise` flow: continue/retry/replan/explore/backtrack/degrade/
  escalate; deterministic baseline + optional contracted LM replan step.
- [ ] **7.3** Branch/worktree experiment lifecycle under `exploration` +
  `robustness`; keep winner/discard loser with decision evidence.
- [ ] **7.4** L4/L5 scenarios: child objectives, dial/budget proposals inside
  bounds, escalation; strict caps.
- [ ] **7.5** Toy-repo acceptance suite: failure→backtrack, budget exhaustion,
  no-progress stop, exploration branch compare, human gate.
- [ ] **7.6** Overnight acceptance scenario: exception gates resolve `async`
  without blocking the queue, hard budget/window caps hold, wake-up digest
  lists results/proposals/artifacts, no external actions.
- **Verify:** acceptance suite deterministic with fake LM; full suite green.

### Phase 8 — Hardening, docs, release
- [ ] **8.1** Startup preflight/config checks (git, opencode, disk, writable
  data dir, artifact path guards); recovery for in-flows; retention.
- [ ] **8.2** Docs: README architecture/layout/flow language/dials/levels/
  control models/presets/gate modes/model catalogue/artifact curation/RPCs;
  completion notes here.
- [ ] **8.3** Full verification: `tsc --noEmit`, full vitest, headless smoke,
  screenshots, toy-repo acceptance (no-LM + with-LM).
- [ ] **8.4** Cleanup: dead code, duplicate helpers, unused deps.
- [ ] **8.5** Decide disposition of factory2/factory-archive (archive or keep
  as reference); autofactory becomes the active tool.
- [ ] **8.6** Usability acceptance (§12.3): fresh project ≤ 3 actions to report
  with no config/flow authoring; advanced controls hidden by default; single
  per-project Inbox; board shows running/needs-me/cost at a glance.

---

## 12. Usability & anti-overengineering
*(unchanged from prior version — kept as-is)*

### 12.1 The five-minute path (happy path first)
1. `autofactory init` in the repo (or "Add project" in UI): auto-detect verify
   commands from package scripts and default artifact paths; write a minimal
   `factory/project.json` with preset `balanced`. No required edits.
2. Create an objective: title/statement + suggested acceptance probe (accept
   the default or choose "human review"); everything else optional.
3. Pick a preset card (`interactive`, `flow`, `overnight`; last choice
   remembered) and press Run. A model is needed only if the flow uses LM.
4. Watch the Objectives board; handle that project's Inbox badge if present;
   read the report/artifacts at completion.

No flow JSON, pricing, dials, grants, or custom models are required to start.

### 12.2 Defaults and progressive disclosure
- **Defaults that make empty config work:** probe detection from package
  scripts; default artifact paths; default project preset `balanced`; budget
  defaults from preset; control model supplies autonomy/dials/gates; model
  selection falls back to priority order; unknown price → token budget only.
- **Simple UI (default):** Objectives board, goal summary, project Inbox,
  Run/Stop, report/artifacts, preset picker. **Advanced UI (toggle):** dials,
  grants, budgets, model prices/quality, flow JSON, control-model overrides,
  raw logs. Advanced settings never appear in the primary path.
- **Inbox is per project:** a project's Inbox is a view over pending items for
  that project's objectives (gates, proposals, reviews, overnight wake-up) —
  no cross-project merged queue, no global modal, no nagging badges elsewhere.
  The project switcher may show each project's pending count, but the user
  opens one project at a time and works it at their own pace. Pending items
  persist until handled; nothing auto-expires or auto-decides during
  `blocking`/`async` waits. Switching projects preserves each project's view,
  draft text, and scroll state. A project's `blocking` gate pauses only that
  flow run; other projects remain independently workable.
- **One-click escape hatches:** pause, stop, revoke grant, edit
  objective/plan, resume, switch preset. CLI mirrors core actions (`init`,
  `objective`, `run`, `status`) for scripted use.
- **No mandatory ceremony:** no plan file required, no flow authoring, no
  mandatory feedback, no mandatory pricing, no config beyond the repo path.
- **Visible dial groups:** rigor, exploration, oversight, thrift; robustness,
  creativity, curiosity, risk, and reporting stay under Advanced.

### 12.3 Anti-overengineering rules
- **Ship the vertical slice first.** Phases 0–2 must deliver: fresh project +
  built-in verify flow + report/status with zero config editing and zero
  models.
- **Only build what earns its place.** Add advanced features behind presets or
  the Advanced toggle; cut anything that does not change enforcement,
  evaluation, routing, provenance, or felt usability.
- **Caps in v1:** 4 presets (`interactive`, `balanced`, `flow`, `overnight`);
  2 gate modes (`blocking`, `async`); one quality score per model; all
  proposals human-approved; built-in control models only (project inline
  overrides allowed); no per-role model tuning; no generalized compute
  resources; no A/B worktree trials.
- **Deferred until proven needed:** custom named control models, bounded
  auto-apply of proposals/dials, per-role model quality, generalized resource
  drivers, model-trial forking, flow authoring UI, additional gate modes.
- **Usability acceptance tests (hard):**
  - Fresh-project smoke creates an objective and reaches a report in ≤ 3 user
    actions without editing a config file.
  - Every feature has a default or is invisible until Advanced.
  - No flow authoring is required at L0–L3 or for any preset.
  - An unfamiliar user can tell from the Objectives board what is running,
    what needs them (project Inbox), and what it cost.
  - Inbox items never leak across projects; switching projects preserves all
    pending items and local UI state; items never auto-expire or auto-decide.

---

## 13. Non-goals / deferred
- SQLite, ORM/migrations, relational queries (file store chosen).
- Backwards compatibility with factory2 APIs, schema, data, or tests.
- Multi-user auth, remote/cloud execution, distributed scheduler.
- Container sandboxing.
- Automatic model quality/ranking inference (manual 0–100% in UI for now).
- Automatic policy learning from feedback/routing.
- Rebuilding factory-archive prompt/orchestration internals.
- GPU/compute-provider drivers (schema-ready only).
- Parallel task execution (keep single-threaded pipeline).
- Committing video files; external publishing or communication.
- Per-step dial tuning, a gate on every step/diff, or requiring a pre-authored
  flow/work breakdown for L3+ objectives.
- Weakening objective acceptance criteria or hard constraints by an agent.
- Separate schemas/engines per control model, gamification that hides evidence
  or budget, automatic control-model selection from outcomes in v1, or any
  control model exceeding the project ceiling.
- Deferred from §12.3: custom named control-model files, bounded auto-apply
  of proposals/dials, per-role model quality, generalized compute/resource
  drivers, A/B model-trial forking, flow authoring UI, extra gate modes.

---

## 14. Open design decisions (cross individually when reached)

These are unknowns intentionally left unresolved. Do not block implementation
on them; decide each when the corresponding code is written. Defaults below
are the working positions until a decision is made.

| # | Decision | Where it surfaces | Status / default until clarified |
|---|---|---|---|
| D1 | Phase scope: is each bullet individually trackable, or is the phase "Verify" line the done-criteria? | All phase checklists | Settled: "Verify" line is done |
| D2 | File layout: nested or flat? | Every new module | Settled: Flat `packages/core/src/<module>.ts` |
| D3 | Zod v4 has no instance `.default()`. Constructor-placed defaults or rework schemas? | All zod schemas | Settled: Constructor-placed defaults |
| D4 | `authorize()` exists but must be wired into executors. Enforce now or ship unenforced first? | Flow executors | Settled: Enforce now (cmd/git) |
| D5 | Startup recovery (`running → interrupted`), JSONL retention/cap, orphan recovery: timing and behavior | Store + engine | **Fuzzy** — clarify through Phase 2 implementation spike; deferred to Phase 8 for full solution |
| D6 | Per-phase "complete" definition: machine-checkable checklist or free-form? | Every phase | Settled: "Verify" line + test count |
| D7 | Derived `Objective.status`: who computes it, when, from what inputs? | Status derivation | **Fuzzy** — manually set until `deriveStatus` is implemented in Phase 6 |
| D8 | Probe criteria: what field does `op`/`target` compare against? Expression language for gate `when`? | Acceptance + gates | **Fuzzy** — `exitCode == 0` comparison for now; expression language TBD in Phase 6 |
| D9 | Async gate + single-threaded: contradiction resolved how? | §4.5 vs §13 | Settled: `async` = non-blocking wait in event loop (not parallel) |
| D10 | Human step: pause/resume/approval API mechanism | `human` step | **Fuzzy** — creates `Proposal`, pauses flow (`awaiting`), resumes on inbox approval; API shape TBD in Phase 4 |
| D11 | Opcode adapter: what CLI/interface contract? | Phase 3 | **Fuzzy** — `opencode run --format json <session> "<prompt>"` JSON lines is a guess; validate via spike |
| D12 | `maxAutonomy`/`push` ceiling fields on Project schema | Project config | Settled: fields added to schema; enforcement TBD |
| D13 | `emit` scratch vs durable; curation flow | Artifacts | Settled: writes to objective dir (scratch); durable keep/discard deferred |
| D14 | Dashboard/UI scope and stack | §9 | **Fuzzy** — CLI is the interface; UI stack (Preact/htm vs vanilla) TBD in Phase 6 |
| D15 | Contract locks: run-time immutability mechanism for acceptance/budget/grants during a run | §3.5 | **Fuzzy** — store rejects writes to locked fields unless via accepted `Proposal`; enforcement granularity TBD in Phase 4 |
| D16 | Frugal routing escalation is outcome-driven despite "no outcome-driven reordering" | §6.2 | Settled: Escalation is explicit, not silent preference learning |
| D17 | Backtrack/branch/subflow: flow-run versions, saved checkpoints, experiment tracking | Phase 7 | Settled: Deferred; cursor-only resume for now |
| D18 | Report content: real evaluation-based report vs static emit | §7.4 | Settled: Static emit for smoke; real reports in Phase 6 |
| D19 | Step type system: `StepRun.type` is `z.string()` but `FlowDef.step.type` is an enum (`probe|gate|emit|cmd|lm|human`); plan adds `git|branch|loop|subflow` | Code vs plan, §5.1 | **Fuzzy** — unify type system or keep `StepRun.type` as string; add missing types to both schemas |
| D20 | `FlowRun.status` missing `'awaiting'` | §3.1, §4.5 | **Fuzzy** — add `'awaiting'` to schema for human-gate waits |
| D21 | `Project` missing `maxAutonomy`/`push` ceiling fields | §4.1, D12 | **Fuzzy** — fields described in plan but absent from `ProjectSchema` |
| D22 | `FlowRun.policy` never populated at flow-run start | §3.5 | **Fuzzy** — snapshot policy into `runFlow` |
| D23 | `authorize()` never called in flow executors | §4.1, D4 | **Fuzzy** — wire into `cmd`/`git`/`lm` handlers; denial → blocked step |
| D24 | Contract locks not enforced at store layer | §3.5, D15 | **Fuzzy** — `writeObjective` should reject locked-field writes during active runs unless via accepted `Proposal` |
| D25 | Event format `kind` vs `eventKind` inconsistency | store.ts | **Fuzzy** — `appendProposal`/`appendFeedback`/`appendArtifact` use `eventKind`; unify to `kind` |
| D26 | No working `git`/`branch`/`loop`/`subflow`/`human` handlers | §5.1, Phase 2 | **Fuzzy** — implement handlers or remove from step-type enum |
| D27 | `human` handler throws instead of pause/resume | §5.1, D10 | **Fuzzy** — implement Proposal-based pause (`awaiting`) and resume via inbox approval |
| D28 | Backend missing `status` command | §12.2 | **Fuzzy** — CLI has `init`/`objective`/`run`/`list`; `status` not implemented |
| D29 | Per-type step config validation | §5.1 | **Fuzzy** — `config` is `z.record(z.string(), z.unknown())`; no per-type validation (e.g. `cmd` needs `command`) |
| D30 | Resume idempotency for non-idempotent steps (`emit`, `git.commit`) | §5.3 | **Fuzzy** — if a step completes but flow crashes before marking done, resume re-runs it; define safe resume semantics |
| D31 | Cursor semantics with branch/loop | §5.1, §5.3 | **Fuzzy** — `cursor` is a single step ID; `branch` conditionally jumps and `loop` repeats; a single cursor may not capture execution state |
| D32 | `FlowRun.variables` flow between steps | §5.3 | **Fuzzy** — how variables are initialized, read, and written across steps; can step N read step N-2 output? |
| D33 | Probe handler doesn't write `Observation` | §5.2, §7.1 | **Fuzzy** — probe handler produces output but never calls `appendObservation`; who owns Observation emission? |
| D34 | Budget checking not wired into flow execution | §5.2, §6.2 | **Fuzzy** — spend check before LM steps is described but not implemented in flow.ts |
| D35 | `deriveStatus` timing and storage | §3.1, D7 | **Fuzzy** — §3.1 says recomputed on every store write but `writeObjective`/`writeFlowRun` don't call it; where and when is it computed? |
| D36 | `Observation.output` vs `StepRun.output` relationship | §5.2 | **Fuzzy** — probe results go into both; are they duplicated, linked, or does one reference the other? |
| D37 | `StepRun.kind` vs `type` naming | D18, code | **Fuzzy** — D18 says `StepRun.kind` distinguishes types; field is `type`. Unify naming. |

**Fuzzy decisions (D5, D7, D8, D10, D11, D14, D15, D19–D37):** deliberately unresolved; clarify through implementation spikes, not upfront speculation. When a fuzzy decision blocks the next module, run a spike, record the decision here, then implement.

**Plan-vs-code alignment:** D19–D28 are cases where the plan describes something the code doesn't yet reflect. Resolve these during Phase 2 implementation before adding new modules.

Working rule: no new module without a pinned path and a test that proves it;
enforcement (`authorize()`) before adding more unguarded executors.

---

## 15. Implementation conventions

- **File layout:** flat `packages/core/src/<module>.ts` (D17).
- **Schemas:** zod v4; defaults in constructors (D16); every entity validated
  on load and write.
- **Tests:** vitest against temp dirs/toy repos; every new module has a test
  that proves it.
- **Commits:** one logical change per commit; message body avoids backticks
  (shell interpolation hazard) — write long messages to a file and use
  `git commit -F`.
- **No LM in Phase 0–2:** the vertical slice must prove store, engine,
  probes, and report with zero models configured.
