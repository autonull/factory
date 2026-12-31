# Autofactory (factory3)

Project control plane on a small metamodel: register repos, create objectives
with acceptance criteria, run deterministic + LM flows, verify with probes, and
watch/intervene from a dashboard. Built from scratch in `autofactory/` (no code,
schema, RPCs, or tests shared with `factory2`).

**Cutover (TODO8):** autofactory is the active tool. Root `pnpm factory*`
scripts (`factory`, `factory:serve`, `factory:verify`, ...) point here;
`factory2/` and `factory-archive/` are reference only.

## Quick start

```bash
cd autofactory
pnpm verify                                  # tsc --noEmit && vitest run
pnpm factory init /path/to/repo              # register a project (seeds models.json from AUTOFACTORY_MODEL)
pnpm factory objective <proj> <id> "<title>" [--plan TODO.md | --prompt "..." | --preset <id>] [--probe verify] [--dispatch continue|fresh|fork] [--autonomy L0..L5] [--autonomy-preset interactive|balanced|flow|overnight] [--routing-mode priority|frugal|balanced|quality] [--quality-floor 60] [--max-iterations 10] [--max-attempts 1] [--deadline YYYY-MM-DD]
pnpm factory run <proj> <id> [flow-id]       # execute objective; flow-id supervise runs deterministic baseline (+ optional replan)
pnpm factory status <proj> <id> [--json]
pnpm factory preflight <repo>                # git/opencode/data dir/disk/artifact-path checks
pnpm factory models [--sync] [--enable <id>] [--order <id1>,<id2>,...] [--max-concurrency <id>:<n>] # inspect/sync/reorder model profiles (data/models.json); set maxConcurrency
pnpm factory cleanup [proj] [--keep-runs N] [--keep-logs N]  # bounded retention cleanup
pnpm factory serve --port 8093               # HTTP + WebSocket dashboard
```

Environment:

- `AUTOFACTORY_DATA_DIR` — runtime store directory (default `./data`).
- `AUTOFACTORY_MODEL` — model id (`provider/model`); used by `init` seeding and
  by the LM adapter when set (else first enabled `data/models.json` profile).
- `AUTOFACTORY_TIMEOUT_MS` — LM child timeout (default 1 800 000 ms; a timeout
  is retried once on the same session without cooling the model).
- `AUTOFACTORY_FIRST_OUTPUT_TIMEOUT_MS` — first-output watchdog timeout (default
  300 000 ms, never less than `AUTOFACTORY_TIMEOUT_MS`; triggers timeout with
  `watchdog: 'first-output'` if no text output received).
- `AUTOFACTORY_STALL_TIMEOUT_MS` — stall watchdog timeout (default 300 000 ms,
  never less than `AUTOFACTORY_TIMEOUT_MS`; resets on any stdout/stderr byte;
  triggers timeout with `watchdog: 'stall'` on prolonged silence).
- `AUTOFACTORY_PORT` — server port (default 8093, loopback only).
- `AUTOFACTORY_OPENCODE_BIN` — opencode binary override (used when a flow step
  does not set `config.binary`; tests use the fake fixture).
- `AUTOFACTORY_RETRY_DELAY_MS` — bounded delay before auto-retrying a failed
  plan objective (default 1000 ms; backoff scales with attempt number).
- `AUTOFACTORY_COOLDOWN_SEC`, `AUTOFACTORY_LM_MAX_ATTEMPTS`,
  `AUTOFACTORY_COOLDOWN_WAIT_MAX_MS` — per-iteration LM retry/cooldown bounds
  (defaults 60 s, 3 attempts, 65 s wait).

## Dashboard (UI)

`pnpm factory serve` → `http://127.0.0.1:8093`:

- **Projects** — portfolio summary stats, search/filter by project/objective
  and status (persisted in `localStorage` with Clear); keyboard shortcuts
  (`/` search, `n` new objective, `g` then `p/t/i/a/m` navigate); project cards
  with Settings/Health shortcuts; add a project;
  queue a new objective (id, title, plan path or prompt/preset, probe,
  autonomy preset, max iterations/attempts); collapsible project settings
  (name, repoPath, ceiling, push, artifacts dir/retention) and project health
  (preflight). The runner executes objectives FIFO and recovers unfinished
  draft/active objectives on restart.
- **Objective detail** — structured heading/meta (plan/prompt, probe,
  autonomy, bounds, routing, quality floor, budget), status badge and plan
  progress bar; session/model metadata, effective policy, trajectory summary
  (attempts/usage/decisions), live LM output stream with follow/copy/clear
  controls, **Approve gate / Retry / Stop / Remove / Archive / Delete** controls
  (archive moves the objective folder under the project archive; delete
  requires explicit confirmation), Runs (with step
  statuses/errors/counts) / Observations / Report (copy / download `.md`) /
  Decisions / Artifacts / Feedback tabs. URL hash deep links preserve project/objective/tab on reload.
- **Runner** — header shows live current objective and queue; projects sort
  awaiting/failed objectives first; graceful stop keeps the active objective
  resumable; failed plan objectives auto-retry within `maxAttempts`.
- **Errors** — connection/RPC failures appear in a persistent dismissible
  banner; success actions still use transient toasts.
- **Layout** — responsive single-column mobile stacking, labeled accessible
  form fields, and clear dark-theme hierarchy with mono styling for data.
- **Timeline** — unified timeline of objective deadlines and recent events
  across all projects, grouped by date; filters for search, type (deadline,
  objective, run/step, proposal, artifact, feedback, observation, decision,
  usage, project, other), project, and time range (upcoming, 24h, 7d, 30d);
  deadline items show overdue/urgency and status indicators. Set an optional
  deadline when queuing an objective.
- **Inbox** — per-project proposals and human gates; create a pending
  non-gate proposal (objective, kind, reason, before/after JSON) and accept/reject with
  reason (gate proposals resume or abandon the paused flow).
- **Models** — list `data/models.json` (provider, cooldown), fetch ids from
  `opencode models`, add with labeled fields, inline edit
  quality/priority/context/price/enabled with save feedback, reorder, toggle,
  remove. Shows a fallback readiness warning (`⚠️ only N enabled non-cooling model(s); no fallback available`) when fewer than two enabled non-cooling models exist.
- **Activity** — live event stream (all events appended to `events.jsonl`).

## Observability & Resilience (TODO17)

### Token Accounting

Real `opencode run --format json` emits `step_finish.part.tokens` as an object
`{input, output, reasoning, cache:{read,write}}` plus optional `part.cost`.
Autofactory now parses both object and legacy numeric token shapes, sums all
fields into `Usage.tokens`, and passes `cost` through to `Usage.usd`. The
`OpencodeResult` includes `usd: number | undefined`. Usage entries recorded
by `planloop.ts` and `flow.ts` include the `usd` field for accurate cost
reporting in `report.md`.

### Stream Watchdogs

Two watchdogs complement the overall `AUTOFACTORY_TIMEOUT_MS`:

- **First-output watchdog** (`AUTOFACTORY_FIRST_OUTPUT_TIMEOUT_MS`, default
  300 s, never shorter than overall timeout): fires if no text output is
  received within the configured time. Classified as `timeout` with
  `raw.watchdog = 'first-output'`.
- **Stall watchdog** (`AUTOFACTORY_STALL_TIMEOUT_MS`, default 300 s, never
  shorter than overall timeout): resets on any stdout/stderr byte; fires on
  prolonged silence. Classified as `timeout` with `raw.watchdog = 'stall'`;
  tracks `stallCount`. Both watchdogs record gap telemetry
  (`GapTelemetry: {gapMs, sinceEvent, bytes}`) for each inter-chunk delay,
  included in `error.raw.gaps` on timeout.

Watchdog timeouts retry once on the same session (same as overall timeout
behavior).

### Session Safety

Session IDs from failed runs are **not adopted** when the error type is
`provider`, `unknown`, `not-found`, `parse`, or `killed`. The previous
session ID is preserved and a `Decision` (type `retry`, reason includes
"rejected session ...") is recorded. Timeout errors (`timeout`) adopt the
session ID for retry (existing behavior); context-limit errors (`context`)
clear the session for fresh dispatch (existing behavior).

### Fallback Readiness Warning

`preflight` and the Models UI now report a warning when fewer than two
enabled non-cooling models exist (`⚠️ only N enabled non-cooling model(s);
no fallback available`). The preflight check still passes (`ok: true`) —
it is informational only.

WebSocket RPC at `/ws` (JSON `{id, method, params}`): `snapshot.get`,
`project.list`, `project.add`, `project.update`, `project.info`,
`preflight.get`, `task.add`, `task.retry`,
`task.stop`, `task.remove`, `task.archive`, `task.delete`, `run.list`, `observation.list`, `report.read`,
`event.list`, `prompt.presets`, `policy.effective`, `gate.resume`,
`proposal.list`, `proposal.add`, `proposal.accept`, `proposal.reject`, `artifact.list`,
`artifact.add`, `artifact.curate`, `artifact.prune`, `feedback.list`,
`feedback.add`, `trajectory.get`, `runner.status`, `step.list`, `cleanup.run`,
`model.list`, `model.add`, `model.setEnabled`, `model.remove`, `model.fetch`,
`model.sync`, `model.update`, `model.reorder`.

## Flow engine

- Step handlers in `flow.ts`: `probe`, `gate`, `emit`, `cmd`, `lm`, `human`.
  The `human` step records a pending gate `Proposal`, pauses the flow and sets
  the objective `awaiting`; the runner continues other queued objectives.
  `gate.resume` approves (resumes the stored FlowDef) or rejects (abandons
  and records feedback).
- Checkpoint/rewrite `flow-run.json` and `steps/<stepId>.json` per step;
  resume skips completed steps.
- `continue-plan-loop` (`planloop.ts`): `lm (continue-plan prompt) →
  plan.progress probe → repeat` until plan checkboxes complete or
  `maxIterations`. Each iteration is `lm-i` / `probe-i`; observations, usage,
  session id, report and objective status are recorded. Full prompt on
  iteration 1, delta prompt (`next`, `done/total`, branch, dirty, last verify)
  after. Guard (`guards.ts`) prevents unchecking items, removing plan items, or
  deleting/shrinking tests. Context-limit errors retry fresh; timeouts retry
  same session; a failed model cools for a bounded, abortable wait and retries
  within the attempt bound with retry/degrade decisions. The rigor dial runs
  configured required probes (`typecheck`/`test`/`lint`) before completion; the oversight dial adds policy
  gates; crossing 80% of the model context window starts the next iteration in
  a fresh session (`Decision` degrade).
- `prompt` (`flows.ts`): single `lm` step with `config.prompt` for prompt
  objectives; `prompt.presets` provides ported templates (continue-plan,
  continue-plan-agents, refactor, cleanup, profile, revise-plan, ui-ux).
- `supervise` (`supervise.ts`): deterministic baseline probes; optional one
  contracted LM replan when the baseline fails and a prompt is provided;
  records replan/escalate decisions and writes `report.md` (`run <proj> <id>
  supervise`). `trajectory.ts` aggregates runs/steps/observations/decisions/
  usage/proposals/artifacts/feedback (`trajectory.get`); `supervise.ts`
  provides no-progress/repeat-failure detectors with bounded
  retry→replan→backtrack→degrade→stop rules; `experiments.ts` creates isolated
  git worktrees, compares probe results and records keep/discard `branch`
  decisions.
- `verify` (`flows.ts`): deterministic typecheck probe → gate → report, no LM.

## Model catalogue and routing

`data/models.json` — array of `ModelProfile` (`id`, `provider`, `quality`,
`price`, `enabled`, `priority`, `contextWindow`, `cooldownUntil`). Routing
modes: `priority` (current), `frugal` (cheapest above `qualityFloor`),
`balanced` (quality per price), `quality` (highest quality); filtered by
enabled/cooldown/context/budget. The mode comes from `objective.routingMode`
or the `thrift` dial (0→quality, 1→balanced, 2→frugal). An LM failure cools
the model and records a `Decision`/`Usage`. Model ids are full
`provider/model` strings.

### Model ordering examples

```bash
# Set priority order: #1 ultra, #2 super, then the rest
pnpm factory models --order "nvidia/nvidia/nemotron-3-ultra-550b-a55b,kilo/nvidia/nemotron-3.5-super-vl:free"

# Set maxConcurrency for a model (default 1)
pnpm factory models --max-concurrency "provider/model:2"

# Combine with --sync and --enable: sync from opencode, enable a model, then reorder
pnpm factory models --sync --enable "p/m1" --order "q/m3,p/m2,p/m1"
```

### Concurrency model (TODO18 L1–L2)

**Per-project lanes (L1):** Each project has its own independent queue (lane). A project runs at most one objective at a time; different projects run concurrently. The legacy global `current`/`queue` view is preserved for compatibility; the new `runner.status.lanes` array exposes per-project state.

**Model concurrency slots (L2):** Each model profile has an optional `maxConcurrency` (default 1, positive integer). A shared process-wide slot pool keyed by data root tracks available capacity. When an LM step starts:

1. Acquire a slot for the chosen model (or fall back to next enabled, non-cooling model with a free slot).
2. If all usable models are saturated, wait in FIFO order until a slot frees (abortable; bounded by `cooldownWaitMaxMs`).
3. Release the slot on success, error, abort, or timeout (always in `finally`).
4. Record a `Decision` when waiting > 100 ms for a slot or falling back due to saturation.

**Effective parallelism:** Total concurrent LM executions across all projects is bounded by the sum of `maxConcurrency` of enabled, non-cooling models. With default `maxConcurrency: 1` on two models, two projects can run LM steps in parallel; a third waits. Same-project objectives remain serial.

**Configuration example** (`data/models.json`):

```json
[
  { "id": "nvidia/nvidia/nemotron-3-ultra-550b-a55b", "provider": "nvidia", "quality": 95, "enabled": true, "priority": 0, "maxConcurrency": 2, "schemaVersion": 2 },
  { "id": "kilo/nvidia/nemotron-3.5-super-vl:free", "provider": "kilo", "quality": 80, "enabled": true, "priority": 1, "maxConcurrency": 1, "schemaVersion": 2 }
]
```

This gives 3 total slots: two on the ultra model, one on super. Up to three LM steps across different projects can execute simultaneously.

## Artifacts, reports, feedback

- Artifacts (`artifacts.ts`): durable paths under project `artifacts.dir`
  (default `artifacts/` in the repo), scratch under the objective's
  `scratch/`; `keep` curation, `artifact.prune` retention, and video
  recordings are never durable (never committed).
- `report.md` includes plan progress, probe before/after, diffstat, usage vs
  budget, and artifact references.
- Feedback (`feedback.add`/`list`) records review verdicts/ratings/comments
  and implicit signals; recent feedback is rendered into continue-plan prompts.

## Hardening & archive

- `preflight` (`preflight.ts`, CLI `preflight`) checks git, optional repo git
  state, opencode binary, writable data dir, free disk space, and artifact path
  guards (durable paths inside the repo).
- `cleanup` (`retention.ts`, CLI/RPC `cleanup.run`) prunes old flow run dirs,
  output logs and stale scratch files with bounded keep counts; active
  objectives are skipped and durable artifacts plus JSONL audit logs are kept.
- `factory2/` and `factory-archive/` are reference only; autofactory is the
  single active tool and root `pnpm factory*` scripts point here.

## Metamodel

| Entity | Purpose |
|---|---|
| `Project` | Repo path + ceilings (`maxAutonomy`, `push`); directory `data/projects/<id>/`. |
| `Objective` | Outcome + acceptance (`{probe, op, target}`) + `planPath`/`prompt` + `routingMode`/`qualityFloor` + budget + autonomy + `autonomyPreset` + `sessionId`; status `draft/active/blocked/awaiting/achieved/failed/abandoned`. |
| `FlowDef` / `FlowRun` / `StepRun` | Procedure, one execution, per-step execution record. |
| `Observation` | Probe result with `evidenceClass` (`measured/observed/…`) + source. |
| `Decision` | replan/retry/degrade/escalate etc. with reason. |
| `Policy` / `Grant` / `Dial` / `ControlModel` | Capability grants, L0–L5 presets, dials; snapshot stored on `FlowRun.policy`. |
| `Proposal` | Pending/accepted/rejected flow/grant/budget/dial/objective proposal with actor/reason audit. |
| `Artifact` | Report/screenshot/recording/log metadata (durable vs scratch, keep, retention). |
| `Feedback` | Voluntary/implicit signal (verdict/rating/comment; rejections recorded as feedback; included in plan-loop prompts). |
| `Usage` | Tokens/seconds per LM step. |

Rules: core fields only when they change enforcement/evaluation/routing/
provenance; autonomy changes by grants/presets, not schema. Agent proposals
that weaken acceptance/budget/grants/ceilings are rejected (`contracts.ts`).

## Core layout

```
autofactory/
  packages/core/src/
    types.ts       zod schemas + constructors (zod v4; defaults in constructors)
    store.ts       atomic JSON + JSONL logs, event listeners, layout
    events.ts      in-process bus over store events (feeds WS)
    flow.ts        deterministic flow engine + probe/gate/emit/cmd/lm handlers
    flows.ts       built-in verify flow
    plan.ts        TODO*.md checkbox parsing / progress
    probes.ts      probe registry + package.json auto-detect + plan.progress
    prompts.ts     continue-plan + continue-plan-delta templates
    opencode.ts    `opencode run --format json` adapter (stream, session, timeout, errors)
    models.ts      ModelProfile load/save/seed, resolve, cooldown router
    planloop.ts    continue-plan-loop procedure (LM + plan.progress loop)
    guards.ts      self-grading guard baseline/check (plan + tests)
    evaluation.ts  acceptance evaluation from observations
    contracts.ts   autonomy ceilings + contract-lock checks
    artifacts.ts   artifact registry, durable/scratch paths, curation, retention
    reports.ts     report.md writer (probes, diffstat, usage, artifacts)
    trajectory.ts  objective trajectory summary builder
    supervise.ts   detectors, bounded supervision rules, supervise procedure
    experiments.ts worktree experiments + probe comparison decisions
    preflight.ts   git/opencode/data dir/disk/artifact path checks
    retention.ts   bounded cleanup of old runs, logs and scratch files
    runner.ts      FIFO runner, recovery, graceful stop, auto-retry
    server.ts      Fastify HTTP + WS RPC + dashboard route
    dashboard.html single-file vanilla UI
  apps/backend/src/main.ts   CLI: init, objective, run, status, list, serve
  tests/                     vitest suites (38 files) + fake-opencode fixture
  data/                      runtime state (ignored; projects, events, models.json)
```

## Self-host verification (S4–S7)

**Clean-shell verification**: Run `pnpm verify` in a shell **without**
`AUTOFACTORY_MODEL` set. The test suite provides a deterministic fake model
via `tests/setup.ts`. Probes run in isolated environments (S4 strips
`AUTOFACTORY_MODEL` from spawned probe children).

**Model ordering**: Set priority #1 (ultra) and #2 (super) so S2 fallback can
route around cooling/unavailable models without `AUTOFACTORY_MODEL` override:

```bash
pnpm factory models --order "nvidia/nvidia/nemotron-3-ultra-550b-a55b,kilo/nvidia/nemotron-3.5-super-vl:free"
```

**Self-host command shape** (no env override):

```bash
cd /home/me/bizagent/autofactory
pnpm factory models --order "nvidia/nvidia/nemotron-3-ultra-550b-a55b,kilo/nvidia/nemotron-3.5-super-vl:free"
pnpm factory objective autofactory todo16 "TODO16 self-host reliability" \
  --plan TODO16.md --probe verify --max-iterations 6
pnpm factory run autofactory todo16
```

Or `pnpm factory serve` and queue from the dashboard Models view.

**Verification**: `pnpm verify` green (38 files / 296 tests after S4–S6).

---

## Plans

`TODO5.md` (factory2 parity + metamodel), `TODO6.md` (loop hardening),
`TODO7.md` (acceptance + dashboard Models), `TODO8.md` (cutover + prompt
objectives/presets/model edit), `TODO9.md` (autonomy dials/routing/rigor/
context threshold), `TODO10.md` (gates/proposals/Inbox/contracts) are complete;
all checkboxes ticked and verified. Self-host runs (`complete-todo7`,
`complete-todo8`, `complete-todo9`, `complete-todo10`) reached `achieved`.
`TODO11.md` (artifacts/reports/feedback), `TODO12.md` (trajectory/supervise),
`TODO13.md` (hardening & archive), `TODO14.md` (unattended plan transition +
daily-driver polish), `TODO15.md` (UI/UX audit and polish) are complete; the
full roadmap TODO5–TODO15 is ticked and verified. Self-host runs
(`complete-todo7` ... `complete-todo13`, `todo14`, `todo15`) reached `achieved`.
`HANDOFF.md` snapshots the TODO13 milestone; numbered `OC_TODO*.md` handoffs
carry later rounds. `factory2/TODO4.md` is the full-vision reference.

## Naming

Kebab-case slugs for projects/objectives/flows (`auth-lib`, `fix-types`);
`id` matches its directory name. Model ids are `provider/model` strings.
