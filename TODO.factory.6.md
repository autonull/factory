# Software Factory — Plan v8: Remaining Work & Improvements

**Status:** Active plan. Supersedes the remaining-work section (§6) and
open-gap lists of `TODO.factory.5.md` (v7); `.5` remains the history
record for shipped milestones/passes (`.1`–`.4` likewise).
**Operator direction 2026-12-14:** the HUMAN pilot (Stage B, `.5` §3
gates G1–G4) is **deferred indefinitely** — agent work continues
indefinitely on toy/scratch data only, improving UI/UX and hardening
for whenever the pilot is revived. Gates and exit criteria are
unchanged; nothing below pre-empts them with speculative builds.

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS).
**Bind:** `0.0.0.0` by default since R7 — other LAN hosts open
`http://<this-host>:8091/`; `FACTORY_TOKEN` optional (tokenless LAN
warns in preflight), `HOST=127.0.0.1` pins loopback.

---

## Current state (2026-12-14)

- **104 tests passing**, `tsc` clean (backend + dashboard + scripts,
  `noUnusedLocals`/`noUnusedParameters` now enforced in both tsconfigs),
  `factory:toy` 18/18, `factory:pilot` 23/23. Branch is ahead of
  origin (not pushed).
- Shipped 2026-12-14 (this session, oldest→newest): provider-slot
  waits (lanes park in `preparing`, no false interventions) ·
  Lane slot-wait note + verification Run-now guard + client timeout
  budgets · fleet-glance #2 (sidebar ⚠, tab-title ⚠, terminal
  empty-state guidance, Activity labels, Models save notices) ·
  armed confirms at every destructive site (zero native `confirm()`)
  + 44px mobile field tap targets + `:focus-visible` field outlines ·
  LAN bind default `0.0.0.0` (R7) · Prompts screen removed, full
  OpenCode model catalog auto-imported at boot (discovered models
  **disabled** until enabled), Lane streamlined (quick prompts in
  Composer, single Pause button, trimmed header badges) · prompt-job
  seeding restored at registration + boot heal (see below) · P1 batch
  (next bullet).
- Shipped 2026-12-14 (P1 batch, this session): quick-prompt run-now
  semantics made explicit (P1-1: paused-system resume says so in an
  info notice; blocked branch names the intervention remedy, not
  Start; lane-off branch unchanged) · seed-named prompt jobs sync
  prompt/description from `seeds.ts` on seed/boot (P1-2, operator-set
  enabled/schedule/meta preserved; test-covered) · Activity
  tap-to-expand for actually-truncated payloads only (P1-4) · full
  dirty-file list inline on dirty-worktree interventions (P1-5) ·
  dead code removed (`query` in `App.tsx`, `follow` on `OutputPanel`,
  P1-6) · segmented control is a `role=group` toggle group, queue
  add-plan input labelled (P1-7). Live: `verify-p1batch.mjs` 14/14 +
  `verify-laneoff.mjs` 7/7 regression; G0 99 tests / toy 17 / pilot 23 ·
  live rigs committed under `factory/scripts/live/` (P1-9: shared
  harness + p1batch/laneoff/stale/glance2 ported, 14/14·7/7·11/11·9/9;
  `playwright-core` devDependency) · Models bulk enable/disable
  filtered (`model.setEnabled`, armed bulk-disable, filter-change
  disarm; P1-11 on operator ask; live `verify-models-bulk` 9/9).
- **Prompt jobs:** built-ins are seeded per project from backend
  config (`apps/backend/src/prompts/seeds.ts`) at registration and
  healed at boot (`recover()` → `seedPromptJobs`). They run from the
  lane Composer's Prompt-job mode (prompt loads into the textarea,
  editable per-run). There is deliberately **no prompt-editor screen**
  (operator direction); definitions are edited in config. Seed-named
  rows are config-managed: every seed syncs their prompt/description
  from `seeds.ts` (P1-2), so config edits reach existing projects at
  next boot/register; operator-set enabled/schedule/meta and
  non-seed jobs are never overwritten.
- **Models:** env presets (`FACTORY_MODELS`) seed enabled on an empty
  catalog; first boot with only presets auto-discovers the full
  `opencode models` list in the background (never blocks listen).
  Discovered rows insert disabled. Models page filters
  (search/provider/enabled-only + counts) handle 800+ rows.
- **Proven on disposable data** (from `.5`, all still valid):
  verification-gated commits under both git policies, provider
  failover + cooldowns, Lane Pause/Resume on the same task, slot
  waits auto-dispatching, dirty-tree interventions (Resolve/
  Dismiss/Retry, armed confirms), SIGKILL restart mid-run with
  orphan recovery, live terminal scroll-pinning, mobile layout,
  two-tab stale-snapshot immunity, disconnect banner + reconnect.
- **Live browser evidence** for UI passes: curated rigs committed
  under `factory/scripts/live/` (manual-run, shared `harness.mjs`;
  p1batch/laneoff/stale/glance2 ported and passing, P1-9); the older
  remainder stays scratch-only in `/tmp/opencode/b4-verify/`
  (inventory + port order in `scripts/live/README.md`).
  Committed suites stay loose/behavior-level by design (`.5`
  constraint 5).
- Deps lean and mature: Fastify + WS + static, `ws`,
  better-sqlite3 + Drizzle, `pino`, `zod`, `ulid`; dashboard React +
  zustand + vite; `playwright-core` devDependency for the live rigs
  only. No UI-test harness in the vitest run (by design).

## 1. Session protocol (how future sessions should work this plan)

1. Read this file, `factory/README.md` gate sheet, and `STRATEGY.md`.
2. Validate on toy/scratch only (temp DBs/repos + scripted adapters +
   scratch browser rigs). Batch test executions; run the full G0 set
   (`factory:test`, `factory:toy`, `factory:pilot`, `tsc` ×2) once
   per slice, not per tweak.
3. UI changes get a live browser check (a rig in
   `factory/scripts/live/`, manual-run; add new checks there on the
   shared harness — scratch rigs in `/tmp/opencode/b4-verify/` are
   the unported remainder, see `scripts/live/README.md`).
4. Update this file's Progress log + the relevant item when shipping;
   commit per slice with G0 numbers in the message. Never push
   unprompted; never touch a real repo (hard constraint 1 below).

## 2. Remaining work (prioritized 2026-12-14)

### P0 — On pilot revival (HUMAN-gated; do not pre-build)

- **Stage B→G4 pilot** (`.5` §3/§6-B8 unchanged): G1 shadow
  registration → G2 read-only Summarize → G3 first write
  (`verificationPolicy=required`, `gitPolicy=opencode_managed`, R2)
  on the smallest repo, operator present; G4 exit = ≥10 tasks +
  ≥1 server restart + ≥1 intervention handled. Agent stops at
  every gate; the operator names the repo.
- **B1 Stage-C runbook** from pilot notes (template already in
  `factory/README.md` "Pilot notes"): morning/evening routine,
  manual-fix-while-blocked guidance (`.5` §2 row 9 — edits while
  blocked/paused are the operator's; clean-tree gate is
  first-dispatch-only), rollback per gate. Upgrade sequence and
  restore drill already live in README/`.5` — the runbook promotes
  them, it does not reinvent them.
- **G4 evidence items** (collect during daily driving, then act):
  real-model output pace/readability in the `<pre>` terminal
  (`.5` §2 row 6); phone live-run feel and panel order (row 18 —
  dockable layout exists; change defaults only on evidence);
  fleet-glance remaining polish from experience at G5 (`.5` §4);
  B5 remainder — mid-run abort fidelity, permissions/session
  handling, real failure shapes (CLI adapter is proven; SDK/raw-`/api`
  revisit only per R1 trigger in P2).

### P1 — Agent-doable now (toy-verifiable; pick one per session)

1. **Quick-prompt resume semantics. DONE 2026-12-14 — option (a).**
   `runQuickPrompt` keeps run-now semantics (resume + start), now
   announced: paused-system success shows an info notice ("…system
   resumed to run it now", `role=status`); the blocked branch names
   the intervention remedy ("Resolve the open intervention…", no
   misleading "press Start"); the lane-off branch is unchanged apart
   from a "System resumed." suffix when applicable. Live-checked all
   three branches (`verify-p1batch` + `verify-laneoff`).
2. **Seeded-job prompt drift. DONE 2026-12-14 — sync-on-seed.**
   `seedPromptJobs` now syncs prompt/description from `seeds.ts` for
   seed-named rows on every seed (registration + boot heal + API);
   returns `{created, updated, skipped}`. Only those two fields sync
   — enabled/schedule/meta are operator-set and preserved; non-seed
   jobs untouched; duplicate seed-named rows all sync. Test covers
   stale→synced, enabled preserved, custom job untouched, idempotent
   re-seed (`prompt-jobs.test.ts`).
3. **Settings stage-template editor decision. DECIDED 2026-12-14:
   keep (operator).** Lane ⚙ Settings keeps editing per-project
   Work/Review/Maintenance stage templates (`Settings.tsx`
   promptFields + preview + variable insert; overrides of the
   `prompt.defaults` built-ins in `prompts/build.ts`) — per-project
   workflow config, a different mechanism from prompt jobs (P1-2
   seeds) and from the removed Prompts screen. No code change;
   revisit only if the config-only prompt story proves confusing
   in daily driving.
4. **Activity payload on touch. DONE 2026-12-14.** `ActivityRow`
   shows a "▸ detail" toggle only when the 220-char display actually
   truncated (ellipsis); expanding swaps in the full payload
   (`aria-expanded`, button). Lossy one-line projections stay
   compact — an earlier `full !== short` version put the button on
   nearly every row and was narrowed after live evidence. Row-click
   -to-lane untouched (button matches the existing `a, button`
   guard). Live-checked expand/collapse + no navigation.
5. **Intervention dirty-file list. DONE 2026-12-14.**
   `Interventions.tsx` renders the full stored `dirtyFiles` list
   inline (scrollable `<ul>`) for `dirty_worktree` blocks and drops
   the truncated generic line; backend stores at most 50
   (`prepare.ts`) — raising that cap is a separate call, not made
   here. Live-checked with 12 dirty files (old display capped at 8).
6. **Dead-code cleanup. DONE 2026-12-14.** Removed unused `query`
   (`App.tsx`) and unused `follow` prop (`OutputPanel` + call site
   in `Lane.tsx`); `tsc` clean, lane live-checked (p1batch +
   laneoff rigs).
7. **Composer/queue a11y nits. DONE 2026-12-14.** Segmented control
   is now `role=group` with `aria-pressed` toggle buttons (no
   tablist semantics it never completed); QueuePanel add-plan input
   gained `aria-label="Plan file to add"`. Live-checked in DOM.
8. **Armed-confirm auto-disarm. DECIDED 2026-12-14: keep.**
   Armed states never time out (house convention since
   Interventions): deliberate Confirm is misclick-safe and a
   surprise disarm mid-thought is worse. Revisit only on evidence
   of armed-state confusion during daily driving.
9. **Commit live-check rigs? DONE 2026-12-14 — committed.**
   Decision: commit (rigs are the only UI regression evidence;
   machine-rebuild loss outweighs brittle-UI gravity, mitigated by
   manual-run placement — not vitest, not CI). Shared scaffolding
   extracted once to `factory/scripts/live/harness.mjs` (server boot,
   WS caller, repo maker, scripted bins, browser, checker);
   `playwright-core` added as a devDependency so the committed rigs
   actually run. Ported + passing: `verify-p1batch` (14/14),
   `verify-laneoff` (7/7), `verify-stale` (11/11), `verify-glance2`
   (9/9). Remainder stays scratch-only in `/tmp/opencode/b4-verify/`
   (slotwait, armed/confirms, fleet/redesign, probe, bind,
   rehearse-g1g3, fixtures) — inventoried with port order in
   `factory/scripts/live/README.md`; port on demand. New UI checks
   go in `scripts/live/` on the harness from now on.
10. **API surface tidy. DECIDED 2026-12-14: keep.** `model.discover`
    and `promptJob.create/update/delete/run` have no dashboard
    callers (composer uses `task.createPrompt`; Import uses
    `provider.probe`; Settings uses `prompt.preview`) but remain the
    config-file/API editing surface, lifecycle test-covered. No
    drive-by removal; deprecate only deliberately, with a caller
    census at the time.
11. **Models bulk enable. DONE 2026-12-14 (operator ask).**
    Models filter bar gains "Enable N filtered" / "Disable N filtered"
    (counts = rows the current search/provider/enabled-only filter
    would actually flip). One backend op `model.setEnabled`
    (`{ids, enabled}` → `{updated, total}`): single transaction,
    dedupes ids, rejects unknown ids/empty lists, counts only real
    changes; mutating-method snapshot event keeps other tabs live.
    Bulk-disable is armed two-step (it can leave zero enabled models
    and block lanes) and a filter change disarms it, so an armed
    confirm never lands on a different set; bulk-enable fires
    immediately (additive, reversible). Test in
    `hardening.test.ts`; live `verify-models-bulk` 9/9.

### P2 — Gated / deferred (triggers; do not build early)

- **SDK / `opencode serve` / raw-`/api` adapter switch (R1):**
  revisit only on a version pair where prompt/health/wait/
  server-manager agree, or as a raw-`/api` spike during G4 with
  real failure shapes. B5 compat spike verdict stands: keep CLI.
- **Interactive terminal** (`xterm.js` + `node-pty`, D1/B6
  cancelled): only if the queued-run model proves insufficient
  during G4. Native-build weight on Node 26 is the known cost.
- **XState:** only if transition bugs recur (9-state table is
  small; historical bugs lived in handlers/IO/policy).
- **TanStack Virtual:** only on measured jank beyond today's caps
  (B9 measured: 30k events/20 projects snapshot ≈15ms median,
  terminal capped at 500k chars; re-measure if G4 shapes exceed).
- **`diff2html` in-lane diffs:** only if the pilot asks (commits +
  verification summaries are visible today).
- **Async git layer:** only if sync-git stalls bite during G4
  (30s timeouts fail loudly, ticks retry — `.5` §7). The hand-rolled
  argv layer's safety posture is the point; do not loosen it.
- **Second harness (Pi/aider/codex, R6):** only once factory
  daily-driving is routine, one adapter at a time behind
  `IOpenCodeAdapter`.
- **Unattended runs (D5):** only post-G4, with the `SECURITY.md`
  isolation recipe + a soak the operator explicitly approves.
  No soak runs until then (hard constraint 2).
- **LAN hardening beyond token:** token is opt-in (R7/R5 trusted
  network). TLS reverse-proxy recipe / in-app token UX only if
  the trust assumption changes. Never secure-context-only APIs.
- **Structured transcript vs `<pre>`:** decided keep `<pre>` at
  B5; revisit only if real-model output proves unreadable in pilot.

## 3. Decisions carried (status)

| ID | Decision | Status |
|----|----------|--------|
| D1 | Queued runs only, no PTY/xterm | Active; revisit only per P2 trigger |
| D2/R1 | Adapter switch evidence-gated; CLI fallback | Spike done 2026-12-14: keep CLI (SDK↔CLI skew shown 3 ways) |
| D3 | Agents run on checked-out branch; factory creates no branches | Active |
| D4 | Per-project parallel lanes, one execution/lane, ⏻ master switch, no global cap | Implemented + tested (`concurrency.test.ts`) |
| D5 | Attended until G4; unattended revisited post-G4 with soak | Active (pilot deferred) |
| D6 | Loopback-only exposure | **Superseded by R7** |
| D7 | Harnesses after G4 | **Superseded by R6** |
| R2 | Pilot G3: `verificationPolicy=required` + `gitPolicy=opencode_managed` | Active for revival (rehearsal used `factory_managed`) |
| R3 | 1 provider slot, raisable in Models UI; slot-full lanes wait in `preparing` | Implemented (`capacity-wait.test.ts`) |
| R4 | Terminal launcher only (`run.sh`); no systemd/pm2 | Active |
| R5 | No security project on the trusted LAN; token optional | Active (see R7 warn) |
| R6 | No second harness this era | Active |
| R7 | Bind `0.0.0.0` by default; tokenless LAN warns (non-critical); `HOST=127.0.0.1` pins loopback | Implemented + live-verified 2026-12-14 |
| — | Pilot deferred indefinitely; prompts edited in config (no editor screen) | Operator direction 2026-12-14 |
| — | Settings stage-template editor kept (per-project workflow config ≠ Prompts screen) | Operator decision 2026-12-14 (P1-3) |

## 4. Risks carried

| Risk | Mitigation |
|------|------------|
| Two writers, one repo (biggest transition risk) | One-writer rule from G2 (factory lane XOR manual process); scoped commits + dirty-remainder warnings are backstop only |
| Factory commits unwanted work | G3 is one tiny watched slice; verification gate; rollback = manual `git revert` |
| Old opencode process alive at cutover | Operator stops it at G2 (HUMAN step); clean-tree gate blocks dirty starts |
| Provider auth absent in spawned env | Allowlisted env still passes `HOME`; verified at G2/G3; Models preflight catches absence |
| Backup mid-WAL-write / crash window | B2 drill passed; restore = stop server, swap DB, clear `-wal`/`-shm`; never copy live DB files |
| Sync git stalls lanes | Known; loud 30s timeouts + tick retry; async git only per P2 trigger |
| Tokenless LAN exposure (new default) | Accepted on trusted network (R5/R7); auth check warns every boot; token is one env var away |
| Auto-imported catalog overwhelms queue UI | Discovered models disabled by default; filters + counts; seed preset remains the only enabled model until curated |
| Config-edited prompts don't reach existing projects | Resolved by P1-2: seed syncs prompt/description for seed-named rows at register/boot; custom jobs remain API-edited |
| Scope creep (interactive terminal, SDK switch) | D1/R1 triggers in P2; spikes on toy data only, no production switch without evidence |

## 5. Hard constraints (carry-over, do not violate)

1. **Do not touch existing repositories** except through factory's
   own queued work after their cutover gate. No manual edits, no
   test runs inside them by the agent.
2. **No soak runs** until the operator explicitly says so.
3. **Backups/search/multi-lane-split remain non-essential** — don't
   prioritize beyond the B2 drill record.
4. **Dashboard over plain HTTP/LAN** — never secure-context-only
   APIs (the LAN bind is HTTP; `localStorage` token storage and
   same-origin WS are the ceiling).
5. **Validate on toy data only** until the pilot is revived.
   Loose behaviour-level tests; batch test executions; live-check
   UI with the `scripts/live/` rigs (manual-run; porting did not
   change the loose-assertion rule).
6. **One writer per repo** during and after transition.
7. Symlinked repos supported; agents run on the checked-out branch
   unless D3 changes.
8. **Pilot is HUMAN-gated and deferred indefinitely.** Agent prep
   must never register, queue, or otherwise contact a real repo;
   gates in `.5` §3 are unchanged for revival.

## 6. Progress log

- 2026-12-14: Plan v8 drafted from `.5` + full audit. Immediate
  fix shipped with the draft: prompt-job seeding restored
  (registration + boot heal) after the Prompts-screen removal left
  new projects with no seeded jobs and a dead-end composer note.
  P1 items open; P0 gated on operator revival.
- 2026-12-14 (P1 batch session): shipped P1-1 (quick-prompt notices
  per branch), P1-2 (seed sync from config, `{created,updated,
  skipped}` + test), P1-4 (Activity truncated-payload expand),
  P1-5 (inline dirty-file list), P1-6 (dead code), P1-7 (segmented
  group + queue aria-label); decided P1-8 (keep no-auto-disarm) and
  P1-10 (keep API surface). Remaining P1: P1-3 (Settings template
  decision, needs operator), P1-9 (rig commit decision),
  P1-11 (bulk enable, only on operator ask). G0: 99 tests, toy
  17/17, pilot 23/23, tsc ×2 clean; live `verify-p1batch` 14/14,
  `verify-laneoff` 7/7. P0 still gated on operator revival.
- 2026-12-14 (P1-9 session): decided + shipped — live rigs committed
  under `factory/scripts/live/` (shared `harness.mjs` extracted from
  the duplicated scratch scaffolding; `playwright-core` devDependency
  so they run). Ported and passing: p1batch 14/14, laneoff 7/7,
  stale 11/11, glance2 9/9. Remaining scratch rigs inventoried in
  `scripts/live/README.md` (port on demand); new UI checks go in
  `scripts/live/` from now on. Remaining P1: P1-3 (operator
  decision), P1-11 (only on ask). G0: 99 tests, toy 17/17,
  pilot 23/23, tsc ×2 clean. P0 still gated on operator revival.
- 2026-12-14 (P1-3 decision): operator decided **keep** the Settings
  stage-template editor — per-project workflow config, distinct from
  the removed Prompts screen. No code change; recorded in §3.
  Remaining P1: only P1-11 (Models bulk enable, only on operator
  ask). P1 list otherwise exhausted; P0 gated on pilot revival.
- 2026-12-14 (P1-11 session, operator "Proceed"): shipped Models
  bulk enable/disable filtered — `model.setEnabled` backend op
  (transactional, dedupe, unknown-id rejection, changed-only count)
  + filter-bar buttons with flip counts; bulk-disable armed and
  disarmed by filter change. **P1 list now fully exhausted.**
  Remaining work is P0 (pilot revival, HUMAN-gated) and P2
  (trigger-gated; do not build early). G0: 100 tests, toy 17/17,
  pilot 23/23, tsc ×2 clean; live `verify-models-bulk` 9/9.
- 2026-12-14 (refactor/cleanup session): survey-ranked sweep, no
  behavior change intended. Backend: deduped the throwing
  `loadProject`/`loadTask` locals into `requireProject`/`requireTask`
  (`db/queries.ts`), unified bounded reads in `files.ts`
  (`readHead`/`readTail`/`readHeadBytes` over one range reader —
  `readTail` now returns null on error like `readHead` instead of
  throwing, which its `?? ''` caller already assumed; repository and
  verification hash share it), unified `pidAlive`/`procCmdline` in
  `system/process.ts` (EPERM now counts as alive in orphan checks),
  wired the previously dead `stopRetention` into shutdown, deleted
  dead exports (`verificationSummary`+`matches`, `currentRun`,
  `hasMethod`, `isWorkTree`, `EventQuery`, `BuiltInTemplate`,
  `InterventionStatus`) and unused imports, moved
  `ACTIVE_TASK_STATUSES` to shared enums. Dashboard: split
  `pages/Lane.tsx` (1251 lines) into `pages/lane/` (OutputPanel,
  Composer, QueuePanel, panels, ProjectPage), extracted one
  `useArmed` hook for all six two-step-confirm sites (Models ×3,
  Settings, Lane queue, Interventions). Scripts: extracted
  `scripts/harness.ts` (server spawn, WS client, repo maker, checks)
  shared by toy-smoke and pilot-rehearsal. Guardrail:
  `noUnusedLocals`/`noUnusedParameters` enabled in both tsconfigs.
  G0: 101 tests, toy 17/17, pilot 23/23, tsc ×2 clean; live rigs
  p1batch 14/14, laneoff 7/7, glance2 9/9, stale 11/11,
  models-bulk 9/9. P0/P2 unchanged.
- 2026-12-14 (refactor sweep 2): shared `PROVIDER_TYPES` in enums
  (backend zod + dashboard selects + `Provider.type` derived from
  it; availability schema uses `AVAILABILITY`), `requiredString`
  dedups the three identical projectId guards in `ws/methods.ts`,
  dead `INTERVENTION_STATUS` removed, pilot reuses harness
  `pidAlive`. Dashboard: `ErrorNote`/`StatusNote` in `lib.tsx`
  replace 30 hand-rolled role=alert/status ternaries (banners and
  the always-on Models count keep their elements), and `Models.tsx`
  split into `pages/models/` (ProvidersPanel, AddModel, ModelRow,
  ModelsPage) mirroring the Lane split. G0: 101 tests, toy/pilot
  exit 0, tsc ×2 clean; live rigs p1batch 14/14, glance2 9/9,
  models-bulk 9/9, stale 11/11, laneoff 7/7 (first attempt crashed
  the Chromium tab under host memory pressure from unrelated
  computronium workers; clean pass on retry). P0/P2 unchanged.
- 2026-12-14 (refactor sweep 3): tests gain `registerRepo(harness,
  files, config?)` in `tests/harness.ts`; 38 inline-createRepo
  registrations migrated (7 files, −89 net lines, unused
  `createRepo` imports dropped). Backend: tasks service uses
  `requireProject` for its three existence guards,
  `projects/service.getProject` delegates to it, and delete/skip
  share a `clearProjectCurrent` helper (retry keeps its distinct
  blocked/error variant). Dashboard: `ExecutionPicker` and
  `TabDetailsPanel` extracted from ProjectPage into `lane/panels.tsx`
  (GitStatus type moved with them; ProjectPage 504→466). Realtime
  client and executions service were surveyed and deliberately left
  cohesive-unsplit. G0: 101 tests, toy/pilot exit 0 (23 named
  checks), tsc ×2 clean; live p1batch 14/14 + laneoff 7/7 +
  glance2 9/9 (one p1batch attempt timed out a waitForFunction
  under the same host memory pressure; clean pass on retry).
  P0/P2 unchanged.
- 2026-12-14 (refactor sweep 4): Drizzle schema enums now come from
  the shared consts (12 sites; `INTERVENTION_STATUS` +
  `VERIFICATION_TRIGGERS` added to enums, `db:generate` confirms no
  schema change) and `InterventionStatus` types the interventions
  service. `loadProvider` joins `db/queries.ts`; models service
  dedups provider lookup (`providerByNameConnection` for
  add/update duplicate checks) and `knownModelIds`. Dashboard:
  shared `useNow(interval, active)` hook replaces Overview's local
  timer and OutputPanel's inline interval; Settings lifts
  `promptFields` to module scope and extracts `UnregisterSection`
  with its own action/armed state. G0: 101 tests, toy/pilot exit 0
  (23 named checks), tsc ×2 clean, live glance2 9/9 + laneoff 7/7.
  P0/P2 unchanged.
- 2026-12-14 (refactor sweep 5): `PROMPT_VARIABLES` single-sourced
  in shared enums (backend copy and dashboard `PROMPT_VARIABLE_LIST`
  were byte-identical duplicates; Settings now imports the shared
  const, backend `findUnknownVariables` reads it too). Execution
  log-file open/end moved from `executions/service.ts` into
  `executions/log.ts` beside `writeLogChunk`. New
  `system/timer.ts` `startTimer` (unref'd interval, sync throws and
  promise rejections routed to onError) now backs both backup and
  retention loops; unit-tested with fake timers. Maintenance
  create/seed and prompt preview use `requireProject`/`loadTask`.
  G0: 102 tests, toy/pilot exit 0 (23 named checks), tsc ×2 clean,
  live laneoff 7/7 + glance2 9/9. Structural dedup pool is now
  essentially dry (realtime client and Overview surveyed, left
  cohesive). P0/P2 unchanged.
- 2026-12-14 (agents slice): OpenCode agent selection end-to-end.
  `opencode run` now gets `--agent <id>` when resolved (adapter +
  `executions.agent` column, migration 0002); resolution order
  per-run task pin (`task.createPrompt` agent, Composer field) >
  prompt-job `meta.agent` > per-stage project config
  (`stageAgents`) > project default (`agent`) > OpenCode default.
  Review executions resolve the review stage agent. `agent.list`
  (new read-only WS method over `opencode debug agents`, hidden
  agents excluded) feeds Settings + Composer datalists with
  free-text fallback; `QuickPrompt` single-sourced into shared
  types and `Summarize status` pins the read-only `plan` agent.
  Toy stand-in echoes its `--agent`; toy-smoke asserts work runs
  as the configured `crunch` and the quick prompt as `plan`.
  New live rig `verify-agents` 6/6. G0: 104 tests, toy 18/18,
  pilot 23/23, tsc ×2 clean. First laneoff attempts exposed a real
  interaction: the WS handler serializes per-client messages, so
  the hang-bin `agent.list` probe (15s × Composer+Settings mounts)
  starved `prompt.quickList` behind it — `listAgents` is now
  probed once per process, cached, 5s timeout, failures resolve
  `[]` (free-text fallback). Final: laneoff 7/7, glance2 9/9,
  verify-agents 6/6 (intermittent Chromium crashes while the host
  was saturated by unrelated computronium workers also occurred).
  P0/P2 unchanged.
- 2026-12-15 (refactor/cleanup sweep, 11 commits `12e8ab2..f09f31b`):
  survey-first pass per "reduce code size and complexity" (three
  parallel area surveys + duplication scans; baseline 104 tests).
  Backend: shared `TERMINAL_*`/`BLOCKED_AVAILABILITY` enums +
  `inArray` sites, dead `hasEligibleWork`/`wakeProject`/`hasActive`
  deleted; `requireExecution`/`loadIntervention`/`getSetting`/
  `setSetting`/`resetTaskForRetry`/`ensureProviderByName` in
  queries, `insertQueuedTask` default executor routed everywhere;
  `providerNameOf`/`displayNameOf` (slash-less identifiers no longer
  corrupt provider names), `insertIntervention`, `probeText`/
  `resultLines`/`porcelainFiles` git helpers, process-group kill
  helpers; `blockTask` folds its blocked transition (12 sites),
  shared `finishExecution` + `raceWithTimeout`; WS param helpers.
  Fixes along the way: scoped `commitAll` false-failure (index
  check), `listAgents` failure-cache, `project.inspect` read-only
  misclass, `schedule` enum, required-suite status derivation,
  failed executions stamp `headSha`. Tests/scripts: drivers
  consolidated into harness (`driveToState` adoption, `stepProject`,
  `gatedAdapter`/`failFirstAdapter`/`insertExecution`/
  `plantRunning`, suite helpers), scripts `waitForPoll`/
  `scratchServerEnv`, `makeRepo` nested-path fix. Dashboard:
  `ArmedButton` (7 sites), form patch helpers + policy-field map,
  blur/localStorage helpers, TabDetails rows-as-data; fixes:
  `advancing` dot, Shell `?`-path active link, ProvidersPanel
  duplicate error render, silent Settings/Composer load errors;
  dashboard build now runs `tsc` (was manual). Net −233 lines
  (15,876 → 15,643 TS/TSX) across 74 files. G0: 105 tests
  (one new identifier-helper test), toy 19/19, pilot 23/23,
  tsc ×2 clean, dashboard build clean. Deferred (noted, not
  built): long-function splits, `useAction` invoke/notice
  unification, live-rig TS conversion — complexity-neutral or
  gated per P2. P0/P2 unchanged.
- 2026-12-15 (refactor/cleanup sweep #2, 16 commits `81d5b42..ae9f4ee`
  + this log): survey-first per "reduce code size and complexity"
  (three parallel area surveys + duplication/dead-code scans;
  baseline 105 tests). This pass weighted correctness fixes and
  single-sourcing over raw line count: net TS/TSX +176 lines
  (15,653 → 15,829; production +76, tests +80, scripts +20),
  bought with five bug fixes — `executions.stop()` overwriting
  terminal statuses, Activity exit code never rendering (number
  vs string check), Settings false-dirty/conflict against the
  live config, byte caps enforced in characters (log +
  coalesce multibyte overshoot/surrogate splits), and
  porcelain rename paths (`old -> new`) feeding scoped commits
  (now `-z` parsing) — plus approval-commit `add -A` sweep when
  no base SHA (unified onto associate semantics via
  `executionCommits`). Dedupe/single-source: `requireRow` +
  `patchProject`/`patchTask` (setTaskStatus folds its
  follow-up write), `errorMessage` in shared (last `any` gone
  with the typed WS script client; pilot/toy on shared
  Snapshot types), shim blocklist as serialized data (tested
  copy == enforced copy), lazy prompt vars (continue template
  no longer spawns git or fails on git timeouts it never
  uses), selector/recovery/main not-found/two-arm helpers,
  Badge label + `isCyclingState`/`isBlockedState`/
  `BLOCKED_AVAILABILITY` predicates, shared `MoveButtons`,
  live-rig `gotoHash`/`waitText` + central page-error assert,
  `driveToState` as a loop over `stepProject`, ~27 internal
  exports unexported, dead shared meta fields removed,
  `pnpm typecheck`/`test` entrypoints, root-declared `ws`,
  `.env*`/DB-sidecar ignores, run.sh+harness dashboard
  freshness incl. shared package, sandbox `FACTORY_PORT` +
  `.dockerignore`. G0: 111 tests (6 new: payload exit codes,
  byte caps ×3, porcelain rename, shim-enforced blocklist),
  toy 19/19, pilot ok, live 56/56 across 6 rigs, tsc ×2 clean,
  dashboard build clean. Deferred (noted, not built):
  long-function splits, `useAction` onSuccess unification and
  CollapsiblePanel (complexity-neutral per sweep #1),
  live-rig TS conversion (sweep #1 deferral stands),
  runCapture extraction for captureOpencode/runner (needs a
  capture test first), generic loadById (drizzle typing cost),
  vitest setup-file DB_PATH (net-0, per-file lines are clearer).
  P0/P2 unchanged.
- 2026-12-15 (refactor/cleanup sweep #3, 21 commits `75d94d3..a2cfe09`
  + this log): survey-first per "reduce code size and complexity"
  (three parallel area surveys + own duplication/dead-code scans;
  baseline 111 tests). Like #2 this weighted correctness over raw
  line count: net +603 lines changed (63 files; production TS/TSX
  +166, tests/scripts +440 — 16 new tests), bought with seven bug
  fixes — preflight crashing when git is missing (unguarded
  spawnSync trim), watchdog path overwriting stop()'s deliberate
  lane block (task reset to pending into a wedged worktree),
  executions.start() re-entry + sync-throw unhandled rejection,
  readVerdict taking the first (quoted) STATUS line instead of the
  verdict, CLI adapter wedging forever on a setsid grandchild
  holding stdout (runner's hard-finish mirrored; runner adopts
  escalateKill) + per-chunk decode splitting multibyte characters,
  remaining char-counted byte caps (executionOutput fallback,
  captureOpencode), and the lane slot-wait note squeezed into the
  controls row (`.lane-slot-note` was never defined). Also:
  reorders skip unchanged rows (~800 writes/click → changed only);
  `createReserved` owns slot give-back; `commitExecutionLeftovers`
  single-sources completion+approval commits; patchProject/
  patchTask adopted at 14 hand-rolled sites (2 unstamped updatedAt
  fixed); dead boot settings writes + isRunning + 5 internal-only
  exports deleted; suiteStatus/select-literal/errorMessage/
  deleteTask micro-dedupe. Dashboard: laneHref/parseProjectRoute
  single-source 8 build + 3 parse sites (routes.ts, unit-tested),
  quickNoticeFor owns the P1-1 wording (+QuickNotice type),
  hasSelectableModel replaces ProjectPage's divergent eligibility
  mirror, Preflight/AddProviderForm extracted (Backups precedent),
  Settings policies derive from shared enums (tsc-exhaustive),
  micro-deletions + a11y (progressbar role, th aria-labels, hero
  ref). Scripts/tests: hello-reply waits replace blind sleep(300)
  in both WS clients (+dead response caches, waiter leaks), stop()
  awaits SIGKILL exit (pilot's sleep(500) deleted), live-harness
  group-kill stop + launch-inside-try drift fixes, p1batch
  catch-swallow poll, snapshot accessors into scripts/harness,
  migrations memoized per process, Harness type + loaders
  single-sourced, closers teardown in ws/log-file tests,
  run.sh↔harness freshness-list guard test. G0: 127 tests
  (16 new), toy 19/19, pilot 23/23, live 56/56 across 6 rigs,
  tsc ×2 clean, dashboard build clean, no orphaned servers.
  Deferred (noted, not built): Settings Prompts extraction
  (preview-reset coupling to the adopt-effect), PanelDock/
  LaneHeader splits (no rig covers Layout drag), Activity
  loadOlder→useAction (extra snapshot.get per page), repeat-insert
  loop + pause/resume CAS-loop dedupes (complexity-neutral),
  captureOpencode↔runSuite full extraction (adapter test surface
  now exists; semantics still differ enough), live-rig TS
  conversion (drift bugs fixed directly; needs typed-call-surface
  decision), loadModules recover() memoization (migrations only —
  recover has test-visible side effects), generic loadById,
  vitest setup-file DB_PATH. One survey item rejected on re-read:
  ProjectPage's idle/finished/blocked/error Pause guard is
  load-bearing. P0/P2 unchanged.
