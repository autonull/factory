# OC_TODO13.md — OpenCode handoff: hardening & archive

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-30.

> `OC_TODO13.md` is briefing/context; it is not a factory plan (the plan
> scanner matches `TODO*.md`). `TODO13.md` is the short executable checkbox
> plan consumed by `continue-plan-loop`. Tick slices there as verified.

## 1. Mission

TODO12 (trajectory/supervise) is complete. Final roadmap phase:
**TODO13 — Hardening & archive (P5)**. Use only model
`nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (git branch `main`).
- Gate: `pnpm verify` = `tsc --noEmit && vitest run` (green, 34 files).
- Completed plans: `TODO5.md` .. `TODO12.md` all checkboxes ticked.
- Self-host objectives `complete-todo7` ... `complete-todo12` reached
  `achieved`.
- TODO12 additions: `trajectory.ts` (`trajectory.get`), `supervise.ts`
  detectors/bounded rules + `superviseObjective` (`run <proj> <id> supervise`),
  `experiments.ts` worktree experiments + probe comparison decisions.
- Legacy `factory2/` and `factory-archive/` remain on disk as reference;
  autofactory is the active tool and root `pnpm factory*` scripts point here.

## 3. Ground rules

Follow `autofactory/AGENTS.md`:

- one verified slice per commit; do not start the next until `pnpm verify` is
  green; tick the checkbox in `TODO13.md` in the same commit;
- add/update tests; never weaken/delete tests or edit acceptance to pass;
- flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
- commit message via file + `git commit -F` when backticks appear;
- stay inside `autofactory/`; no push, no external communication.

## 4. TODO13 scope — hardening & archive (P5)

### X1 — preflight
- Add a preflight module/command that checks: git available + repo status,
  opencode binary available, data dir writable, disk space, artifact path
  guards (durable paths inside repo/artifacts dir, no video durable).
- Expose `pnpm factory preflight` (or CLI `preflight <path>`) and/or RPC;
  strong typing + tests with temp dirs / stub binaries.

### X2 — retention and cleanup
- Add retention/cleanup for logs/runs (e.g. prune old objective output logs,
  scratch artifacts, old flow runs) with bounds and tests; expose CLI/RPC.
- Never delete current/active objective state or durable artifacts.

### X3 — docs and archive
- Finalize README/AGENTS notes for hardened operation and reference-only
  factory2/factory-archive; ensure `factory2/README.md` note is present.
- Tests/verify that archive is reference-only (docs present, root scripts point
  to autofactory).

### X4 — final verification and handoff
- `pnpm verify`; UI smoke via `pnpm factory serve`; self-host TODO13 ends
  `achieved`; update `README.md` and write a final handoff note.

## 5. Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory serve --port 8093
pnpm factory objective autofactory todo13 "TODO13 hardening" --plan TODO13.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo13
```

Reference for full vision: `factory2/TODO4.md`.
