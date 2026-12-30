# OC_TODO11.md — OpenCode handoff: artifacts, reports, feedback

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-30.

> `OC_TODO11.md` is briefing/context; it is not a factory plan (the plan
> scanner matches `TODO*.md`). `TODO11.md` is the short executable checkbox
> plan consumed by `continue-plan-loop`. Tick slices there as verified.

## 1. Mission

TODO10 (gates/proposals/Inbox/contracts) is complete. Next: implement
**TODO11 — Artifacts, reports, feedback (P3)** in small verified slices. Use
only model `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (git branch `main`).
- Gate: `pnpm verify` = `tsc --noEmit && vitest run` (green, 30 files).
- Completed plans: `TODO5.md` (14/14), `TODO6.md` (4/4), `TODO7.md` (3/3),
  `TODO8.md` (5/5), `TODO9.md` (5/5), `TODO10.md` (5/5).
- Self-host objectives `complete-todo7` ... `complete-todo10` reached
  `achieved`.
- Runtime data (`data/`, gitignored): `models.json` only policy model;
  `data/projects/autofactory/objectives/...`.
- CLI/UI: `pnpm factory ...` (`init`, `objective`, `run`, `status`, `list`,
  `serve [--port 8093]`); root scripts `pnpm factory:serve`,
  `pnpm factory:verify`, etc.
- TODO10 additions: human gate step (`flow.ts`), `FlowRun.flowDef` stored for
  resume, `gate.resume` RPC, dashboard Inbox, `proposal.list/accept/reject`
  with audit + rejection feedback, `Proposal` reason/decidedBy/decidedAt,
  project `maxAutonomy`/`push` ceilings, `contracts.ts`
  (`clampAutonomy`, `checkContractChange`).
- `Artifact`/`Feedback` schemas + `store.appendArtifact/listArtifacts`,
  `appendFeedback/listFeedback` already exist in `types.ts`/`store.ts`.

## 3. Ground rules

Follow `autofactory/AGENTS.md`:

- one verified slice per commit; do not start the next until `pnpm verify` is
  green; tick the checkbox in `TODO11.md` in the same commit;
- add/update tests; never weaken/delete tests or edit acceptance to pass;
- flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
- commit message via file + `git commit -F` when backticks appear;
- stay inside `autofactory/`; no push, no external communication.

## 4. TODO11 scope — artifacts, reports, feedback (P3)

### V1 — artifact registry and curation
- Metadata registry using `Artifact` (`artifacts.jsonl` already wired); durable
  repo paths from project config (e.g. `artifacts`/`reports` paths) vs scratch;
  keep/discard curation; retention; video artifacts never committed.
- Add RPCs for listing/curating if needed; keep project config on `Project` or
  `factory/project.json`.
- Tests: registry append/list, durable path resolution, curation, video guard,
  retention.

### V2 — report packet improvements
- Extend `reports.ts` report with probe before/after, diffstat, budget/usage
  summary, artifact references.
- Keep existing report fields/markers compatible; tests for each new section.

### V3 — feedback lifecycle
- `Feedback` schema exists: voluntary review cards/verdicts, implicit signals
  (e.g. proposal rejections already emitted), feedback → prompt context
  ingredient.
- RPCs for feedback list/add (or verdict) with tests.
- Tests: review verdicts, implicit signals, feedback included in prompt vars.

### V4 — UI artifacts/report rendering and feedback controls
- Dashboard: show artifact list and richer report rendering; feedback/verdict
  controls; markers in dashboard tests.
- Tests: UI markers + RPCs.

### V5 — verification and handoff
- `pnpm verify`; UI smoke via `pnpm factory serve`; self-host TODO11 ends
  `achieved`; update `README.md`; generate `OC_TODO12.md` from the roadmap
  below.

## 5. Deferred roadmap (from OC_TODO10)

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
pnpm factory objective autofactory todo11 "TODO11 artifacts" --plan TODO11.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo11
```

Reference for full vision: `factory2/TODO4.md`.
