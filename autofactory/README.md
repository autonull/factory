# Autofactory (factory3)

Control metamodel and adjustable-autonomy development plane. Greenfield
reimplementation — borrows ideas and proven algorithms from `factory2/` and
`factory-archive/`, but shares no code, schema, RPCs, or tests with them. No
backwards compatibility, no migrations, no legacy paths.

The active plan is the latest **`TODO*.md`** in this directory (currently
`TODO7.md`; `TODO5.md` holds the build order, parity checklist, decisions,
self-build bootstrap). `factory2/TODO4.md` is the full-vision reference and is
superseded for building.

## Metamodel glossary

| Entity | Purpose |
|---|---|
| `Project` | Repo path + control-model preset/overrides; one directory per project under `data/projects/<id>/`. |
| `Objective` | Outcome + acceptance criteria + budget + policy + autonomy level (L0–L5). Status is derived. |
| `FlowDef` | Reusable procedure: ordered steps of type `probe \| gate \| emit \| cmd \| lm \| human`. Built-in (TS) or repo JSON. |
| `FlowRun` | One execution/trajectory of a flow def: status, cursor, variables, per-step run records. |
| `StepRun` | One step execution: input/output/error, status, timestamps. |
| `ControlModel` | Named preset (L0–L5) over capability grants + dials; grants are the enforced source of truth. |
| `Grant` | Capability scope (`repo.read`, `repo.write`, `cmd.exec`, `git.commit`, …) with bounds. |
| `Observation` | Probe result with `evidenceClass` (`measured \| observed \| hypothesized \| asserted`) + source pointer. |
| `Decision` | Replan / retry / branch / backtrack / degrade / escalate; recorded in the decision log. |

## Core rules (from TODO4 §3)

- No field in the core metamodel unless it changes **enforcement, evaluation,
  routing, or provenance**. Everything describing *how* work is done belongs to
  a flow/plan or is a free-form note.
- `objective.flowPlan` is optional. At L0–L2 the user supplies it; at L3+ a
  planner step synthesizes it (recorded as `Decision` + `Artifact`).
- Autonomy is changed by level/grants, not by a different schema. Levels only
  **add** grants; any capability can be granted independently.
- Budgets are manual (tokens/USD/wallclock) with `onExhaustion =
  pause \| stop \| escalate`; model routing is manual (no automatic learning).
- `Run` is an internal execution record (process or LM call); shared streaming/
  stop/output handling.

## Workspace layout

```
autofactory/
  packages/core/src/   # types.ts, store.ts, flow.ts, index.ts (the metamodel + engine)
  apps/backend/src/    # main.ts — CLI entry (init, list)
  tests/               # vitest suites
  data/                # runtime store (default; configurable via AUTOFACTORY_DATA_DIR)
    projects/<id>/project.json
    projects/<id>/objectives/<oid>/objective.json
    projects/<id>/objectives/<oid>/flow-runs/<rid>/flow-run.json
    projects/<id>/objectives/<oid>/flow-runs/<rid>/steps/<stepId>.json
    events.jsonl
    models.json
<repo>/factory/flows/*.json   # repo flow definitions (versioned with the target repo)
```

## Scripts

- `pnpm typecheck` — `tsc --noEmit`
- `pnpm test` — vitest
- `pnpm factory` — `tsx apps/backend/src/main.ts` (CLI: `init <repo-path> \| list`)

Set `AUTOFACTORY_DATA_DIR` to relocate the runtime data directory.

## Naming (D9)

Directory/entity ids are kebab-case slugs: `auth-lib`, `nlnet-pet-2027`. The
`id` field must match its directory name.
