# Software Factory — Plan v14: Session Handoff & Next Steps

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
