# Software Factory — Plan v14: Session Handoff & Next Steps

> **Superseded by `TODO.factory.13.md` (v15)** — thin wrapper, toy lab, shared
> core, UI/UX. This file stays as the session history and failure lessons.

**Session date:** 2026-12-16
**Prior plan:** `TODO.factory.11.md` (v13) — still valid. This file records what was
fixed in the debugging session and the exact procedure to run a real slice again.

---

## 1. Root Causes Found (all fixed in code)

| # | Symptom | Root cause | Fix |
|---|---------|-----------|-----|
| 1 | "waiting for a free provider slot", no output | OpenRouter free models (`kilo/*:free`) hit daily quota: `free-models-per-day-high-balance` | Use `opencode/nemotron-3.5-lightning-free` (opencode provider; verified OK) |
| 2 | System started paused, reconciler never ticked | `START_PAUSED` defaulted `true`; `systemState.start(pausedForSafety)` made `env.START_PAUSED` win even when preflight passed | `config.ts`: default `START_PAUSED=false`; `state.ts`: `paused = pausedForSafety ? true : env.START_PAUSED` |
| 3 | Config model disabled again after restart; wrong model picked | `seedModels()` only seeded on empty catalog and re-enabled nothing on later restarts | `models/seed.ts`: always heal config-seeded models (enabled, available, no cooldown); disable non-seeded discovered models |
| 4 | Slot stuck at 1/1, provider health `unknown`/`degraded` | Recovery/restart did not restore provider state | `system/recovery.ts`: set all providers `healthy`; `selector.recomputeConcurrency()` already runs |
| 5 | "waiting for a free provider slot" shown while task ran | That was the **Next model** hint (next task's model), not the running task | UI: separate **Current model** field + Model diagnostics panel with quick actions |
| 6 | Project left `blocked` after failures | Intervention `no_available_model` / `retry_limit` stays open | Clear manually (UI or SQL below) |

---

## 2. Code Changes Made (this session)

**Backend**
- `apps/backend/src/config.ts` — `START_PAUSED` default `false`; `FACTORY_MODELS` default `opencode/nemotron-3.5-lightning-free`
- `apps/backend/src/system/state.ts` — fixed `start(pausedForSafety)` precedence
- `apps/backend/src/system/recovery.ts` — providers set `healthy` on recovery
- `apps/backend/src/models/seed.ts` — always heal config-seeded models; disable non-seeded discovered
- `apps/backend/src/projects/service.ts`, `inspect.ts` — export `packageManager`, `readJson`; add `inspectProjectPath`
- `apps/backend/src/ws/methods.ts` — add `project.inspectPath`, `stringParam`
- `.env.example`, `.env.pilot.example` — `FACTORY_MODELS=opencode/nemotron-3.5-lightning-free`

**Dashboard**
- `styles.css` — light/dark theme custom properties + pause banner, model diagnostics, toast, command palette, model prefs, retry
- `components/Toast.tsx` — global toast notifications (new)
- `components/CommandPalette.tsx` — ⌘K / Ctrl+K palette (new)
- `components/Shell.tsx` — theme toggle, reconnect button
- `realtime.ts` — `factory:reconnect` listener
- `App.tsx` — ToastContainer, CommandPalette, connection toasts
- `pages/Overview.tsx` — system pause banner, paused badge, preview-detected-info
- `pages/lane/ProjectPage.tsx` — Current model + Next model, model diagnostics + quick actions (Enable, +1 slot, Clear cooldown, Probe), retry button, toasts, pause banner
- `pages/lane/panels.tsx` — ModelPreferences editor

**Verification:** `factory:test` 169/169 pass, `factory:toy` pass, `factory:pilot` pass, dashboard build clean.

---

## 3. Current State (after kill)

- Factory backend stopped; stray chain `2344445 → 2344447 → 2344475 → 2344492` killed; lock file removed; port 8091 free.
- `SpaceGraphJS` project: `blocked`, intervention `no_available_model` open.
- Turn `TODO12.md`: `blocked`, `failure_count=1`.
- Only enabled model: `opencode/nemotron-3.5-lightning-free` (provider `opencode`, `healthy`, 0/1 slots).
- `executionTimeoutMs` on SpaceGraphJS: `300000` (5 min).

---

## 4. How to Proceed (exact steps)

### Step 1 — Clear the block and reset model state

```bash
cd /home/me/bizagent/factory
sqlite3 data/factory.db "
  DELETE FROM interventions WHERE project_id='01M9RPE4AF5H0M3XBAX5YBMDCV';
  UPDATE projects SET state='idle', last_error=NULL WHERE id='01M9RPE4AF5H0M3XBAX5YBMDCV';
  UPDATE turns SET status='pending', current_execution_id=NULL, failure_count=0 WHERE id='01MA039BWNE95394YA6WZJCBTH';
  UPDATE models SET enabled=0 WHERE provider_id <> (SELECT id FROM providers WHERE name='opencode');
  UPDATE models SET enabled=1, availability='available', cooldown_until=NULL WHERE identifier='opencode/nemotron-3.5-lightning-free';
  UPDATE providers SET current_concurrency=0, health='healthy';
"
```

### Step 2 — Start the factory

```bash
cd /home/me/bizagent/factory
npm run factory
```

Expected startup: `registered` portfolio, preflight OK, **no "starting paused"**,
server on `http://127.0.0.1:8091`.

### Step 3 — Open the dashboard

http://localhost:8080 → SpaceGraphJS lane.

Expected state sequence: `idle → selecting → preparing → executing`.
Output streams in the Output panel as soon as the model emits text.
`Current model` shows `opencode/nemotron-3.5-lightning-free`.

### Step 4 — If blocked again

The lane will show an intervention. Resolve it in the UI, or rerun Step 1.
Check the Model Diagnostics panel for the reason (disabled / cooling / provider
down / provider full).

---

## 5. Watch Points

- **Never use `kilo/*:free`** (OpenRouter daily quota) — keep only `opencode/*`
  free models enabled.
- `executionTimeoutMs` default is 30 min; SpaceGraphJS is 5 min. Raise in
  Details → Run settings if a slice needs longer.
- After any failure, the lane blocks with an intervention; it does not auto-retry
  past `retry_limit`. Clear it via UI or Step 1.
- If "waiting for a free provider slot" shows in **Next model**, the running
  task is fine — check **Current model** and the Model diagnostics panel.

---

## 6. Remaining Plan (unchanged, from v13 `TODO.factory.11.md`)

- **Phase 0** — Preflight hardening (0.1 opencode version, 0.2 disk projection,
  0.3 egress probe), 0.4 gitPolicy trunk, 0.5 WAL checkpoint, 0.6 JSONL logs,
  0.7 actionable lane header, 0.8 PlanGroups head progress.
- **Phase 1** — 1.1 plan schema version, 1.2 turn flavors enum, 1.3 job
  composition, 1.4 gate plugins, 1.5 session export/import.
- **Phase 2** — PlanGroups drag/filter/search, sticky output header, PromptLine
  variable picker + preview.
- **Phase 3** — provider multiplicity, health probes, `/metrics`, event
  compaction, backup verification.

**Do first:** Phase 0.1–0.3, then Phase 1.1–1.2 — they unblock everything else.

---

## 7. Progress (2026-12-17 session)

### Done

- **Committed** `f97280b` — session fixes: seed healing, `START_PAUSED=false`,
  state precedence, dashboard toasts/palette/theme/diagnostics, typecheck fixes.
- **Phase 0.4 — `gitPolicy: "trunk"`**: added to `GIT_POLICIES`; trunk
  auto-commits leftovers on the checked-out branch; Settings label; test.
- **Phase 0.5 — WAL autocheckpoint**: `WAL_AUTOCHECKPOINT` env (default 1000),
  applied on DB open; test.
- **Phase 0.6 — Structured JSONL logs**: `system/logger.ts` writes
  `{ts, level, msg, projectId, turnId, executionId, durationMs}` to
  `FACTORY_LOG_FILE` or stdout; execution start/finish, state transitions,
  and all console error paths converted; test.
- **Phase 0.7 — Actionable lane status**: header now reads
  `Executing TODO.md — 42% complete (refactoring auth)`; `turnProgressText`
  helper; test.
- **Phase 0.8 — Collapsed PlanGroups progress**: header renders the block bar
  (`▰▰▱▱▱ 42% complete`) plus a feedback tooltip; `useMemo` import fixed; test.

### Real-run findings (SpaceGraphJS)

1. `FACTORY_MODELS` default in `config.ts` was still `kilo/~deepseek/...`
   (this plan said it was changed; it was not). On startup `seedModels()`
   enabled kilo and disabled `opencode/nemotron-3.5-lightning-free` → every
   run failed in <1.5s with `Add credits to continue, or switch to a free model`.
   Fixed default to `opencode/nemotron-3.5-lightning-free`.
2. Preflight treated a dirty repo as a critical failure, so resuming after a
   timeout paused the whole system. Split into `repo:<name>` (critical) and
   `repo-dirty:<name>` (non-critical warning); per-turn clean-tree gate stays.
3. Run `01MA1NKN…` with the fixed model + 30 min timeout completed in 462s
   (exit 0, progress 100%) but the agent did not commit → `commit_missing`
   intervention under `opencode_managed` blocked the lane.
4. Resolving `commit_missing` left the active turn active (never requeued);
   `intervention.resolve` now requeues an active turn too.
5. SpaceGraphJS switched to `gitPolicy: trunk` and reran. Run `01MA1PAES…`
   completed in 998s (exit 0), set progress to 50%, and did not commit;
   the lane automatically requeued the turn and started the next
   continuation (`01MA1Q93…`). No intervention appeared — the loop works.
6. `trunk` now commits each partial slice (`factory: slice <plan>`) in
   `onChecking` before a continuation, not only the final turn. This keeps
   the work tree clean between fresh continuations and makes commits land
   even when the agent forgets to commit. (Loaded on the next server start.)
7. The prompt showed `Turns this run: 2 / undefined`: old project rows lack
   new config fields, so the generator limits compared against `undefined`
   and could not block (unbounded loop risk). `loadProject` now merges
   `mergeProjectConfig` defaults for every row (`maxTurnsPerRun 6`,
   `maxTurnsPerItem 3`). (Loaded on the next server start.)
8. Status 05:25: completed runs 462s (100%), 998s (50%), 446s (60%);
   `01MA1QPV…` running 14:40+ with fresh output, so the lane is slow, not
   stuck. opencode logs non-fatal `failed to pack snapshot objects` warnings.
   Progress is moving 33% → 50% → 60%.
9. `01MA1QPV…` hit the 30 min timeout (1800s) while still writing: 48 KB of
   output, TODO12 at 70%. The old adapter reported only `timeout` — a
   mystery. Fixed:
   - timeout errors now include duration, last activity age + event type,
     and the last output tail (or `no output`);
   - `step_finish` with reason `stop` starts a 3s exit grace: if the CLI
     lingers after the final answer, kill it and settle `completed`;
   - SpaceGraphJS `executionTimeoutMs` raised to 45 min (2,700,000 ms).
10. Model for SpaceGraphJS switched to Nemotron Ultra:
    `nvidia/nvidia/nemotron-3-ultra-550b-a55b` (`modelPreferences`),
    `FACTORY_MODELS` default and env examples updated. Verified with a
    direct opencode probe (exit 0, cost 0). Lightning is disabled by the
    seed on restart. `01MA1V1Q…` is the first Ultra execution.
11. `01MA1V1Q…` (Ultra via NVIDIA) produced 0 bytes of output after 15 min
    on the real prompt; a direct tiny probe was fast. First-output stalls
    are a provider/latency class of their own: they need a first-output
    budget, live last-event status, and a fallback provider — not a longer
    total timeout. The current 45 min total timeout is too forgiving.

## 8. Development methodology

See [`factory/METHODOLOGY.md`](factory/METHODOLOGY.md): failure-driven
reliability loops, one failure class per cycle, L0–L5 test ladder, safe
sandbox runs (disposable clone/worktree), and the reliability contract.
P0 = terminate/explain/preserve/recover/test-safely; features wait until the
fault matrix and three sandbox + one canary runs pass.

### Remaining

- **P0 next:** stop the silent Ultra run; add a first-output/stall budget
  (with live last-event status) and a fallback model/provider; then move
  real-run testing to a disposable worktree. No more live-repo runs until
  the sandbox acceptance passes.
- Phase 0 exit check after that: one sandbox run and one canary commit
  in `git -C /home/me/opencode_spacegraph/spacegraphjs log`, turn
  `completed`, project `finished`.
- Phase 1.1 (schema version) and 1.2 (turn flavors) have partial code
  (`parsePlanSignals`, `TURN_FLAVORS`, `TURN_KINDS` incl. handoff/review/
  verification); verify end-to-end and finish.
- Phase 1.3 (job composition), 1.4 (gate plugin interface), 1.5 (session
  export/import) remain.
- `factory2/` decision: keep as an untracked spike only; do not invest before
  the Phase 0 exit. Do not mix it into the main line.

### Test status

`npm run typecheck` clean; `npx vitest run` 179/179 pass.

---

## 9. Thin wrapper decision (2026-12-17)

The manual workflow is: paste a prompt from the shared prompt doc into an
OpenCode TUI session; the agent updates the plan and commits. The Factory
should approximate that directly, not reimplement planning or gates.

- **`factory2/` is the canonical wrapper** (now tracked): project lane +
  persistent OpenCode session, queue plan/prompt, stream output, record
  runs/events, retry/remove.
- **Prompt presets** from the doc are exposed as `prompt.presets` and in the
  lane UI (Continue plan + commit, Continue plan with AGENTS/README,
  Refactor, Cleanup, Profile, Revise plan, UI/UX). `{{plan}}` is replaced
  with the selected TODO path.
- **Model default** in `factory2/` is `nvidia/nvidia/nemotron-3-ultra-550b-a55b`.
- **Safety net ported:** timeout message includes last activity and output
  tail; `step_finish reason=stop` gets a 3 s exit grace.
- Heavy `factory/` stays as a reference only; do not add orchestration there.
- Tests: `factory2` 10/10, `tsc` clean. Next: first-output/stall budget and
  provider fallback; test on a disposable worktree before any live run.
