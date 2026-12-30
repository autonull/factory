# OC_TODO9.md — OpenCode handoff: autonomy that bites

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-30.

> `OC_TODO9.md` is the briefing/context for a fresh OpenCode session. It is
> not a factory plan (`plan.ts findTodoPlans` matches `TODO*.md`). `TODO9.md`
> is the short executable checkbox plan consumed by `continue-plan-loop`.
> Tick slices there as they are verified.

## 1. Mission

TODO8 cutover is complete: autofactory is the active tool, root `pnpm factory*`
scripts point here, legacy factory2 is stopped and reference only. Next:
implement **TODO9 — Autonomy that bites (P1)** in small verified slices.
Use only model `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (git branch `main`).
- Gate: `pnpm verify` = `tsc --noEmit && vitest run` (green).
- Completed plans: `TODO5.md` (14/14), `TODO6.md` (4/4), `TODO7.md` (3/3),
  `TODO8.md` (5/5). Self-host objective for TODO8 reached `achieved`.
- Runtime data (`data/`, gitignored): `models.json` holds only the policy
  model; `data/projects/autofactory/...` holds self-host objectives.
- CLI: `pnpm factory ...` (`init`, `objective`, `run`, `status`, `list`,
  `serve [--port 8093]`). Root scripts: `pnpm factory:serve`,
  `pnpm factory:verify`, `pnpm factory:test`, etc.
- Root workspace `/home/me/bizagent` keeps grant-workspace files intact.

## 3. Ground rules

Follow `autofactory/AGENTS.md` and TODO8's ground rules:

- one verified slice per commit; do not start the next until `pnpm verify` is
  green; tick the checkbox in `TODO9.md` in the same commit;
- add/update tests; never weaken/delete tests or edit acceptance to pass;
- flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
- commit message via file + `git commit -F` when backticks appear;
- stay inside `autofactory/`; no push, no external communication.

## 4. TODO9 scope — autonomy that bites (P1)

`policy.ts` already has grants, L0–L5 presets, dials,
`compileControlModel`, `resolvePolicy`, `authorize`; `flow.ts` snapshots
`compileControlModel(autonomy)` into `FlowRun.policy`, enforces `cmd.exec`
allowlist and `lm` post-run `repo.write` diff scope. Dials are not wired yet.

### T1 — thrift routing modes
- Add routing modes in `models.ts` / `planloop.ts`: `priority` (current),
  `frugal` (cheapest above a manual quality floor), `balanced` (quality per
  cost), `quality` (highest quality within budget).
- Use `ModelProfile` quality/price; filter by enabled/budget/context.
- Source dial: `thrift` in `FlowRun.policy.dials` or objective override.
- Tests: one per routing mode (pure router tests + planloop selection test).

### T2 — rigor and oversight enforcement
- `rigor` → required probes before completion (`typecheck` / `test` / `lint`).
- `oversight` → gate set (e.g. required human/commit gates).
- `exploration` etc. may remain accepted config until used.
- Tests: each dial effect on completion/gating; no enforcement when dial low.

### T3 — autonomy preset UI and effective policy
- UI preset selector (`interactive/balanced/flow/overnight`);
  objective override (`autonomyPreset` or `policyOverride` field).
- Show effective grants/dials/level in objective detail; persist on objective
  or project.
- Tests: RPC persists override; UI markers; effective policy shown.

### T4 — deferred A4 context-threshold auto-fresh (optional)
- Read tokens from adapter result/model `contextWindow`; when exceeded, next
  iteration uses fresh session (plan state is on disk).
- Else document deferral to TODO10+ in this handoff and `TODO9.md`.

### T5 — verification and handoff
- `pnpm verify`; UI smoke via `pnpm factory serve`; self-host TODO9 ends
  `achieved`; update `README.md`; generate `OC_TODO10.md` from the roadmap
  below.

## 5. Deferred roadmap (from OC_TODO8)

### TODO10 — Gates, proposals, per-project Inbox (P2)
Human/async gate step (pause `awaiting`, resume via RPC/UI); proposal store
(pending/accepted/rejected) + per-project Inbox + accept/reject audit; rejections
become feedback; contract locks/ceilings (no weakened acceptance/budget/grants/
ceilings, `maxAutonomy`/`push: false`). No auto-decide/expire.

### TODO11 — Artifacts, reports, feedback (P3)
Artifact metadata registry (artifacts.jsonl), durable vs scratch paths,
keep/discard curation, video never committed, retention; screenshot probe and
report packet improvements (probe before/after, diffstat, budget/usage,
artifacts); report rendering in UI; feedback review cards/verdicts, implicit
signals, feedback → prompt context.

### TODO12 — Trajectory / supervise (P4)
Trajectory summary builder; no-progress/repeat-failure detectors; bounded
retry/replan/backtrack/degrade rules; `supervise` flow (deterministic baseline,
optional contracted LM replan); branch/worktree experiments last with
isolation, probe comparison, keep/discard decision evidence.

### TODO13 — Hardening & archive (P5)
Preflight (git/opencode/disk/writable data dir/artifact path guards), log/run
retention, cleanup, docs. Archive factory2/factory-archive as reference;
autofactory is the single active tool.

## 6. Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory serve --port 8093
pnpm factory objective autofactory todo9 "TODO9 autonomy" --plan TODO9.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo9
```

Reference for full vision: `factory2/TODO4.md` (metamodel, autonomy/dials,
gates/proposals, artifacts, trajectory).
