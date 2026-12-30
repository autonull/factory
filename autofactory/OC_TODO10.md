# OC_TODO10.md — OpenCode handoff: gates, proposals, per-project Inbox

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-30.

> `OC_TODO10.md` is briefing/context; it is not a factory plan (the plan
> scanner matches `TODO*.md`). `TODO10.md` is the short executable checkbox
> plan consumed by `continue-plan-loop`. Tick slices there as verified.

## 1. Mission

TODO9 (autonomy that bites) is complete. Next: implement **TODO10 — Gates,
proposals, per-project Inbox (P2)** in small verified slices. Use only model
`nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (git branch `main`).
- Gate: `pnpm verify` = `tsc --noEmit && vitest run` (green, 29 files).
- Completed plans: `TODO5.md` (14/14), `TODO6.md` (4/4), `TODO7.md` (3/3),
  `TODO8.md` (5/5), `TODO9.md` (5/5).
- Self-host objectives for todo7/todo8/todo9 reached `achieved`.
- Runtime data (`data/`, gitignored): `models.json` only policy model;
  `data/projects/autofactory/objectives/...`.
- CLI/UI: `pnpm factory ...` (`init`, `objective`, `run`, `status`, `list`,
  `serve [--port 8093]`); root scripts `pnpm factory:serve`,
  `pnpm factory:verify`, etc.
- TODO9 additions: thrift routing modes (`selectModel`/
  `resolveRoutingMode`), `Objective.routingMode`/`qualityFloor`/
  `autonomyPreset`, rigor required probes (`requiredProbesForRigor`),
  oversight gates (`gatesForOversight`), `policy.effective` RPC, dashboard
  autonomy preset selector, context-threshold fresh-session switch.
- `Proposal`, `Artifact`, `Feedback` schemas and JSONL store helpers may
  already exist; check `types.ts`/`store.ts` before adding new shapes.

## 3. Ground rules

Follow `autofactory/AGENTS.md`:

- one verified slice per commit; do not start the next until `pnpm verify` is
  green; tick the checkbox in `TODO10.md` in the same commit;
- add/update tests; never weaken/delete tests or edit acceptance to pass;
- flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
- commit message via file + `git commit -F` when backticks appear;
- stay inside `autofactory/`; no push, no external communication.

## 4. TODO10 scope — gates, proposals, per-project Inbox (P2)

### U1 — human/async gate step
- Flow step type `human` already exists but throws; implement a gate that
  pauses the flow/objective (`awaiting`), records a pending item (proposal /
  gate request), and lets the runner continue other objectives.
- Resume via RPC/UI with actor/decision; do not auto-decide or auto-expire.
- Tests: gate pause/resume, runner proceeds with other objectives, pending item
  recorded.

### U2 — proposal store lifecycle
- `Proposal` schema exists: pending/accepted/rejected; persist via store.
- RPCs to list proposals (scoped per project), accept, reject with actor/reason
  audit; rejection becomes feedback (`Feedback` schema).
- Tests: proposal lifecycle, audit fields, rejection feedback.

### U3 — per-project Inbox UI
- Dashboard Inbox per project showing pending proposals/gates; accept/reject
  controls with reason; markers in dashboard tests.
- Tests: UI markers, project-scoped listing RPC.

### U4 — contract locks / ceilings
- Project-level `maxAutonomy` and `push: false` ceilings; reject agent writes
  that weaken acceptance/budget/grants/ceilings.
- Tests: attempted weakening rejected; push never enabled by agent.

### U5 — verification and handoff
- `pnpm verify`; UI smoke via `pnpm factory serve`; self-host TODO10 ends
  `achieved`; update `README.md`; generate `OC_TODO11.md` from the roadmap
  below.

## 5. Deferred roadmap (from OC_TODO9)

### TODO11 — Artifacts, reports, feedback (P3)
Artifact metadata registry (`artifacts.jsonl`), durable vs scratch paths,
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
pnpm factory objective autofactory todo10 "TODO10 gates" --plan TODO10.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo10
```

Reference for full vision: `factory2/TODO4.md`.
