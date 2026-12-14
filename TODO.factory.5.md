# Software Factory — Plan v7: Transition & Remaining Work

**Status:** History (shipped passes/milestones). Remaining work
superseded by `TODO.factory.6.md` (Plan v8, 2026-12-14), which also
records the indefinite pilot deferral and operator directions since.
Originally superseded the remaining-work section of
`TODO.factory.4.md` (passes #5/#6 shipped there; `.1`–`.3` are history).
**Hard constraint for everything below:** do not touch the operator's
existing repositories. They are under active development in other
opencode processes right now. Factory is meant to *replace* those
processes, repo by repo, only through the cutover gates in §3 — never
by reaching into a repo outside its own queued work.

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS, ~15.3k LOC).

---

## Current state (2026-12-14)

- Milestones A–E + passes #1–#6 shipped. **98 tests passing**,
  `tsc` clean (backend + dashboard + scripts), `factory:toy` green,
  `factory:pilot` green (23 checks, 2026-12-14), live-browser checks green.
- **Stage A shipped 2026-12-14:** B3+B7 pilot install kit (`factory/run.sh`
  build-if-needed launcher with `--check`, verified fresh/stale/no-`.env`
  paths + pilot-profile boot HTTP 200; `factory/.env.pilot.example`),
  B1-minimal gate sheet in `factory/README.md` (G0–G3 + rollback + expected
  preflight), B2 manual restore drill passed on a disposable DB (no
  `factory:restore` helper — no friction). G0 re-verified same day:
  `factory:test` 85/85, `factory:toy` 17/17, `factory:pilot` 23/23.
  **Next: Stage B (B8 HUMAN pilot, G1→G3 on the smallest repo) — agent
  stops here; no real repo is touched without the operator present.**
- **B5 compat spike done early 2026-12-14** (Stage B still HUMAN-gated and
  untouched): SDK 1.19.6 ↔ CLI v2.5.1 `serve` mismatched on prompt shape,
  health, wait, and server-manager stdout parsing; manual-spawn v2 `/api`
  works raw. Verdict: keep CLI adapter per R1. Detail under B5 in §6.
- **B4 verified early 2026-12-14 (toy browser drive, 11/11):** all four
  composer `startHint` branches + runnable control + blocked note + paused
  banner render correctly. Bug found & fixed: `system.pause` emitted no
  event, so other dashboards kept a stale paused flag until reload — now
  `system.paused`/`system.resumed` events append (`ws/methods.ts`, regression
  test in `tests/ws.test.ts`; suite 86 green, toy 17/17, pilot 23/23).
  Known minor: rapid cross-client mutations can leave a transient stale
  snapshot until the next event (hint asserts were against settled state).
- **B9 measurement done early 2026-12-14 (toy/scratch):** backend flat at
  30k events / 20 projects / 5k tasks+executions (snapshot median 14.9ms,
  indexed queries ~0.3ms, worst search scan 7ms); browser terminal held at
  its 500k-char cap with instant scroll. No virtualization warranted.
  Wart fixed from the measurement: coalesce now keeps head+tail so a >1MB
  burst no longer eats the live stream tail (`events/coalesce.ts` +
  `tests/coalesce.test.ts`). Detail under B9 in §6.
- **§4 simplification done early 2026-12-14:** `handlers.ts` (603 lines)
  split verbatim by phase into `orchestration/handlers/{prepare,execute,
  check,verify,commit,shared,index}.ts` (largest now 173 lines; barrel
  preserves the public API; dead `ws/commands.ts` deleted, zero refs).
  No behaviour change: `tsc` clean, 88/88 tests, toy 17/17, pilot 23/23.
- **Stage-B UI rehearsal done 2026-12-14 (toy):** G1 register → G2
  Summarize → G3 first write driven through the real dashboard UI on a
  disposable repo with the scripted toy agent — 15/15 checks
  (registration deep-links to lane; summarize leaves HEAD/tree
  unchanged; `verificationPolicy=required` set via Workflow settings —
  factory default is `none`, gate sheet now says so explicitly; one
  agent commit; build suite passed; tree clean). Scratch rig only
  (`/tmp/opencode/b4-verify/rehearse-g1g3.mjs`, not committed, like the
  B4/B5/B9 probes); no production code changed.
- **Fleet-glance + disconnect banner 2026-12-14 (operator-directed
  UI/UX pass):** Overview cards now show a ⏻ off chip (master switch),
  the blocked reason (`reasonLabel` + needs-intervention line), and
  running elapsed (20s local tick in `Overview.tsx`, no server load);
  the sidebar marks lane-off lanes; Shell shows a last-known-state
  banner while disconnected (auto-reconnect + forced hello resync).
  Live toy browser check 9/9 (card-scoped asserts; server SIGINT +
  restart recovered with no tab reload); G1–G3 UI rehearsal still
  15/15; G0 green (90/90, toy 17/17, pilot 23/23, tsc clean).
  Dashboard-only plus one CSS banner margin.
- **Lane-off hints + slow-call timeouts 2026-12-14 (operator-directed
  robustness pass):** composer `startHint` gained a disabled-first
  branch (a ⏻-off lane previously got the misleading Press-Resume
  remedy — Resume still cannot dispatch while disabled; quick prompts
  now explain queued-but-off instead of silently not running), and
  dashboard `call()` budgets legitimately slow operations
  (`snapshot.get` 60s — it can wait behind another client's 30s sync
  git call; `project.register`/`inspect`, `system.backup`,
  `system.stopExecutions` 120s), with the budget named in timeout
  errors. Live toy browser check 7/7; `callTimeoutMs` unit test;
  G0 green (91/91, toy 17/17, pilot 23/23, rehearsals 15/15 + 9/9).
- **Log file + upgrade-order fix 2026-12-14 (operator-directed
  robustness pass):** opt-in `FACTORY_LOG_FILE` sends Fastify/pino
  logs to a file instead of only the `run.sh` terminal (diagnostics
  survive a closed terminal; one startup rotation to `.1` over
  50MB; token redaction unchanged; unset = stdout exactly as
  before), boot-tested in `tests/log-file.test.ts`. README Upgrade
  sequence corrected (Back up now BEFORE Stop — the backup step
  previously sat after it). G0 green (92/92, toy 17/17, pilot
  23/23, tsc clean both configs).
- **Intervention armed confirms 2026-12-14:** Approve & commit
  (commits the dirty tree) and Resolve & requeue (can relaunch work)
  were one-click while the safer Dismiss needed a confirm — an
  asymmetric misclick hazard. Both are now armed two-step confirms
  mirroring Dismiss (`components/Interventions.tsx`, covering the
  Overview and Lane panels; queue Skip/Remove and Unregister already
  had confirms). Live toy check 8/8: a `human_approval` intervention
  arm-click neither resolves nor commits, the confirm commits
  exactly once with a clean tree; same for Resolve on a
  `dirty_worktree` intervention. G0 green (92/92, toy 17/17, pilot
  23/23, G1–G3 UI rehearsal still 15/15).
- **Probe result notice 2026-12-14:** Models → Probe & discover
  discarded its counts, so "ran, nothing new" looked identical to
  "did nothing". The panel now shows them in a `role=status` notice
  (models reported / added / providers healthy / health updates,
  cleared on re-probe), from the existing `provider.probe` result
  (`discovered/added/healthy/updated` — server unchanged, probe is
  already async-spawned with a 15s cap). Live checks 5/5 twice: first with a fake
  `opencode models` binary for exact counts (2 reported/2 added → 0
  added — the toy stand-in cannot be used here, it edits+commits in
  cwd), then re-verified against the real `opencode` v2.5.1 binary
  (816 reported/added, 6 providers healthy → 0 added on re-probe;
  scratch DB only, `opencode models` itself is read-only). Instance lock audited same day: already robust (PID +
  cmdline liveness, stale takeover, instructive errors) — no change.
- **Provider-slot waits 2026-12-14 (pulled forward from G5):** a lane
  that found every selectable provider at its concurrency cap blocked
  with a misleading `no_available_model` intervention, contradicting
  R3's "serialize on the slot". It now stays in `preparing` (no task
  block, no intervention; `selector.hasCapacityWait()` distinguishes
  slot-full from down/cooling/none-enabled, which still block) and
  the next reconciler tick retries automatically; raising slots in
  the Models UI also takes effect on that tick. Overview cards show
  `waiting for provider slot` in this state (the dashboard mirrors
  the selector's capacity test over snapshot providers/models).
  Regression tests `tests/capacity-wait.test.ts` (wait-then-auto-
  dispatch; outage still blocks); live toy browser check 6/6
  (scratch `/tmp/opencode/b4-verify/verify-slotwait.mjs`: lane B
  parked pending with zero interventions while A held the only
  slot). G0 green (94/94, toy 17/17, pilot 23/23, tsc clean both
  configs).
- **Lane slot-wait note + verification guard + timeout budgets
  2026-12-14:** the slot wait landed in Overview in the previous
  pass; the Lane header now shows the same waiting note, both via
  one shared `hasCapacityWait` (`dashboard/src/capacity.ts`,
  unit-tested including the expired-cooldown sweep mirror). Lane
  Verification "Run now" is disabled while a run is in flight — it
  previously force-started a second suite set in the same worktree
  on a click during the gate run. Client call budgets completed:
  `system.preflight`, `project.git`, `project.commits`,
  `provider.probe`, and `model.discover` join `snapshot.get` at 60s
  (git-read/preflight calls can wait behind another client's 30s
  sync git call; discovery/probe wait on the async-spawned
  `opencode models`). Live toy browser check 9/9 (scratch
  `/tmp/opencode/b4-verify/verify-lane-slotwait.mjs`). G0 green
  (96/96, toy 17/17, pilot 23/23, tsc clean both configs).
- **Fleet-glance #2 + first-run guidance 2026-12-14 (operator
  deferred the HUMAN pilot indefinitely; pre-pilot UI/UX hardening
  continues in the meantime):** sidebar lanes now carry a ⚠ glyph
  when blocked/error (matching the ⏻-off glyph; previously the
  color dot was the only cue), and the browser tab title warns ⚠
  on non-lane routes while any lane is blocked/error (on-lane
  title behavior unchanged). The Lane terminal no longer blanks on
  first visit: no execution yet → guidance to queue work in the
  composer; running-but-silent → `Waiting for output…`. Activity
  filter inputs/select gained aria-labels and Refresh disables
  while loading. Models blur-saves (provider name/slots/type,
  model priority) now confirm with a `Saved.` / `Provider saved.`
  status notice, so raising Slots per R3 visibly lands. Live toy
  browser check 9/9 (scratch
  `/tmp/opencode/b4-verify/verify-glance2.mjs`). G0 green (96/96,
  toy 17/17, pilot 23/23, tsc clean both configs).
- **Armed confirms everywhere + field ergonomics 2026-12-14:** the
  last four native `confirm()` sites (provider Remove, model
  Remove, prompt-job Delete, project Unregister) now use the house
  two-step armed pattern (first click arms with danger styling +
  explanatory title, second click executes; failed calls disarm via
  the shared action error path) — zero native confirms remain,
  matching Interventions and queue Skip/Remove. Mobile tap targets
  completed: inputs/selects join buttons at 44px min-height under
  the 62.5em breakpoint (textareas already tall). Keyboard focus:
  `input/select/textarea:focus-visible` now gets the same accent
  outline buttons/links/summaries had (mouse focus still border-
  only). Live toy browser checks 15/15 (scratch
  `/tmp/opencode/b4-verify/verify-armed.mjs`: arm-then-execute
  asserted against snapshots for all four sites; 390px viewport:
  no horizontal overflow, composer input 44px). G0 green (96/96,
  toy 17/17, pilot 23/23, tsc clean both configs).
- **LAN bind by default 2026-12-14 (operator-directed, R7):**
  `pnpm factory` now listens on `0.0.0.0` (config default `HOST`;
  `.env.example` / `.env.pilot.example` updated, `run.sh` prints
  the LAN URL). Other LAN hosts open `http://<this-host>:8091/` —
  dashboard and WS already use same-origin `location.host`.
  Tokenless LAN auth is now a non-critical preflight *warn*
  instead of a critical failure, so boot no longer pauses on a
  permanently-red check (`START_PAUSED` still pauses deliberately);
  set `FACTORY_TOKEN` to require the `?token=` handshake, or
  `HOST=127.0.0.1` to pin loopback. Verified live with
  `HOST`/`FACTORY_TOKEN` unset (scratch
  `/tmp/opencode/b4-verify/verify-bind.mjs`, 6/6: HTTP 200 via
  loopback and LAN IP, auth warn non-critical, preflight ok).
  G0 green (97/97, toy 17/17, pilot 23/23, tsc clean both configs).
- **Prompts screen removed; full model catalog; Lane streamlined
  2026-12-14 (operator feedback):** (1) The Prompts screen is gone
  (page, nav link, route with redirect to first lane) — built-in
  prompt jobs are seeded per project from backend config
  (`prompts/seeds.ts`, editable in config files, no prompt editor
  per operator direction) and run from the lane composer's
  Prompt-job mode; the composer already covers plan/custom/job
  issuing, repeat, and plan-file options. Backend promptJob APIs
  unchanged. (2) Models: first boot with only seeded presets now
  auto-imports the full OpenCode catalog in the background
  (`discoverModels` after listen, never blocking); discovered
  models insert **disabled** so the selection queue is unchanged
  until the operator ticks Enabled — the Models page gains
  search/provider/enabled-only filters with a showing-count for
  catalogs of 800+, and the probe button reads "Import all models
  from OpenCode". Seed presets stay enabled. (3) Lane: quick
  prompts moved from the crowded header into the Composer (their
  only issuing surface; Queue-run stays the single primary
  button), header badges trimmed (sha + disabled duplicates
  dropped — both still in Tab details / the ⏻ toggle), and the
  duplicate Pause+Stop pair merged into one Pause button (they
  were the same backend call; it keeps the independent busy flag
  so a slow queue action can never disable the halt button).
  Live toy browser check 13/13 (scratch
  `/tmp/opencode/b4-verify/verify-redesign.mjs`: boot import +
  disabled defaults, filter/enable, composer quick prompt runs,
  single Pause halts, `#/prompts` redirects, no sidebar link).
  G0 green (98/98, toy 17/17, pilot 23/23, tsc clean both configs).
- Proven end-to-end on disposable data: verification-gated
  `factory_managed` commits, provider failover + cooldowns, Lane
  Stop/Resume on the same task, dirty-tree interventions
  (Resolve/Dismiss), SIGKILL restart mid-run with orphan recovery,
  mid-stream scroll pinning, mobile layout.
- Deps are already lean and mature: Fastify + `@fastify/websocket` +
  `@fastify/static`, `ws`, `better-sqlite3` + Drizzle, `pino`, `zod`,
  `ulid`; dashboard React + zustand + vite. No UI-test harness (by
  design — see pass #6; live checks stay ad-hoc and loose).
- Per-project parallelism (operator decision, supersedes the old
  global cap): lanes run in parallel, each lane serial internally
  (one active execution, one in-process control thread), each with a
  master ⏻ Lane on/off switch; breadth is bounded by per-provider
  concurrency slots. `MAX_EXECUTIONS` is removed.
- Safety posture: starts paused, loopback bind by default,
  clean-tree gate on first dispatch,
  destructive-git shim, agents run on the checked-out branch.

## 1. Target operating picture

One factory instance on this machine replaces the per-repo ad-hoc
opencode processes. The operator opens one dashboard, registers each
repo once as a lane, queues plans/prompts per lane, and watches
interventions. Factory never pushes, never merges, never creates
branches, and never edits a repo except through a queued run the
operator started. Deleting factory (DB + data dir) leaves repos with
only the commits factory made — nothing else to unwind.

Non-goals: cloud/multi-user hosting, unattended runs before the
post-pilot gate (§6, D5), replicating an interactive terminal unless
decision D1 says otherwise.

## 2. Operator lifecycle — simulated, with gaps

Every action the operator will actually take, mapped to today's
support. **Gap** = work still needed before/at cutover.

| # | Moment | Today | Gap / risk |
|---|--------|-------|------------|
| 1 | First install | `pnpm install`, build dashboard, run server in a terminal that must stay open | Resolved Stage A (R4 supersedes systemd): `./run.sh` terminal launcher, build-if-needed. |
| 2 | First visit | Loopback, no token needed; LAN needs `FACTORY_TOKEN` + `?token=` once | Documented; pilot profile (B7) pins loopback. |
| 3 | Register a repo | Path form; symlinks canonicalized; duplicate-safe | **Portfolio sync must be OFF** during transition or workspace projects auto-register. B7 profile sets `DISABLE_PORTFOLIO_SYNC=true`. Registration itself never writes to the repo. |
| 4 | Preflight | Overview panel, plain-words checks | None known. |
| 5 | Queue plan / prompt | Composer (plan / prompt-job / custom), quick prompts, drag-reorder | None known; custom-prompt queue notice is state-aware (pass #6, + lane-off branch 2026-12-14). Prompts screen removed 2026-12-14: jobs are seeded per project from backend config and run from the composer — no prompt editor (operator direction). |
| 6 | Watch a run | Live terminal, pin/↓live verified mid-stream | Real-model output pace untested (pilot G2/G3); empty-terminal guidance landed 2026-12-14 (see Current state). |
| 7 | Stop / pause / resume | Lane Stop halts + pauses; Resume continues same task (rehearsed) | None known. |
| 8 | Blocked lane | Intervention explains cause; Resolve requeues, Dismiss abandons, Retry revives | Resolved 2026-12-14: browser-verified on toy (11/11); `system.pause` live-refresh bug found & fixed (see B4). Generalized same day: silent mutations in general now emit `snapshot.changed` (see Current state). |
| 9 | Verification fails | Required gate blocks with suite detail; advisory continues | Operator fixing code by hand mid-block: manual edits while blocked/paused are the operator's (no dispatch while paused/blocked; clean-tree gate is first-dispatch-only) — documented in the gate sheet's Pilot notes 2026-12-14; full guidance in the Stage-C runbook. |
| 10 | Provider outage | Classified, model cooldown 2–10 min, failover to next provider | Cooldown visibility on Models page is adequate; no action needed. |
| 11 | Server restart / crash / power loss | Recovery tested incl. SIGKILL mid-run; orphan agents killed or lane blocked for a human | Backup-before-crash is the only loss window (WAL). B2 restore drill script. |
| 12 | Backup / restore | Manual backup button + scheduled; restore is a documented manual copy procedure | Manual drill passed 2026-12-14 on a disposable DB (gate-sheet record); no `factory:restore` helper — drill showed no friction. |
| 13 | Upgrade factory | Stop → back up → pull → install → start; migrations auto-apply | Fine; runbook sequence (B1). Never upgrade mid-run. |
| 14 | Repo #2…#N | Lanes run in parallel (one execution per lane); breadth bounded by provider slots — raise `FACTORY_MODEL_CONCURRENCY` / provider `maxConcurrency` to actually parallelize same-provider lanes | Sync git calls can briefly stall all lanes (worst case one 30s timeout); per-lane `preparing` waits mean provider-slot waits, which is honest — slot-full lanes wait and auto-retry since 2026-12-14 (previously they blocked with `no_available_model`; see Current state). Both Overview and Lane surfaces name the wait. |
| 15 | **Two writers, one repo** | Scoped commits + dirty-remainder warnings mitigate; attribution external-vs-agent is fundamentally ambiguous (`.4` deferred list) | **Biggest transition risk.** Mitigation is procedural: one-writer rule per repo (factory lane XOR manual opencode process), enforced at cutover gates (§3), not by code. No repo file-watching in v1 of the transition. |
| 16 | Rollback a lane | Pause system → lane paused; commits factory made stay | Operator reverts by hand (`git revert` per factory commit). Documented per-gate in B1; factory cannot un-commit safely by itself. |
| 17 | Remove repo / delete factory | Tombstone prevents portfolio resurrection; DB backup retained | Deleting `factory/data` is always safe for repos. |
| 18 | Phone check | Mobile lane/overview verified; nav scrolls | Preflight table wraps; live-run feel is pilot-judged. |
| 19 | Unattended overnight | Egress/container recipe in `SECURITY.md`; soak script exists | Still gated (D5). No unattended runs during transition. |
| 20 | Disk/log growth | Retention caps (events, logs, backups) with sane defaults | B7 profile re-asserts caps for the pilot install. |

## 3. Cutover gates (per repo, smallest first)

Repeat per repo. **HUMAN** = operator-only step; factory never
performs it. Any gate can stop the transition for that repo.

- **G0 Readiness** (agent, no repo contact): `factory:test`,
  `factory:toy`, `factory:pilot` green; B1 runbook + B2 restore drill
  + B7 pilot profile in place. *Exit:* all green on disposable data.
- **G1 Shadow registration** (HUMAN confirms): repo has a clean tree
  and a known branch; the old opencode process for this repo is
  identified (not yet stopped). Register the lane; queue nothing.
  *Exit:* dashboard git status/branch/preflight match reality.
- **G2 First touch — read-only** (HUMAN present): stop the old
  process for this repo (one-writer rule starts here). Run only
  ▶ Summarize status (`requireCommit=false`). *Exit:* output correct,
  HEAD and tree unchanged.
- **G3 First write** (HUMAN present for the whole run): one tiny TODO
  slice, `verificationPolicy=required` against the repo’s real
  detected suites, `gitPolicy=opencode_managed` (R2: the agent
  commits its own work; factory associates the commits and the
  verification gate still blocks on failing suites). *Exit:* one sane
  agent commit, clean tree, repo’s own test command also green.
- **G4 Daily driver** (one repo): factory is the only writer for this
  repo; morning/evening routine from the Stage-C runbook. *Exit:*
  ≥10 tasks **and** ≥1 server restart **and** ≥1 intervention handled
  (exercised paths, not calendar time), with no surprise beyond
  known intervention classes.
- **G5 Scale-out**: repeat G1–G3 per repo. Only now consider
  unattended runs (D5). LAN binding on this trusted network needs
  no security project (R5).

**Rollback (any gate):** Pause system → confirm lane paused → inspect
`git log`/`git status` in the repo → revert factory commits by hand if
needed → unregister/tombstone the lane → keep the DB backup. The old
workflow resumes by simply reopening opencode; nothing factory did
blocks it except commits already made.

## 4. Simplification review

Deliberately conservative: the architecture just survived six
simulation passes. Replace only where a seam already exists or a
measured pain appears.

**Keep (proven, mature deps):** Fastify + WS control plane;
SQLite/Drizzle event log + reconciler (9-state transition table is
small; handlers hold policy, which is where the complexity honestly
lives); hand-rolled argv git layer with timeouts + shim (its safety
posture is the point — `simple-git` would loosen exactly that);
hand-rolled instance lock, token auth, bounded file reads (all
tested); React + zustand + plain CSS; `<pre>` terminal (the product
is queued non-interactive runs).

**Candidates:**

- **Adapter → official opencode SDK / `opencode serve`.** The seam
  already exists (`IOpenCodeAdapter`, `executions/adapter.ts`), so a
  spike is contained. Benefits: supported session/streaming events,
  permissions, model discovery instead of argv scraping; costs:
  server lifecycle management, SDK version coupling. → **Spike (B5),
  switch only on evidence (D2).**
- **Interactive terminal (xterm.js + node-pty).** Only justified if
  “replace them” means replacing interactive TUI sessions, not just
  queued runs. `node-pty` is a native build on Node 26 — real
  maintenance weight. → **Gated on D1; default: keep `<pre>` lane.**
- **XState for transitions.** Would formalize the state machine, but
  the table is 9 states and the bug history (passes #1–#6) is in
  handlers/policy/IO boundaries, not transition definitions.
  → **Defer; revisit if transition bugs recur.**
- **TanStack Virtual** for Activity/output: defer until measured jank
  (event caps already bound the worst cases).
- **diff2html** for lane diff review: defer until the pilot asks for
  in-lane diffs (commits + verification are visible today).
- **Deployment:** terminal launcher script only (R4) — no systemd,
  no pm2. Factory runs in a dedicated terminal the operator keeps
  open; simplest possible footprint on a development machine.
- **Config surface:** ~30 env vars is a lot, but they are infra
  knobs; workflow config already lives in Settings. → **Ship a
  pilot-profile `.env` (B7) instead of a config rewrite.**
- **UI posture before the pilot (no major redesign):** current UI
  carries into Stage B as-is. Three candidates considered and
  deferred with triggers: (1) *Fleet-glance Overview* — with
  parallel lanes the supervision surface shifts to Overview, whose
  cards today show state/next/queued but not executing-elapsed,
  provider-slot waits (`preparing`), blocked reason, or disabled
  state; enrich just before registering the *second* repo (G5),
  designed from G4 experience — the one-repo pilot cannot validate
  it. **Pulled forward 2026-12-14** per operator UI/UX direction:
  executing-elapsed, ⏻-off and blocked-reason landed and toy-verified
  before the pilot (see Current state), as did provider-slot waits
  (backend capacity wait + `waiting for provider slot` card line
  and Lane header note, 2026-12-14; see Current state); any remaining fleet-glance
  polish still follows G4 experience at G5. Structured-transcript
  (B5-decided: keep `<pre>`) and mobile-order candidates unchanged. (2) *Structured transcript* vs the `<pre>` terminal (ANSI
  already stripped in `store.ts`): decided by the B5 spike rubric,
  not before — changing rendering now would invalidate pass #6
  verification on the eve of the pilot. (3) *Mobile panel order*
  (composer sits below the tall terminal): dockable layouts already
  allow reordering; revisit only if G4 phone-queueing proves
  painful. Registration already deep-links into the new lane and
  blocked lanes already surface in the tab title — no landing-page
  or notification work needed (Notification API is also
  secure-context-only, barred by constraint 4).
- **`handlers.ts` (599 lines)** is the largest module; split by phase
  (prepare/execute/check/verify/commit/advance) opportunistically
  when next touched. Internal only, test-covered. Optional.
  **DONE 2026-12-14:** verbatim split into `orchestration/handlers/`
  (`prepare`, `execute`, `check`, `verify`, `commit`, `shared`, barrel
  `index`), public API unchanged via explicit barrel exports; all 23
  function chunks verified byte-identical to the monolith. Dead
  `ws/commands.ts` (83 lines, zero references) deleted in the same pass.
- **B4 caveat closed 2026-12-14:** audit of every mutating WS method
  found the silent-mutation class beyond `system.pause` (project
  register/update/delete, model/provider + maintenance CRUD, task edits
  on paused lanes emit no event, so other dashboards stayed stale until
  an unrelated event). Fix on both sides: `ws/methods.ts` appends one
  generic `snapshot.changed` event after any mutating method that
  appended none (read-only allowlist; sync handlers stay sync), and
  dashboard `realtime.ts` seq-guards `applySnapshot` (older snapshot
  ignored; forced only on hello/reconnect resync) with coalesced
  `refresh()` + bounded trailing resync. Regression tests in
  `tests/ws.test.ts` + `tests/realtime-seq.test.ts`; suite 90/90,
  toy 17/17, pilot 23/23, tsc clean, dashboard builds. Live two-tab
  browser check 2026-12-14 (scratch, toy): silent `provider.add` +
  `project.register` and a 9-mutation burst appeared in already-open
  tabs with no reload; pause banner live both ways — 11/11.

## 5. Dependency evaluation (summary of §4)

| Candidate | Replaces / saves | Cost / risk | Verdict |
|-----------|------------------|-------------|---------|
| `@opencode-ai/sdk` | Hand-rolled CLI spawn/parse/stream handling | Server lifecycle + version coupling | **Spike B5**, decide D2 |
| `@xterm/xterm` + addon-fit | Hand-rolled `<pre>` terminal | Only pays off with a PTY behind it | Gated on D1 |
| `node-pty` | — (enables interactive sessions) | Native compile on Node 26, ongoing upkeep | Gated on D1 |
| `xstate` | Hand-rolled transition table | Migration risk, low payoff today | Defer |
| `@tanstack/react-virtual` | Hand-rendered long lists | Premature until measured | Defer |
| `diff2html` | (future) diff rendering | New surface to maintain | Defer |
| Playwright (devDep) | Ad-hoc CDP probes | Brittle-suite gravity while UI moves | **No** — keep manual/loose |
| litestream | Manual backups | Extra daemon; SQLite backup API already in tree | **No** — B2 script instead |
| pm2 | Terminal babysitting | Second supervisor to maintain | **No** — terminal script only (R4) |
| `simple-git` | Hand-rolled git argv layer | Weakens timeout/shim safety posture | **No** |

## 6. Remaining work (reprioritized 2026-12-14)

Consolidation rationale: the original B1–B9 ordering put a full
runbook and the SDK spike *before* the pilot. Both are speculative
until real-work evidence exists (pilot notes, daily-driving pain),
and the pilot itself needs only a small install kit. Revised flow:

- **Stage A — Pilot install kit** (one agent session, pre-pilot):
  B3+B7 merged, B1-minimal gate sheet, B2 as a manual drill.
  **DONE 2026-12-14** — `factory/run.sh` + `factory/.env.pilot.example`
  shipped and boot-verified; gate sheet (G0–G3 checklist, expected
  preflight, rollback, B2 drill record) in `factory/README.md` under
  "Pilot gate sheet"; G0 exit evidence: `factory:test` 85/85,
  `factory:toy` 17/17, `factory:pilot` 23/23. Stage B is HUMAN-only.
- **Stage B — Pilot** (one HUMAN sitting): B8 gates G1→G2→G3 as
  sequential checkpoints on the smallest repo.
- **Stage C — During G4 daily driving:** B5 SDK spike (timeboxed,
  rubric below), B4 verified opportunistically at the first real
  pause, gate sheet expanded into the full runbook from pilot notes.
  B5 compat check pulled forward and done 2026-12-14 (verdict: keep CLI;
  see B5) — remaining B5 evidence (mid-run abort/events/permissions on
  real work) still G4-gated. B4 likewise pulled forward and DONE on toy
  2026-12-14 (see B4) — G4 real-pause confirmation now optional.
- **Stage D — Post-G4:** B9 as measured need dictates (measurement pulled
  forward and done 2026-12-14 — see B9; no virtualization warranted).

- **B1 Gate sheet (minimal, Stage A) + runbook (Stage C):** for the
  pilot, a tickable G1–G3 checklist + rollback steps added to
  `factory/README.md` (no new OPERATIONS.md — the README already
  carries stopping/upgrade/data sections; a second doc would drift).
  The full runbook (morning/evening routine, manual-fix-while-blocked
  guidance, upgrade sequence) is written in Stage C from Stage-B
  notes, when it describes reality instead of predicting it.
  Stage-A minimal sheet DONE 2026-12-14 (see above); Stage-C full runbook
  still pending pilot notes.
- **B2 Restore drill (Stage A, manual first):** run the documented
  manual restore once against a disposable DB (backup → stop → swap →
  clear `-wal`/`-shm` → boot → lanes sane) and record the result in
  the gate sheet. Write the `factory:restore` helper script only if
  the manual drill shows friction worth automating; a script built
  before its first manual use tends to encode the wrong checks.
  DONE 2026-12-14: manual drill passed first try (backup → stop → swap →
  clear `-wal`/`-shm` → boot → lanes sane, post-backup lane rolled back);
  no friction, so no `factory:restore` script. Record in the gate sheet.
- **B3+B7 Pilot install kit (Stage A, merged):** terminal launcher
  (`factory/run.sh`: build dashboard if needed, start server in the
  operator’s terminal, Ctrl-C → restart sequence per README; R4 —
  no systemd/pm2) *and* `.env.pilot.example` (loopback, token unset,
  `DISABLE_PORTFOLIO_SYNC=true`, `FACTORY_MODEL_CONCURRENCY=1` per R3
  — raisable per provider in the Models UI whenever wanted,
  retention caps, `START_PAUSED=true`) + expected-preflight notes.
  Two small files, one session, one review.
  DONE 2026-12-14: `factory/run.sh` (build-if-needed via dist freshness;
  fails instructively without `.env`; `--check` mode; fresh →
  `factory:server`, stale → `factory`) and `factory/.env.pilot.example`
  (pilot-profile boot verified: HTTP 200, clean Ctrl-C exit). Expected-
  preflight notes live in the gate sheet (G0), not duplicated in the env
  file.
- **B4 Paused/blocked hint verify (Stage C, opportunistic):** pass
  #6’s loose end — verify the paused/blocked composer notice at the
  first real pause/block during G4 instead of a dedicated CDP
  session now. The wording is code-reviewed; if daily driving never
  pauses a lane, verify manually then. Loose asserts only.
  DONE early 2026-12-14 (toy-only browser drive, operator-directed
  "Continue"; scratch script `/tmp/opencode/b4-verify/verify.mjs`): all
  four hints + control + blocked note passed 11/11 in Chromium. Real bug
  found: `system.pause` appended no event, so the paused banner/flags in
  other dashboards stayed stale until reload. Fixed by appending
  `system.paused`/`system.resumed` events in `ws/methods.ts` (+ regression
  test, `tests/ws.test.ts`; suite 86/86). Caveat: under rapid cross-client
  mutations the store can sit transiently stale until the next event —
  asserts ran against settled state; real-pause confirmation during G4
  still welcome but no longer blocking.
  Caveat closed later 2026-12-14: seq guard + coalesced `refresh()` in
  `realtime.ts` and the `snapshot.changed` fallback in `ws/methods.ts`
  (see Current state) remove the transient-stale mechanism on both
  sides; regression tests `tests/realtime-seq.test.ts` +
  `tests/ws.test.ts`.
- **B5 opencode SDK spike (Stage C, toy-only, timeboxed):** moved
  off the pilot’s critical path — the CLI adapter is proven, so the
  pilot flies on it; the spike runs during G4 when real failure
  shapes are known. Alternate adapter behind
  `IOpenCodeAdapter` in a scratch script; first check
  SDK 1.19.6 ↔ local CLI v2.5.1 `serve` compatibility, then compare
  events, failure shapes, abort/stop mapping, and server
  lifecycle burden vs the CLI adapter on the toy agent. Report;
  recommend keep/switch. No production switch without D2.
  *Rubric (R1 evidence-gated):* switch only if the spike shows
  concrete wins on (1) structured events vs stdout scraping,
  (2) abort/stop fidelity, (3) failure-shape classification burden,
  (4) permissions/session handling — net of (5) server lifecycle
  burden and (6) SDK↔CLI version-skew maintenance. Missing the
  compat check (SDK 1.19.6 vs CLI v2.5.1) is itself a keep-CLI
  result.
  **Spike run early (2026-12-14, operator-directed "Continue"; toy/scratch
  only, isolated HOME, no production code changed, no real provider call):**
  compat check DONE, verdict **keep CLI adapter** (R1 gate not met).
  Findings: SDK latest is still 1.19.6 and ships v1 + `/v2` clients.
  Against local CLI v2.5.1 `serve`: (a) v1 client incompatible (SPA HTML
  returned as data, session create 405); (b) SDK `createOpencodeServer`
  broken — waits for `opencode server listening` stdout, v2.5.1 prints
  `server listening on` (20s timeout observed); (c) SDK v2 `session.
  create/list/get/messages/interrupt` work with Basic `opencode:<password>`
  auth (`OPENCODE_SERVER_PASSWORD` preset is honored, no password line
  printed), but SDK `prompt` shape `{prompt:{text}}` is rejected (400
  `Missing key at ["text"]`; raw `/api/session/{id}/prompt` wants flat
  `{text}`), `health.get` 404, `wait` 404, SSE `/event` delivered no
  events in-window (the messages endpoint did return the structured
  failure `{type:"provider.no-route", outcome:"failed"}`); (d) manual-spawn
  lifecycle ready in ~0.45s, SIGTERM clean, no orphans across 5 rounds —
  workable but strictly more burden than one-shot `opencode run`
  (password/port/readiness/supervision; serve outlives a factory crash).
  Rubric: (1) structured data is a real potential win via raw `/api`,
  unproven via SDK; (2) mid-run interrupt untested (no real-model run in
  spike); (3) failure taxonomy cleaner raw, but factory classification is
  proven on CLI output; (4) durable server sessions untested beyond
  create/list/get; (5) lifecycle burden higher; (6) version skew
  demonstrated three ways in one spike. Revisit only on a version pair
  where prompt/health/wait/server-manager agree, or as a raw-`/api`
  adapter spike during G4 with real failure shapes. Scratch scripts:
  `/tmp/opencode/sdk-spike/spike*.mjs` (not committed, by design).
- **B6 Interactive-terminal prototype — CANCELLED by D1** (queued
  runs only). Revisit only if the queued model proves insufficient
  during G4; xterm + node-pty remain the candidate stack then.
- **B7 Pilot profile:** merged into B3+B7 install kit (Stage A).
- **B8 HUMAN pilot (Stage B, one sitting):** G1→G2→G3 as sequential
  checkpoints on the smallest repo, operator present throughout,
  using the B1 gate sheet. Stop after any checkpoint to reassess —
  one sitting does not mean one irreversible step. Go/no-go notes
  dated in the gate sheet's Pilot notes (`factory/README.md`, template
  added 2026-12-14); they seed the Stage-C runbook. Then G4.
  Stage-A prerequisites done 2026-12-14; this is the next step and is
  HUMAN-only. Agent-side prep is complete (install kit, gate sheet +
  pilot-notes template, B4/B5/B9 evidence, §4 split, stale-snapshot
  caveat closed, provider-slot wait) — nothing agent-doable remains before Stage B. Operator deferred
  Stage B on 2026-12-14 after a read-only inventory (six workspace
  clones all clean; smallest `sumonix`, 453 tracked files) — pilot
  starts when the operator names the repo; no repo was touched.
  **Operator deferred Stage B indefinitely later on 2026-12-14;**
  pre-pilot UI/UX hardening continues in the meantime (see Current
  state). Gates unchanged when the pilot is revived.
- **B9 Post-pilot:** Activity/output perf measurement (virtualize
  only if measured); unattended runs still gated behind D5 + soak.
  No LAN/security project (R5).
  DONE (measurement) early 2026-12-14 (toy/scratch, operator-directed
  "Continue"; scratch: `/tmp/opencode/b9-measure/measure.ts`,
  `/tmp/opencode/b4-verify/measure-output.mjs`): at 30k events / 20
  projects / 5,060 tasks / 5,000 executions — `buildSnapshot` median
  14.9ms / 397KB (history already capped: 50 terminal tasks/project,
  100 executions; events contribute only seq), indexed `event.list`
  ~0.3ms, leading-% type LIKE ~0.4ms, worst-case search miss (full scan)
  7ms → ~25ms extrapolated at the 100k-events/project retention cap.
  Browser: 1.7MB burst output → terminal single text node at exactly the
  500,000-char store cap, scroll jump ~0.02ms. Verdict: **no
  virtualization** (TanStack row in §5 stays defer); re-measure only if
  G4 shapes exceed today's caps. Correctness wart found by the same
  measurement: one 250ms coalesce window >1MB head-truncated the
  broadcast/stored copy, so the live view lost the stream ending (disk
  log + hydration were complete). Fixed head+tail in
  `events/coalesce.ts` (+ `tests/coalesce.test.ts`; live view verified to
  end on the final line; suite 88/88, toy 17/17, pilot 23/23).

## 7. Risks

| Risk | Mitigation |
|------|------------|
| Two writers on one repo during transition | One-writer rule at G2; scoped commits + dirty-remainder warnings as backstop |
| Factory commits unwanted work | G3 is one tiny slice, watched; verification gate; rollback = manual revert |
| Old opencode process still alive holding files/session state | Operator stops it at G2 (HUMAN step); factory clean-tree gate blocks dirty starts |
| Provider auth absent in factory-spawned env | Allowlisted env still passes `HOME`; opencode reads its own config — verified at G2/G3, Models preflight catches absence early |
| Backup taken mid-WAL-write | B2 drill + documented stop-server restore; never copy live DB files |
| Sync git calls stall lanes under load | Known; 30s timeouts fail loudly and ticks retry (observed pass #6). Async git is a bigger refactor — only if it bites during G4 |
| Scope creep into interactive terminal | D1 decides once; B6 is a prototype, not a commitment |

## 8. Decisions (resolved 2026-12-14)

- **D1 — Interactive scope: queued runs only.** No PTY/xterm;
  B6 cancelled unless revisited after G4.
- **D2 — Agent adapter: spike first.** B5 prototypes the official
  SDK/`serve` behind the existing seam on toy data; keep/switch
  decided on that evidence. Grounded locally: opencode **v2.5.1**
  offers `serve` (v2 API + web), a managed background `service`, a
  raw `api` subcommand, and an ACP server mode; `@opencode-ai/sdk`
  is at 1.19.6 — the SDK↔CLI version skew is the spike’s first
  check. **End-state rule (R1): evidence-gated switch** — adopt
  SDK/`serve` only if the spike shows concrete wins (structured
  events, permissions, cleaner abort) without lifecycle pain
  outweighing them; the CLI adapter remains the fallback either way.
- **D3 — Branch policy: current checked-out branch.** No branches
  created by factory, as today.
- **D4 — Concurrency: per-project parallel (operator clarified,
  supersedes “conservative”).** Every project runs in parallel, but
  each project has exactly one control thread: one active execution
  per lane, serial inside the lane. Isolation is in-process (lane
  state machine + per-project reconciler lock), not an OS process
  per project. Each lane has a master ⏻ Lane on/off switch:
  disabling stops the current run and parks the lane (dispatch is
  gated in both the tick and `onPreparing`); re-enabling lifts the
  gate but a paused lane still needs explicit Resume. Breadth is
  bounded only by per-provider concurrency slots — there is no
  global cap any more (`MAX_EXECUTIONS` removed). Implemented and
  verified: `tests/concurrency.test.ts` (parallel lanes, per-lane
  serial, switch stops/parks only its lane) + in-browser toggle
  probe; 85 tests green.
- **D5 — Unattended: attended until G4.** No unattended runs during
  transition; revisit after G4 with the `SECURITY.md` isolation
  recipe + soak as prerequisites.
- **D6 — Exposure: loopback only** through the transition; LAN with
  token only reconsidered post-G4.
  **Superseded by R7 below.**
- **D7 — Harnesses: OpenCode first.** Pilot on OpenCode only; keep
  the adapter interface harness-neutral where free. Pi (not
  installed locally; print/RPC modes, `~/.pi/agent` config) and
  other harnesses (aider/codex are present locally) join after G4,
  one adapter at a time behind the same seam.
  **Superseded by R6 below.**

### Round 2 (2026-12-14, operator grilling)

- **R1 — Adapter end-state: evidence-gated switch** (see D2). No
  switch without demonstrated wins; CLI adapter stays as fallback.
- **R2 — Pilot G3 policy: `verificationPolicy=required` +
  `gitPolicy=opencode_managed`.** The agent commits its own work
  (as in the current workflow); factory’s verification gate still
  blocks on failing suites and associates commits. (The rehearsal’s
  `factory_managed` path remains supported, just not the pilot
  default.) Note the Work prompt must tell the agent to commit —
  a silent no-commit run surfaces as `commit_missing`, not a pass.
- **R3 — Provider slots: 1 per provider now, >1 whenever wanted.**
  Parallel same-provider lanes serialize on the slot until raised;
  raising is already possible per provider in the Models UI
  (`maxConcurrency`), no code change needed someday. Slot-full lanes
  wait in `preparing` and auto-retry on the next tick (no
  intervention) since 2026-12-14; see Current state.
- **R4 — Supervision: terminal script only.** No systemd, no pm2.
  B3 shrinks to a build-if-needed launcher run in a terminal.
- **R5 — Security: add none now.** Development runs on a trusted
  LAN; do not gate transition progress on token/container/egress
  hardening. Existing loopback default and optional token stay as
  they are; binding LAN when needed is acceptable on this network.
  Unattended runs unchanged from D5 (attended until G4, then
  revisit with soak) — R5 removes the security-project prerequisite,
  not the attended-first sequencing.
- **R6 — Harnesses: no second harness this era.** Supersedes D7’s
  “after G4” timing. OpenCode is the only harness until factory
  daily-driving is routine; Pi/aider/codex adapters are deferred
  indefinitely, revisited only when that routine exists.
- **R7 — Bind: `0.0.0.0` by default (operator-directed
  2026-12-14).** Supersedes D6’s loopback default: `pnpm factory`
  listens on all interfaces so other LAN hosts can open the
  dashboard. `FACTORY_TOKEN` remains the opt-in gate (tokenless
  LAN warns non-critically in preflight); `HOST=127.0.0.1` still
  pins loopback. R5’s trusted-network posture carries the risk.

## Hard constraints (carry-over, do not violate)

1. **Do not touch existing repositories** except through factory’s
   own queued work after their cutover gate. No manual edits, no
   test runs inside them by the agent.
2. **No soak runs** until the operator explicitly says so.
3. **Backups/search/multi-lane-split remain non-essential** — don’t
   prioritize beyond B2’s restore drill.
4. **Dashboard over plain HTTP/LAN** — never secure-context-only APIs.
5. **Validate on toy data only** until the operator pilots one real
   project. Loose behaviour-level tests only — no brittle
   exact-string UI assertions, no committed browser-test harness
   while the UI is moving; batch test executions.
6. **One writer per repo** during and after transition (§2 row 15).
7. Symlinked repos supported; agents run on the checked-out branch
   unless D3 changes it.
