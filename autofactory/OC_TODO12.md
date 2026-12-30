# OC_TODO12.md — OpenCode handoff: trajectory / supervise

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-30.

> `OC_TODO12.md` is briefing/context; it is not a factory plan (the plan
> scanner matches `TODO*.md`). `TODO12.md` is the short executable checkbox
> plan consumed by `continue-plan-loop`. Tick slices there as verified.

## 1. Mission

TODO11 (artifacts/reports/feedback) is complete. Next: implement
**TODO12 — Trajectory / supervise (P4)** in small verified slices. Use only
model `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (git branch `main`).
- Gate: `pnpm verify` = `tsc --noEmit && vitest run` (green, 31 files).
- Completed plans: `TODO5.md` .. `TODO11.md` all checkboxes ticked.
- Self-host objectives `complete-todo7` ... `complete-todo11` reached
  `achieved`.
- TODO11 additions: `artifacts.ts` (registry, durable/scratch paths,
  curation, video guard, retention), `artifact.*` RPCs, richer `report.md`
  (probe before/after, diffstat, usage, artifacts), `feedback.list/add` RPCs,
  feedback context in plan-loop prompts, dashboard Artifacts/Feedback tabs.
- Data/logs already available: `store.listFlowRuns`, `listStepRuns`,
  `listObservations`, `listDecisions`, `listUsage`, `listArtifacts`,
  `listFeedback`; `FlowRun.policy` snapshot.

## 3. Ground rules

Follow `autofactory/AGENTS.md`:

- one verified slice per commit; do not start the next until `pnpm verify` is
  green; tick the checkbox in `TODO12.md` in the same commit;
- add/update tests; never weaken/delete tests or edit acceptance to pass;
- flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
- commit message via file + `git commit -F` when backticks appear;
- stay inside `autofactory/`; no push, no external communication.

## 4. TODO12 scope — trajectory / supervise (P4)

### W1 — trajectory summary builder
- Build a deterministic trajectory summary per objective/flow run from runs,
  step runs, observations, decisions, usage, proposals, artifacts, feedback.
- Expose via module + RPC (`trajectory.get` or similar) and include types/tests.

### W2 — progress/failure detectors + bounded rules
- No-progress detector (same plan progress / same failures across iterations).
- Repeat-failure detector (same probe/model failure repeated).
- Bounded rules: retry / replan / backtrack / degrade with recorded
  `Decision` evidence; stop when bounds hit.
- Tests for each detector and bound.

### W3 — supervise flow
- `supervise` flow: deterministic baseline (probe/plan progress + trajectory
  summary) and optional contracted LM replan step when baseline fails.
- Keep bounded and testable with fake opencode; tests for baseline pass/fail
  and bounded replan.

### W4 — branch/worktree experiments (or document deferral)
- If cheap: isolated git branch/worktree experiment, compare by probes,
  keep/discard decision evidence. Else defer to TODO13+ and say so in handoff.

### W5 — verification and handoff
- `pnpm verify`; UI smoke via `pnpm factory serve`; self-host TODO12 ends
  `achieved`; update `README.md`; generate `OC_TODO13.md` from the roadmap
  below.

## 5. Deferred roadmap (from OC_TODO11)

### TODO13 — Hardening & archive (P5)
Preflight (git/opencode/disk/writable data dir/artifact path guards), log/run
retention, cleanup, docs. Archive factory2/factory-archive as reference;
autofactory is the single active tool.

## 6. Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory serve --port 8093
pnpm factory objective autofactory todo12 "TODO12 trajectory" --plan TODO12.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo12
```

Reference for full vision: `factory2/TODO4.md`.
