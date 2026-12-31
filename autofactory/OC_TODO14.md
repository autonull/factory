# OC_TODO14.md — OpenCode handoff: daily-driver polish & configuration

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-31.

> Numbered `OC_TODO*.md` handoffs are the ongoing format (replacing the
> `HANDOFF.md` snapshot, which remains a final-state note through TODO13).
> This file is briefing/context, not a factory plan. `TODO14.md` is the short
> executable checkbox plan consumed by `continue-plan-loop`. Tick slices
> there as verified.

## 1. Mission

Roadmap `TODO5`–`TODO13` is complete, and a usability/robustness review was
committed (`58dca04`, `238583e`). Next: finish the remaining **daily-driver
polish** so autofactory is pleasant and trustworthy to use directly.
Use only model `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (git branch `main`).
- Gate: `pnpm verify` = `tsc --noEmit && vitest run` (green, 37 files, 249 tests).
- Completed plans: `TODO5.md` … `TODO13.md` all checkboxes ticked. Self-host
  objectives `complete-todo7` … `complete-todo13` reached `achieved`.
- Root `/home/me/bizagent/package.json` `factory*` scripts point to this repo;
  `factory2/` and `factory-archive/` are reference only.
- Recent review improvements already in place:
  - live runner/queue status (`runner.status`, dashboard header)
  - objective trajectory summary + Decisions tab (`trajectory.get`)
  - Runs tab step statuses/errors/collapsible output (`step.list`)
  - project ceiling and objective autonomy-level selectors
  - model add/edit contextWindow/price metadata
  - gate proposals delegate approve/reject via `proposal.accept/reject`
  - artifact path traversal guards; untracked files in repo.write scope;
    supervisor reports include usage/diffstat/artifacts
  - LM streaming avoids project-list refresh churn

### Known remaining gaps to close in TODO14

1. **Project settings cannot be edited after creation.** `project.add` accepts
   `maxAutonomy`, `push`, and `artifacts`, but there is no `project.update`
   RPC or UI for editing name/repoPath/ceilings/artifact settings.
2. **Preflight is CLI-only.** `preflight.ts` and `pnpm factory preflight`
   exist, but the dashboard cannot show project health. Add an RPC and panel.
3. **Model edit uses browser `prompt()` dialogs.** Functional but clunky;
   replace with inline controls for quality/priority/context/price.
4. **Dashboard loses place on reload.** No URL/deep-link state for
   project/objective/tab; connection loss shows only a small status dot and
   transient toasts.
5. Final verification/handoff for this polish round.

## 3. Ground rules

Follow `autofactory/AGENTS.md`:

- one verified slice per commit; do not start the next until `pnpm verify` is
  green; tick the checkbox in `TODO14.md` in the same commit;
- add/update tests; never weaken/delete tests or edit acceptance to pass;
- flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
- commit message via file + `git commit -F` when backticks appear;
- stay inside `autofactory/`; no push, no external communication;
- keep UI changes testable via server RPC tests + dashboard marker tests +
  a short `pnpm factory serve` smoke.

## 4. TODO14 scope — daily-driver polish & configuration

### P1 — project settings (`project.update` + UI)
- Add `project.update` RPC: update `name`, `repoPath`, `maxAutonomy`, `push`,
  `artifacts.dir`, `artifacts.retentionDays`; validate values; persist via
  `store.writeProject`.
- Dashboard: project settings/edit form (details section on project card or
  dedicated panel) showing current ceiling/push/artifacts config.
- Tests: RPC update/persist/validation, UI markers.

### P2 — preflight RPC + project health panel
- Add `preflight.get` RPC for a project (uses its `repoPath`, data dir,
  artifact dir; optional binary) returning `PreflightResult`.
- Dashboard: project health button/panel rendering ok/FAIL checks and detail.
- Keep CLI preflight unchanged.
- Tests: RPC result shape, bad binary/artifact escape cases, UI markers.

### P3 — inline model editor
- Replace `prompt()` editModel flow with an inline editable card/form for
  `quality`, `priority`, `contextWindow`, `price` (JSON), and enable state;
  validate before sending `model.update`.
- Keep add/fetch/reorder/remove controls; show save/cancel and errors.
- Tests: validation/RPC unchanged plus UI markers; verify dashboard script
  syntax.

### P4 — dashboard deep links + connection/error banner
- Persist project/objective/tab in URL hash (e.g. `#/project/<pid>/objective/<oid>/<tab>`)
  and restore on load; back/forward friendly.
- Replace transient-only errors with a persistent dismissible banner when
  disconnected or when an RPC fails; keep toasts for success.
- Tests: UI markers and any pure helper tests if added.

### P5 — verification and handoff
- `pnpm verify`; UI smoke via `pnpm factory serve` (health/dashboard/RPCs);
  self-host TODO14 ends `achieved` (prefer `supervise` baseline if the LM
  provider flakes; `continue-plan-loop` otherwise).
- Update `README.md`; create `OC_TODO15.md` only if more work is planned
  (otherwise note daily-driver ready in README/HANDOFF).

## 5. Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory preflight /home/me/bizagent/autofactory
pnpm factory serve --port 8093
pnpm factory objective autofactory todo14 "TODO14 daily-driver polish" --plan TODO14.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo14
```

If the LM provider returns a transient function/provider error (seen once),
cool/retry or run `pnpm factory run autofactory todo14 supervise` after the
plan is complete; the deterministic baseline verifies green.

## 6. Notes / future ideas (not TODO14 scope)

- Optional: proposal creation API/UI for non-gate proposals (grants/dials/etc.).
- Optional: richer report export/copy, objective delete/archive.
- Full long-term vision reference remains `factory2/TODO4.md`.
