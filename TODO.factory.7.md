# Software Factory — Plan v9: Remaining Work & Improvements

**Status:** Active plan for backend/refactor items. **UI
direction superseded 2026-12-15 by `TODO.factory.8.md` (v10,
session-centric refocus)** — P1-5's split and all lane-screen
work now live there; P1-6/8/10/11/12 below remain in force.
Supersedes the remaining-work section (§2) and open-gap lists of
`TODO.factory.6.md` (v8); `.6` remains the history record through
refactor/cleanup sweep #3 (`.1`–`.5` likewise). Numbering
restarts here: `.6` P1-1…11 are all done/decided and are not
re-listed.
**Operator direction (carried):** the HUMAN pilot (Stage B, `.5` §3
gates G1–G4) is **deferred indefinitely** — agent work continues
indefinitely on toy/scratch data only, improving UI/UX and hardening
for whenever the pilot is revived. Gates and exit criteria are
unchanged; nothing below pre-empts them with speculative builds.
**Commit state at drafting:** the 2026-12-15 UI tranches (§6) are
**uncommitted** in the working tree on top of `ca57410` (sweep #3
log). Commit them per slice before starting the remaining §2 P1
work (P1-5 split, P1-6, P1-8…12).

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS).
**Bind:** `0.0.0.0` by default since R7 — other LAN hosts open
`http://<this-host>:8091/`; `FACTORY_TOKEN` optional (tokenless LAN
warns in preflight), `HOST=127.0.0.1` pins loopback.

---

## Current state (2026-12-15)

- **130 tests passing**, `tsc` clean (backend + dashboard + tests),
  `factory:toy` all checks PASS, `factory:pilot` PASS,
  `pnpm dashboard:build` clean, committed live rigs **82/82 across
  8 rigs** (full G0 re-run 2026-12-15, tranche 3).
- Shipped 2026-12-15, UI/UX tranche 1 (working tree, uncommitted):
  Models filter-row stretch bug fixed (descendant checkbox matched
  `.activity-filters input`, row was 190px tall) · honest badge
  tones (`run` accent for cycling lanes, `neutral` for
  idle/info/pending/unknown, amber only for paused/warnings —
  `idle`/`info`/`committing` previously rendered as warnings) ·
  terminal collapses while a lane has never run · sidebar brand +
  Projects group + one-line stats, Resume promoted while paused ·
  lane-header action hierarchy (Start/Resume primary, Pause halt,
  Layout ghost, lane switch state) · shared disclosure marker on
  every `<details>` · stats strip, relative `formatAgo` stamps,
  local-time `formatTime` (was UTC) · Activity payloads humanized
  (`method` bare) · mobile: segmented labels fit, queue/intervention
  detail columns hide ≤40rem · Loading gets a Reload button ·
  Settings variable-insert lands at the caret (was end-append;
  brace bug fixed) · Agents grid 2×2, unsaved-changes signal ·
  Add-provider collapsed, Add-model prefix hint · 3 new pure tests
  (`payload` method, `formatTime`/`formatAgo` in `time.ts`).
- Shipped 2026-12-15, UI/UX tranche 2 (working tree, uncommitted):
  finished terminal shrinks to content height (cap 34em; measured
  180px vs ~500px for a short Summarize) · `{{task.plan}}`
  blank-render warning in Composer · shared `PlanChips` (Composer
  pick + Queue click-to-queue) · Overview: Projects unwrapped (no
  double-panel void), all-zero stats hidden at 0 projects, Backups
  collapsed like Preflight (auto-opens on a fresh backup) ·
  Load-built-in armed/disabled in Settings · README test counts
  corrected (98 → 130).
- **Prompt jobs / Models / proven-on-toy** state: unchanged from
  `.6` Current state (seed sync, catalog auto-import disabled-by-
  default, verification gates, failover, slot waits, SIGKILL
  recovery — all still valid, none re-litigated here).
- **Live browser evidence:** 8 committed rigs in
  `factory/scripts/live/` (82/82, tranche 3). Tranche 1–2 scratch
  rigs (`/tmp/opencode/factory-audit/shoot*.mjs`) are superseded
  by `verify-ui-polish.mjs` + `verify-layout.mjs`. Committed suites
  stay loose/behavior-level by design (`.5` constraint 5;
  `scripts/live/README.md` relaxation rule applies).

## 1. Session protocol (how future sessions should work this plan)

1. Read this file, `factory/README.md` gate sheet, and `STRATEGY.md`.
2. Validate on toy/scratch only (temp DBs/repos + scripted adapters +
   scratch browser rigs). Batch test executions; run the full G0 set
   (`factory:test`, `factory:toy`, `factory:pilot`, `tsc` ×2) once
   per slice, not per tweak.
3. UI changes get a live browser check (a rig in
   `factory/scripts/live/`, manual-run; add new checks there on the
   shared harness — scratch rigs are not evidence once the session
   ends, see P1-1).
4. Update this file's Progress log + the relevant item when shipping;
   commit per slice with G0 numbers in the message. Never push
   unprompted; never touch a real repo (hard constraint 1 below).
5. **Brittle tests (operator direction 2026-12-15):** do not let a
   brittle test slow development agility. Relax a loose assertion,
   or disable/remove the test when the behavior is covered
   elsewhere — and say so in the rig/test header. Prefer fewer,
   behavior-level checks over snapshot-y UI assertions.

## 2. Remaining work (prioritized 2026-12-15)

### P0 — On pilot revival (HUMAN-gated; do not pre-build)

Unchanged from `.6` §2 P0; restated so this plan reads standalone:

- **Stage B→G4 pilot** (`.5` §3/§6-B8): G1 shadow registration →
  G2 read-only Summarize → G3 first write
  (`verificationPolicy=required`, `gitPolicy=opencode_managed`, R2)
  on the smallest repo, operator present; G4 exit = ≥10 tasks +
  ≥1 server restart + ≥1 intervention handled. Agent stops at
  every gate; the operator names the repo.
- **B1 Stage-C runbook** from pilot notes (template in
  `factory/README.md` "Pilot notes"): morning/evening routine,
  manual-fix-while-blocked guidance (`.5` §2 row 9), rollback per
  gate. Upgrade sequence and restore drill already live in
  README/`.5` — the runbook promotes them, it does not reinvent them.
- **G4 evidence items** (collect during daily driving, then act):
  real-model output pace/readability in the `<pre>` terminal
  (`.5` §2 row 6); phone live-run feel and panel order (row 18);
  fleet-glance remaining polish from experience at G5 (`.5` §4);
  B5 remainder — mid-run abort fidelity, permissions/session
  handling, real failure shapes (CLI adapter is proven; SDK/raw-
  `/api` revisit only per R1 trigger in P2). Add tranche 1–2
  follow-ups if they show in daily driving: finished-terminal
  height snap at completion (one layout shift, by design), and
  whether collapsed Preflight/Backups hide anything the operator
  actually needs (both auto-open on failure/fresh backup).

### P1 — Agent-doable now (toy-verifiable; pick one per session)

1. **Port a UI-polish live rig (`verify-ui-polish.mjs`). DONE
   2026-12-15** — 19/19 incl. no-page-errors; two rig-side timing
   races fixed in the rig (async inspect chips, snapshot-lag
   terminal height), behavior unchanged.
   Tranche 1–2 behavior currently has zero committed regression
   evidence (scratch rigs in `/tmp/opencode/factory-audit/` die
   with the machine). One rig on the shared harness covering, at
   behavior level: Models filter row normal height with the
   Enabled-only checkbox present (the 190px regression); badge
   tone classes for idle (neutral) vs paused (warn) vs executing
   (run); Preflight collapsed-while-passing + Re-run does not
   toggle it; Backups collapsed at rest, opens after Back up now;
   fresh-lane terminal compact, finished short output
   content-height; Composer plan chips pick + Queue chips queue;
   `{{task.plan}}` warning appears with variable and clears with
   a plan file; Settings armed Load-built-in (first click arms,
   second replaces; disabled when already built-in) and
   variable-insert at caret. Loose assertions only; relax per
   §1.5 rather than deleting coverage silently.
2. **Disclosure dedupe (hook + summary pattern). DONE (hook)
   2026-12-15** — `useDisclosure(autoOpen)` in `hooks.ts` adopted
   by Preflight + Backups; no shared summary component (the two
   summaries differ enough that a component would obscure). Preflight and
   Backups now duplicate the controlled-disclosure logic
   (`open ?? autoOpen`, `onToggle`, summary-row with action
   button + `stopPropagation`). Extract `useDisclosure(autoOpen)`
   into `hooks.ts` and, only if it stays simpler, a summary-row
   shape in `lib.tsx`. The sweep-#1 `CollapsiblePanel` deferral
   ("complexity-neutral") is revisited here on evidence: two
   controlled consumers exist — but a third distinct `<details>`
   shape (Register, Queue) must not be force-fit into it.
3. **Mobile tables → stacked rows. DONE 2026-12-15** —
   `.stack-table` (Queue main + history, Interventions): block
   cards ≤40rem, thead hidden; rig-asserted at 390px. Found and
   fixed en route: `.queue-add` form inputs squeezed to a sliver
   on mobile → wrap + full-width input. Queue and Interventions
   tables still rely on horizontal overflow ≤40rem (detail
   columns now hide, but Work/Status/Actions alone can exceed
   390px with long task labels and armed buttons). Transform
   rows to block cards under 40rem in CSS (actions full-width,
   status inline) — verify at 390px that Retry/Skip/Remove and
   Resolve/Dismiss need no horizontal scroll. Desktop table
   rendering unchanged.
4. **Models page density pass. DONE 2026-12-15** — zero-count
   bulk buttons hidden (not just disabled), Order≡Priority
   stated in the intro, provider table fixed column widths,
   priority-cell note space reserved (`.cell-note`, no row jump).
   `verify-models-bulk` still green within the 82/82 live run. Providers table columns are
   cramped (Name input, bare Connection text, wide Type select);
   Priority column vs Order ↑↓ redundancy is unexplained in the
   UI (both reorder the same queue); bulk Enable/Disable buttons
   render even at 0 filtered; ModelRow `Saved.` note appears
   under the priority input and shifts the row. Decide the
   single obvious reorder mechanism, hide-or-disable bulk actions
   consistently, and reserve status space so rows don't jump.
   Behavior covered by `verify-models-bulk` (filter-scoped
   counts, armed disable) must keep passing — extend that rig,
   don't duplicate it.
5. **Layout-drag rig, then PanelDock/LaneHeader splits. RIG DONE
   2026-12-15** (`verify-layout.mjs` 7/7: ↑↓ reorder, persistence
   across reload, Reset, Done; grip-drag not driven — same
   persisted order via the accessible path). **Split itself
   still pending** — now unblocked by the rig.
   Sweep-#3 deferral stands until a rig covers Layout mode:
   ↑↓ reorder, grip drag, per-device persistence across reload,
   Reset layout, Done exits. Only then split `ProjectPage`
   (largest dashboard file; header controls and dock rendering
   are the seams). No visual change intended.
6. **Settings Prompts extraction. DONE 2026-12-15 (dedicated
   slice, operator-directed)** — prompt-fields block extracted to
   `pages/PromptFields.tsx` owning preview/active-field/refs/
   caret-insert/showPreview; adopt-reset via `adoptKey` effect
   (dirty/conflict baseline semantics in parent untouched).
   Sweep-#3 deferral: extract
   the prompt-fields block only with its preview-reset coupling
   to the adopt-effect understood and covered (dirty/conflict
   baseline semantics are load-bearing — sweep #2 fixed a
   false-dirty bug here). Tranche 2 added armed Load-built-in
   and caret-insert refs inside the same block; extraction must
   preserve both. Success measure is navigability, not lines.
   **Reassessed 2026-12-15 at `.8` S6:** not natural there (S6
   touched no Settings code; the block stays coupled to the
   preview-reset adopt-effect, caret-insert refs, and armed
   Load-built-in state) — deferred again. Extract only bundled
   with a Settings change, never as a cleanup rider.
7. **Activity live-tail reading position. DONE (option 1)
   2026-12-15** — Pause-live toggle (`aria-pressed`): drops the
   snapshot-seq refetch trigger so rows stop shifting; manual
   Refresh still refetches while paused. Rig-asserted. The first page
   refetches on new snapshot seqs, so rows can shift under a
   reader who loaded older pages or is mid-expand. Options, in
   order: pause-live toggle (visible when paused), or stop
   refetching while older pages are loaded (already true) and
   surface a "N new — Refresh" affordance. Decide on daily-
   driving evidence; do not build speculatively beyond a
   session's pick.
8. **`captureOpencode` ↔ `runSuite` extraction. DONE
   2026-12-15** — shared `runCaptured` core in `system/process.ts`
   (spawn/timeout/abort/kill/hard-finish/StringDecoder/settle-once);
   per-caller policy kept (capture: head caps + AppError mapping +
   kill-on-timeout; runner: merged-tail output + SuiteResult
   mapping + escalate + 6.5s hard-finish). Sweep-#3
   deferral; the adapter test surface now exists (hard-finish,
   multibyte decode) but the two capture paths still differ
   enough in semantics (timeout/kill/output caps) that a forced
   unification is a real design step, not a dedupe. Extract the
   shared spawn/timeout/kill core only, keep per-caller policy.
9. **`useAction` onSuccess unification.** Deferred since sweep
   #1: ~15 call sites pattern-match `action.run(...).then(ok =>
   …)` for follow-ups (notice, navigation, form reset, armed
   focus restore). One `onSuccess` option exercised by tests;
   migrate sites mechanically, no behavior change. **Reassessed
   2026-12-15:** deferred again — the `.then(ok)` pattern is the
   exercised surface in the live rigs; migrating ~15 sites for
   syntax only is churn without a behavior payoff. Revisit only
   bundled with a change to `useAction` semantics itself.
10. **Complexity-neutral backend dedupes (batch only with a
    sweep). DONE 2026-12-15** — batch landed: pause/resume CAS
    loops → `transitionWithRetry` tri-state helper; repeat-insert
    loops (`createPromptTurn` repeat + `createTurns`) →
    `insertQueuedTurns` bulk insert. (Sweep-#3 list.)
11. **Live-rig TS conversion decision. DONE 2026-12-15 —
    converted.** Deferred twice; the `.mjs` rigs kept drifting
    (sweep #3 fixed drift directly). Decision: typed surface =
    shared envelope (`WsServerMessage`/`Snapshot` from
    `@factory/shared`) + generic `call<T>(method: string, …)`
    mirroring `scripts/harness.ts`; a method-name union was
    rejected (backend handlers are `Record<string, Handler>`,
    not exported literal keys — a duplicated list would drift
    itself). Rigs + harness converted to `.ts`, run via tsx,
    now covered by `pnpm typecheck`; still manual-run, out of
    vitest.
12. **Opportunistic-only micro-items (sweep-#3 list, net-0).**
    Generic `loadById` (drizzle typing cost), `loadModules`
    `recover()` memoization (migrations only — recover has
    test-visible side effects), vitest setup-file `DB_PATH`
    (per-file lines are clearer). Do opportunistically; none
    justifies a dedicated session. **ASSESSED 2026-12-15 — all
    three stay skipped, reasons confirmed on re-read (see log);
    adjacent stale `task` error strings fixed instead.**

### P2 — Gated / deferred (triggers; do not build early)

Carried from `.6` §2 P2 (unchanged triggers, summarized):

- **SDK / `opencode serve` / raw-`/api` adapter switch (R1):**
  revisit only on a version pair where prompt/health/wait/
  server-manager agree, or as a raw-`/api` spike during G4 with
  real failure shapes. Keep CLI.
- **Interactive terminal** (`xterm.js` + `node-pty`, D1/B6
  cancelled): only if the queued-run model proves insufficient
  during G4. **Structured transcript vs `<pre>`:** keep `<pre>`
  unless real-model output proves unreadable in pilot.
- **XState:** only if transition bugs recur. **Async git layer:**
  only if sync-git stalls bite during G4; never loosen the argv
  safety posture.
- **TanStack Virtual / delta snapshot patches:** only on
  measured jank or snapshot cost beyond today's caps (B9: 30k
  events/20 projects ≈15ms median; terminal capped 500k chars).
  Re-measure at G4 shapes first; patches are the larger build.
- **`diff2html` in-lane diffs:** only if the pilot asks.
- **Second harness (Pi/aider/codex, R6):** only once factory
  daily-driving is routine, one adapter at a time.
- **Unattended runs (D5) + multi-hour soak:** only post-G4, with
  the `SECURITY.md` isolation recipe + an operator-approved soak.
  No soak runs until then (hard constraint 2).
- **LAN hardening beyond token:** TLS recipe / in-app token UX
  only if the R5 trust assumption changes. Never
  secure-context-only APIs.
- **Off-machine backups + restore helper:** B2 drill passed with
  manual copy-over; automate only if a second machine enters
  the backup story.
- **Sidebar lane search/grouping + Alt beyond 9:** only if
  active lanes exceed the Alt+1–9 window in daily driving
  (portfolio today registers 6). Overview Register-form
  placement (currently below Projects) moves only on
  registration-friction evidence at full portfolio size.

## 3. Decisions carried (status)

From `.6` §3, unchanged (D1 queued-runs-only · D2/R1 CLI adapter
evidence-gated · D3 checked-out branch · D4 parallel lanes + ⏻
switch · D5 attended until G4 · R2 pilot G3 policies · R3 slot
waits · R4 terminal launcher · R5/R7 trusted LAN + optional token ·
R6 no second harness this era · pilot deferred, prompts in config ·
Settings stage-template editor kept). New since `.6`:

| Decision | Status |
|----------|--------|
| Badge tones carry semantics: `run` for cycling states, `neutral` for idle/info/pending/unknown, amber only paused/warnings | Shipped 2026-12-15 (tranche 1); rig coverage in P1-1 |
| Diagnostics are disclosures, not permanent panels: Preflight collapsed while passing, Backups collapsed at rest; both auto-open on failure/fresh state | Shipped 2026-12-15 (tranches 1–2) |
| Terminal height by execution state: empty compact, running dominant (54dvh), finished content-height capped 34em | Shipped 2026-12-15 (tranches 1–2) |
| Displayed times are local wall-clock (`time.ts`); relative stamps on glanceable surfaces | Shipped 2026-12-15 (tranche 1) |
| Overwriting a custom stage prompt via Load-built-in is armed (house destructive convention extended to field replacement) | Shipped 2026-12-15 (tranche 2) |
| Brittle tests may be relaxed/disabled when behavior is covered elsewhere, with the reason stated in the test/rig | Operator direction 2026-12-15; see §1.5 |

## 4. Risks carried

From `.6` §4, unchanged (two writers · unwanted commits · old
process at cutover · provider auth env · backup/WAL window · sync
git stalls · tokenless LAN accepted · catalog overwhelm mitigated
by disabled-by-default · scope creep via D1/R1 triggers). New:

| Risk | Mitigation |
|------|------------|
| Collapsed Preflight/Backups hide a needed state | Both auto-open on failure/fresh backup; summary always shows verdict/counts — watch at G4 (P0 evidence item) |
| Finished-terminal shrink reads as "output lost" | Title/model/elapsed/picker stay visible; height follows line count, content scrolls inside — watch at G4 |
| Uncommitted tranche 1–2 work lost before commit | Commit per slice at next session start (§1.4); scratch rigs re-derivable from §6 entries |
| Mobile card-table reflow (P1-3) breaks row actions | CSS-only, desktop untouched; verify Resolve/Dismiss + Skip/Remove at 390px before shipping |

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
   change the loose-assertion rule). Brittle-test relaxation per
   §1.5 is allowed and preferred over contorting behavior.
6. **One writer per repo** during and after transition.
7. Symlinked repos supported; agents run on the checked-out branch
   unless D3 changes.
8. **Pilot is HUMAN-gated and deferred indefinitely.** Agent prep
   must never register, queue, or otherwise contact a real repo;
   gates in `.5` §3 are unchanged for revival.

## 6. Progress log

- 2026-12-14: Plan v8 (`.6`) drafted from `.5` + full audit.
  History through 2026-12-15 refactor/cleanup sweep #3 (HEAD
  `ca57410` at drafting) lives in `.6` §6 — including the sweep-#3
  deferral list adopted wholesale into §2 P1 above
  (Settings extraction, PanelDock/LaneHeader splits,
  captureOpencode↔runSuite, useAction unification, live-rig TS,
  loadById/recover-memo/vitest-setup micro-items). G0 at sweep #3:
  127 tests, toy 19/19, pilot 23/23, live 56/56, tsc ×2 clean.
- 2026-12-15 (UI/UX tranche 1, working tree): screenshot-driven
  audit pass (disposable instance, before/after shots). Fixed the
  Models filter-row stretch (190px), badge-tone semantics, UTC
  clock, caret-less variable insert, stacked checkbox labels;
  added sidebar brand/hierarchy, stats strip, shared disclosure
  markers, relative stamps, mobile column hides, Loading reload,
  collapsed Add-provider, Add-model prefix hint. G0: 130 tests
  (3 new), tsc ×2 clean, dashboard build clean, toy PASS.
- 2026-12-15 (UI/UX tranche 2, working tree): finished-terminal
  content height, `{{task.plan}}` blank warning, shared
  `PlanChips` (Composer + Queue), Overview unwrap/stats-hide,
  Backups disclosure, armed Load-built-in, README counts
  98 → 130. Verified live (warning toggle, armed flow,
  in-DOM terminal heights). G0 as tranche 1; `factory:pilot`
  and committed live rigs not re-run (dashboard-only slice).
- 2026-12-15: Plan v9 (this file) drafted. P0/P2 carried from
  `.6`; P1 refreshed with evidence-based UI items (P1-1…4, 7)
  ahead of the carried refactor deferrals (P1-5, 6, 8–12).
  Next session: commit tranches 1–2 per slice, then P1-1.
- 2026-12-15 (UI/UX tranche 3, working tree): P1-1 done —
  `verify-ui-polish.mjs` (19 checks) + `verify-layout.mjs`
  (P1-5 rig half, 7 checks) committed to `scripts/live/`;
  P1-2 done — `useDisclosure` hook adopted by Preflight +
  Backups; P1-3 done — `.stack-table` block-card rows ≤40rem
  for Queue/Interventions + `.queue-add` mobile wrap; P1-4
  done — zero-count bulk buttons hidden, Order≡Priority
  stated, provider column widths, `.cell-note` reserves row
  height; P1-7 done — Activity Pause-live toggle (seq trigger
  dropped, manual Refresh intact). P1-9 reassessed and
  deferred again (see item). Full G0: 130 tests, tsc ×2 clean,
  toy PASS, pilot PASS, live 82/82 across 8 rigs. Remaining
  P1: P1-5 split (rig now in place), P1-6 Settings extraction,
  P1-8 capture core, P1-10/11/12 opportunistic.
- 2026-12-15 (refocus): operator redirected from layout work to
  a session-centric model (per-prompt Continue/Fresh/Fork;
  context-full handled by collecting remaining work into the
  plan-file sequence). UI direction moved to
  `TODO.factory.8.md` (v10); this file keeps backend/refactor
  items P1-6/8/10/11/12 and the pilot P0.
- 2026-12-15: **P1-8 done** (after `.8` S6, `330297c`). Shared
  `runCaptured` core extracted to `system/process.ts`: detached
  group spawn, clamped timeout + abort, kill policy knob
  (`kill` = immediate group SIGKILL + settle; `escalate` =
  SIGTERM→SIGKILL via `escalateKill`), optional hard-finish
  (destroy stdio + settle `hardFinishMs` after a kill when
  `close` never fires — daemonized-grandchild guard),
  StringDecoder streaming to per-stream callbacks with tails
  flushed before settle-once resolution `{exitCode, timedOut,
  aborted, spawnError?, durationMs}`. Callers keep policy:
  `captureOpencode` (models/service) keeps byte-accurate head
  caps (4MB/64KB) + AppError mapping, kill-on-timeout, no signal;
  `runSuite` (verification/runner) keeps merged stdout+stderr
  tail (`OUTPUT_LIMIT`) + exact SuiteResult status chain,
  escalate + 6.5s hard-finish. Side benefit: runner output now
  decodes via StringDecoder (was per-chunk `toString()` — split
  multibyte became U+FFFD in counted output; counts behavior
  otherwise unchanged). Executions adapter untouched (its
  streaming/JSONL/E2BIG-retry policy differs most; adopt later
  only bundled with its own change). Tests: +4 `runCaptured`
  core tests in `unit.test.ts` (capture+exit, kill-timeout,
  abort-escalate, pre-aborted kill-mode, spawn-error);
  suite-runner hard-finish anchor passes through the new core.
  G0: 167 tests, toy 18, pilot 22,
  tsc ×2 clean. Remaining P1: P1-6 (deferred at `.8` S6),
  P1-10/11/12 opportunistic; pilot P0 HUMAN-gated.
- 2026-12-15: **P1-10 done** (sweep batch, both items).
  `transitionWithRetry` in `projects/control.ts`: the pause and
  resume 3-attempt reload-and-retry loops collapse to one helper
  returning `moved | settled | exhausted` (`settledStates` =
  another actor already satisfied the caller — pause settles on
  paused/finished and returns without touching the execution,
  exactly as before; resume settles on any state outside
  paused/finished/error via the `PROJECT_STATES` complement).
  Conflict errors (`pause_conflict`/`resume_conflict`, 409) and
  every reachable path preserved; reliability pause/resume/
  stop tests green. Repeat-insert: `insertQueuedTurns` bulk
  helper in `turns/service.ts` (shared `queuedTurnRow` builder;
  single-row `insertQueuedTurn` kept for one-offs) — the
  `createPromptTurn` repeat loop and `createTurns` loop now emit
  one multi-row INSERT inside their existing transactions
  instead of one statement per row; order/positions/ulids and
  the `already_queued` skip logic unchanged (prompt-jobs
  repeat:2 and ops createMany tests cover both paths). G0:
  167 tests (unchanged count), toy 18, pilot 22, tsc ×2 clean.
  Remaining P1: P1-6 (deferred — extract only bundled with a
  Settings change), P1-11 rig-TS decision, P1-12 opportunistic;
  pilot P0 HUMAN-gated.
- 2026-12-15: **P1-11 done — decision landed cleanly, rigs
  converted.** Surface decision (see item): shared envelope
  types + `call<T>` generic; method-name union rejected with
  reason. `scripts/live/harness.mjs` + 8 rigs →
  `.ts` (git mv, logic/comments preserved; harness typed with
  `Boot`/`RigContext`/`Checker` over `WsServerMessage` +
  `Snapshot`, `call<T>` mirroring `scripts/harness.ts:217`;
  rigs gained `<Project>`/`<Snapshot>`/`<Provider>` type args at
  field-access sites, implicit-any helper params annotated,
  DOM casts inside `page.evaluate` callbacks). Root tsconfig
  already includes `scripts/**/*.ts`, so `pnpm typecheck` now
  covers rigs at zero config cost; `factory:live` runs
  `pnpm exec tsx scripts/live/verify-*.ts` (same tsx precedent
  as toy/pilot scripts; rigs remain manual-run, out of vitest,
  fail-fast). `scripts/live/README.md` filenames updated.
  Verified: tsc ×2 clean, full `factory:live` 8 rigs exit 0
  (ui-polish 19/19 spot + full set), suite 167, toy 18,
  pilot 22. Remaining P1: P1-6 deferred as above, P1-12
  opportunistic-only; pilot P0 HUMAN-gated. `.7` P1 list is
  now exhausted except deferred/opportunistic items.
- 2026-12-15: **P1-12 assessed — listed items stay skipped.**
  `loadById`: the 8 `loadXxx` one-liners stay — Project/Turn/
  Execution loaders cast to shared types (row ≠ shared shape),
  so a generic returns row types and pushes casts to call
  sites; the inferred-row loaders (model/provider/maintenance/
  intervention) are clearer explicit than a drizzle-generic
  (`eq(table.id)` column typing is the flagged cost). Net-0
  confirmed. `recover()` memoization: wrong on purpose —
  `tests/harness.ts:20-22` records migrations memoized but
  recover per load; recovery tests plant crashed rows and rely
  on `loadModules()` triggering reconciliation. Setup-file
  `DB_PATH`: 18 explicit per-file lines stay — a global setup
  would also hit DB-free files (unit/auth/egress/…) and hide
  each file's isolation choice; no bug class addressed.
  Adjacent wart found + fixed instead: S4 rename leftovers —
  `requireTurn` label `'task'` → `'turn'` ("turn not found")
  and `createTurn` duplicate error `'task is already queued'`/
  `'task_exists'` → `'turn is already queued'`/`'turn_exists'`
  (no dashboard/test consumers match either string — grepped).
  G0: 167 tests, toy 18, pilot 22, tsc ×2 clean. `.7` P1 list
  closed: every item done, deferred with reason (P1-6), or
  assessed-skipped (P1-12). Remaining overall: pilot P0
  (HUMAN-gated) + P2 gated items on their triggers.
- 2026-12-15: **P1-6 done** (operator-directed dedicated slice;
  the two prior deferrals were against forcing it as a cleanup
  rider — as the picked item with rig coverage it lands
  cleanly). Prompt-fields block (textarea ×3, hint row,
  Load-built-in armed/plain/disabled tri-state, Clear, Preview
  + unknown-vars notice, variable-insert disclosure) extracted
  from `Settings.tsx` (431→~310 lines) to
  `pages/PromptFields.tsx`. Coupling handled explicitly:
  preview state moved into the child; the parent adopt-effect
  (clean-form external-save adoption) bumps `adoptKey` where it
  used to clear preview inline, and the child clears on
  `adoptKey` change — same trigger points, no remount, focus
  preserved (the Reload-saved-values button deliberately does
  NOT bump it, matching prior behavior). Caret-insert refs +
  `activeField` moved with the block; armed Load-built-in
  receives parent `armed`/`busy` (arm keys unchanged:
  `load-builtin:<field>`). Dirty/conflict baseline logic,
  save flow, and UnregisterSection untouched in parent.
  Verified: tsc ×2 clean, dashboard build clean, ui-polish
  19/19 (caret insert + armed Load-built-in are rig-asserted
  through the extracted component), full `factory:live` 81/81
  across 8 rigs exit 0, suite 167, toy 18, pilot 22. `.7` P1
  list now fully closed — remaining: pilot P0 (HUMAN-gated),
  P2 on triggers.
