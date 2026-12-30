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
pnpm factory objective <proj> <id> "<title>" [--plan TODO.md | --prompt "..." | --preset <id>] [--probe verify] [--dispatch continue|fresh|fork] [--autonomy-preset interactive|balanced|flow|overnight] [--routing-mode priority|frugal|balanced|quality] [--quality-floor 60]
pnpm factory run <proj> <id>                 # execute objective (prompt step, or LM loop when --plan set)
pnpm factory status <proj> <id> [--json]
pnpm factory serve --port 8093               # HTTP + WebSocket dashboard
```

Environment:

- `AUTOFACTORY_DATA_DIR` — runtime store directory (default `./data`).
- `AUTOFACTORY_MODEL` — model id (`provider/model`); used by `init` seeding and
  by the LM adapter when set (else first enabled `data/models.json` profile).
- `AUTOFACTORY_TIMEOUT_MS` — LM child timeout (default 1 800 000 ms; a timeout
  is retried once on the same session without cooling the model).
- `AUTOFACTORY_PORT` — server port (default 8093, loopback only).
- `AUTOFACTORY_OPENCODE_BIN` — opencode binary override (used when a flow step
  does not set `config.binary`; tests use the fake fixture).

## Dashboard (UI)

`pnpm factory serve` → `http://127.0.0.1:8093`:

- **Projects** — list projects and their objectives; add a project; queue a new
  objective (id, title, plan path or prompt/preset, probe, autonomy preset).
  The runner executes it FIFO.
- **Objective detail** — status, plan/probe, session/model/plan metadata,
  effective policy (level/preset/grants/dials/gates), live LM output stream,
  **Retry** and **Stop** controls, Runs / Observations / Report tabs.
- **Models** — list `data/models.json` (provider, priority, quality, price,
  cooldown), fetch ids from `opencode models`, add, edit quality/priority,
  reorder, enable/disable, remove.
- **Activity** — live event stream (all events appended to `events.jsonl`).

WebSocket RPC at `/ws` (JSON `{id, method, params}`): `snapshot.get`,
`project.list`, `project.add`, `project.info`, `task.add`, `task.retry`,
`task.stop`, `task.remove`, `run.list`, `observation.list`, `report.read`,
`event.list`, `prompt.presets`, `policy.effective`, `model.list`, `model.add`,
`model.setEnabled`, `model.remove`, `model.fetch`, `model.update`,
`model.reorder`.

## Flow engine

- Step handlers in `flow.ts`: `probe`, `gate`, `emit`, `cmd`, `lm`.
- Checkpoint/rewrite `flow-run.json` and `steps/<stepId>.json` per step;
  resume skips completed steps.
- `continue-plan-loop` (`planloop.ts`): `lm (continue-plan prompt) →
  plan.progress probe → repeat` until plan checkboxes complete or
  `maxIterations`. Each iteration is `lm-i` / `probe-i`; observations, usage,
  session id, report and objective status are recorded. Full prompt on
  iteration 1, delta prompt (`next`, `done/total`, branch, dirty, last verify)
  after. Guard (`guards.ts`) prevents unchecking items, removing plan items, or
  deleting/shrinking tests. Context-limit errors retry fresh; timeouts retry
  same session. The rigor dial runs configured required probes
  (`typecheck`/`test`/`lint`) before completion; the oversight dial adds policy
  gates; crossing 80% of the model context window starts the next iteration in
  a fresh session (`Decision` degrade).
- `prompt` (`flows.ts`): single `lm` step with `config.prompt` for prompt
  objectives; `prompt.presets` provides ported templates (continue-plan,
  continue-plan-agents, refactor, cleanup, profile, revise-plan, ui-ux).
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

## Metamodel

| Entity | Purpose |
|---|---|
| `Project` | Repo path; directory `data/projects/<id>/`. |
| `Objective` | Outcome + acceptance (`{probe, op, target}`) + `planPath`/`prompt` + `routingMode`/`qualityFloor` + budget + autonomy + `autonomyPreset` + `sessionId`; status `draft/active/blocked/awaiting/achieved/failed/abandoned`. |
| `FlowDef` / `FlowRun` / `StepRun` | Procedure, one execution, per-step execution record. |
| `Observation` | Probe result with `evidenceClass` (`measured/observed/…`) + source. |
| `Decision` | replan/retry/degrade/escalate etc. with reason. |
| `Policy` / `Grant` / `Dial` / `ControlModel` | Capability grants, L0–L5 presets, dials; snapshot stored on `FlowRun.policy`. |
| `Usage` | Tokens/seconds per LM step. |

Rules: core fields only when they change enforcement/evaluation/routing/
provenance; autonomy changes by grants/presets, not schema.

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
    reports.ts     report.md writer
    runner.ts      FIFO runner, cancellation/abort, startup heal
    server.ts      Fastify HTTP + WS RPC + dashboard route
    dashboard.html single-file vanilla UI
  apps/backend/src/main.ts   CLI: init, objective, run, status, list, serve
  tests/                     vitest suites (29 files) + fake-opencode fixture
  data/                      runtime state (ignored; projects, events, models.json)
```

## Plans

`TODO5.md` (factory2 parity + metamodel), `TODO6.md` (loop hardening),
`TODO7.md` (acceptance + dashboard Models), `TODO8.md` (cutover + prompt
objectives/presets/model edit), `TODO9.md` (autonomy dials/routing/rigor/
context threshold) are complete; all checkboxes ticked and verified. Self-host
runs (`complete-todo7`, `complete-todo8`, `complete-todo9`) reached `achieved`.
`TODO10.md` (gates/proposals/Inbox) is next; see `OC_TODO10.md`.
`factory2/TODO4.md` is the full-vision reference.

## Naming

Kebab-case slugs for projects/objectives/flows (`auth-lib`, `fix-types`);
`id` matches its directory name. Model ids are `provider/model` strings.
