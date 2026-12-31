# OC_TODO14.md — OpenCode handoff: unattended plan completion + daily-driver polish

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-31.

> Numbered `OC_TODO*.md` handoffs are the ongoing format (replacing the
> `HANDOFF.md` snapshot, which remains a final-state note through TODO13).
> This file is briefing/context, not a factory plan. `TODO14.md` is the short
> executable checkbox plan consumed by `continue-plan-loop`. Tick slices
> there as verified.

## 1. Mission

Roadmap `TODO5`–`TODO13` is complete and a usability/robustness review was
committed (`58dca04`, `238583e`). The next milestone is **transition readiness:
autofactory should automatically iterate a plan to completion without an
OpenCode operator babysitting it with repeated "Continue" messages**, plus the
remaining daily-driver UI polish.

Use only model `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (branch `main`); `pnpm verify` green
  at 37 files / 249 tests.
- Completed plans: `TODO5.md` … `TODO13.md`, all ticked; self-host objectives
  `complete-todo7` … `complete-todo13` reached `achieved`.
- Root `pnpm factory*` scripts point here; `factory2/` and `factory-archive/`
  are reference only.
- Recent review work already present: live `runner.status`/queue header,
  `trajectory.get` + Decisions tab, Runs step statuses/errors/output,
  autonomy-level/project-ceiling controls, model context/price metadata,
  gate `proposal.accept/reject` delegation, artifact path guards, untracked
  files in repo.write scope, supervisor report usage/diffstat/artifacts.

## 3. Why transition is not ready yet (must fix before relying on autofactory)

1. **Runner queue is in memory only.** A server restart loses queued/draft
   objectives; a crashed active objective is left stuck/abandoned after heal.
   `Runner.start` cannot recover `draft`/`active` objectives automatically.
2. **Graceful server stop abandons the current objective.** `Runner.stop`
   marks the running objective cancelled → abandoned, instead of leaving it
   resumable on next start. Only explicit user cancel should abandon.
3. **Loop bounds are hardcoded.** `continuePlanLoop` maxIterations=10 is
   hardcoded in runner and CLI; long plans need per-objective `maxIterations`
   and `maxAttempts` auto-retry bounds.
4. **Transient LM/provider failures stall a plan.** On an LM failure the model
   is cooled 60s; with one configured model `nextModel` is undefined and the
   loop fails immediately. It must wait (bounded) for cooldown and retry, with
   Decision evidence, instead of needing a human Retry.
5. **Failed plan objectives are not re-queued.** A plan hitting transient
   failure or iteration bounds stops until a human clicks Retry. Add bounded
   automatic re-queue (`maxAttempts`), never retrying user-cancelled/abandoned
   or awaiting-gate objectives.
6. **UI configuration/health gaps:** no `project.update`/project settings UI,
   no dashboard preflight health panel, model edit uses `prompt()` dialogs,
   and the dashboard loses project/objective/tab state on reload and shows
   only transient toasts for RPC/connection errors.

## 4. Ground rules

Follow `autofactory/AGENTS.md`:

- one verified slice per commit; do not start the next until `pnpm verify` is
  green; tick the checkbox in `TODO14.md` in the same commit;
- add/update tests; never weaken/delete tests or edit acceptance to pass;
- flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
- commit message via file + `git commit -F` when backticks appear;
- stay inside `autofactory/`; no push, no external communication;
- every UI/API change gets a server/RPC test, dashboard marker test, and a
  short `pnpm factory serve` smoke; check dashboard script syntax.

## 5. TODO14 scope

### P1 — configurable loop and attempt bounds
- Add `maxIterations?: number` and `maxAttempts?: number` to `Objective`
  schema/constructors, `task.add`, CLI objective flags, and dashboard form.
- Wire `maxIterations` into `continuePlanLoop` from runner and CLI `run`.
- Tests: schema/RPC/CLI/UI persistence; bounds passed to loop.

### P2 — crash recovery, persistent queue, graceful stop
- `Runner.start` recovers objectives with status `draft` or `active` (skipping
  `awaiting`/terminal states), idempotently with the in-memory queue; stale
  running flow runs are healed and the objective resumes from plan state.
- Graceful `stop`/shutdown aborts current work but leaves the objective
  resumable (`active`), not abandoned/failed; explicit `cancel` still
  abandons. Ensure server stop waits cleanly.
- Tests: draft/active recovery on start; restart mid-run resume; graceful stop
  leaves active; user cancel abandons.

### P3 — bounded provider cooldown recovery in planloop
- When an LM failure cools the last/only model and no ready model exists,
  wait (bounded, abortable) until the earliest cooldown expires and retry
  within attempt bounds; record retry/degrade Decision evidence.
- Make cooldown/retries configurable (option/env for tests) without changing
  default bounded behavior; keep existing retry/context/timeout semantics.
- Tests: single model fail-count 1 recovers after short cooldown; abort stops
  wait; attempts/bounds exhausted fail cleanly.

### P4 — runner auto-retry of failed plan objectives
- After a plan objective run fails (non-cancelled, not awaiting gate), re-queue
  it automatically while `usedAttempts < maxAttempts` (count continue-plan-loop
  runs or persist attempt state); record a retry Decision; bounded delay/backoff.
- Stop retrying if user cancels/removes or attempts exhausted; preserve clear
  failure status/decisions when exhausted.
- Tests with fake opencode failure→success (wrapper or injected options):
  unattended plan completes across automatic attempts without manual Retry.

### P5 — project settings, preflight health, inline model editor, durable UI state
- `project.update` RPC + dashboard project settings form (name, repoPath,
  maxAutonomy, push, artifacts.dir/retentionDays) with validation.
- `preflight.get` RPC + dashboard project health panel using `runPreflight`.
- Replace model `prompt()` edit flow with inline controls for quality,
  priority, contextWindow, price JSON, enable state; keep add/fetch/reorder.
- Add dashboard URL hash deep links (project/objective/tab) and persistent
  dismissible connection/RPC error banner (keep success toasts).
- Tests: RPC validation/persist, preflight result/escaping case, UI markers,
  dashboard script syntax.

### P6 — transition verification and handoff
- Add an unattended end-to-end test proving a queued plan objective completes
  without manual steps using fake opencode (tick-plan + one transient failure +
  fake restart/recovery as feasible).
- `pnpm verify`; UI smoke via `pnpm factory serve`; self-host TODO14 ends
  `achieved` (prefer `supervise` baseline if LM provider flakes; otherwise
  `continue-plan-loop`); update `README.md` and create `OC_TODO15.md` only if
  more work is needed.

## 6. Transition done criteria

A user can:
1. start autofactory (`pnpm factory serve` or CLI), queue a plan objective once;
2. let it run to plan completion without manual "Continue"/Retry;
3. survive one transient provider error and one server restart mid-plan;
4. see clear runner/queue/decision/step/health state, edit project/model
   settings in the dashboard, and reload without losing place.

If all six slices + self-host pass, autofactory is ready as the primary driver
for plan execution; OpenCode sessions become optional for hatching new plans.

## 7. Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory preflight /home/me/bizagent/autofactory
pnpm factory serve --port 8093
pnpm factory objective autofactory todo14 "TODO14 unattended transition" --plan TODO14.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo14
```

## 8. Notes / future ideas (not TODO14 scope)

- Proposal creation API/UI for non-gate proposals; report export/copy;
  objective delete/archive; multi-model fallback beyond cooldown waiting.
- Full long-term vision reference remains `factory2/TODO4.md`.

## 9. Final instruction — repeat the transition audit

After completing TODO14 (or before declaring autofactory "ready"), do **not**
stop at the last checkbox. Explicitly ask again:

> **"What else needs to be done for our smooth, error-free transition into
> autofactory — so plans complete unattended without an OpenCode operator
> repeatedly saying 'Continue'?"**

Repeat the same process used to create this file:

1. Walk the real end-to-end workflow as a user would (queue a plan → let the
   runner drive iterations → transient LM/provider failure → server restart
   → gate/approval → failure/retry → completion/commit).
2. Look for any remaining manual babysitting step, silent stall, lost state,
   confusing UI path, unsafe/irreversible action without a clear decision
   trail, or unverified assumption.
3. Fix obvious blockers in small verified slices (or add the next short
   numbered plan `TODO15.md` + `OC_TODO15.md` if substantial work remains).
4. Keep using numbered `OC_TODO*.md` handoffs rather than `HANDOFF.md`.
5. Only declare the transition complete when the transition done criteria in
   §6 are backed by tests and an unattended end-to-end run.

## 10. Post-TODO14 transition audit (2026-12-31)

Re-walked the user workflow after slicing P1–P6:

- Queue plan objective via `task.add`/CLI/dashboard; runner drives loop; a
  transient provider error is recovered by bounded cooldown wait/retry (P3),
  and a failed plan run auto-retries within `maxAttempts` with decisions (P4).
- Graceful server stop leaves the objective `active`; restart heals stale
  running flow runs and recovers draft/active objectives (P2). Explicit
  cancel/remove still abandons.
- Human gates still pause without auto-retry; proposals/decisions remain
  auditable; dashboard shows runner/queue/step/decision/health state.
- `tests/transition.test.ts` covers unattended completion across one transient
  failure and one restart; `pnpm verify` passes (38 files / 264 tests).
- Self-host `autofactory/todo14` reached `achieved` via `supervise` baseline.

No remaining manual babysitting blocker was found for the §6 done criteria;
no `TODO15`/`OC_TODO15` was created. Future ideas remain in §8.
