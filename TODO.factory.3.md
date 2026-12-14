# Software Factory — Plan v5: Remaining Work & UI Roadmap

**Superseded as the active plan by `TODO.factory.4.md` (2026-12-14)** —
remaining work and the pilot checklist live there; this file remains the
shipped-history record for passes #1–#3.

**Status:** `TODO.factory.2.md` is complete except the operator pilot (its
§6/§7 checkboxes are stale — the progress sections there are authoritative).
This file is the active plan: genuine remaining work, still-deferred items,
and the prioritized UI backlog. Shipped history lives in TODO.factory.2.md
and `git log` — do not rebuild shipped pieces.

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS).

---

## Remaining work (genuine)

1. **Operator pilot on one real project — the only open gate.**
   Smallest repo, clean tree, current branch. Suggested first click:
   ▶ Summarize status. Ready when a fresh operator can, from the lane alone:
   (a) see what the tab is doing, (b) paste/run a prompt in under three
   clicks, (c) see what runs next, (d) stop it, (e) see the commit and
   verification result — without opening Settings.
2. ~~Housekeeping only: TODO.factory.2.md §6/§7 boxes.~~ **Done
   2026-12-14:** all boxes ticked against the progress sections, this
   session's validation, and a `randomUUID` grep (comment only). The only
   unchecked boxes left in that file are the operator-pilot ones.

## Explicitly deferred (carried from TODO.factory.2.md §9 — unchanged)

- **Multi-hour soak** — operator-gated. Never run unprompted.
- **Off-machine backups + restore command** — non-essential.
- **Indexed event search** — Activity filtering exists; a full-text index
  is deferred until event volume makes it necessary.
- **Delta snapshot patches** — full snapshots today; revisit only if
  snapshot size/latency measurably hurts on the operator's projects.
- **Tailwind** — rejected; plain CSS (rem/em/vw/clamp, no px) stays.
- **Cron schedules for prompt jobs** — manual / on-idle only today.
- **Per-project model overrides** — global queue order + per-job preferred
  model today.
- **Side-by-side multi-lane split view** — lanes are switchable tabs;
  split only if the pilot shows tab-switching pain.

## Simulation pass (2026-12-14) — shipped

A fresh mental simulation of general usage (cold start → pilot run →
blocked/failure recovery → restart) across backend, dashboard, and ops
surfaced operator-action bugs the happy-path tests did not cover. Fixed and
test-covered in one batch (74 tests):

**Backend / orchestration**
- **Pause→Resume stranded the task** `active` forever: pause now transitions
  first, resets the current task to `pending`, and `onIdle` resumes it.
- **Stop restarted the same task** (or blocked it during review): lane Stop
  now stops + pauses. Skip/Retry 409 while a task is running (backend guard +
  dashboard hides Skip/Remove on active-stage rows).
- **Resolving an intervention stranded its `blocked` task** (Retry on a
  `finished` lane then never woke): Resolve re-queues the task with counters
  reset; Dismiss abandons it explicitly; `retryTask` uses
  `wakeAfterProjectChange`; Resume/Start on a blocked lane return a clear 409.
  Deleting/skipping a blocked task dismisses its interventions.
- **Dirty-tree gate blocked internal failover retries** (previous attempt's
  edits): gate now applies only at a task's first dispatch; intervention
  details carry the dirty file list; commit warnings surface as events.
- **Real-CLI failover could never fire**: adapter now folds the stderr tail
  into the error (401/429/5xx classify correctly), escalates abort
  TERM→KILL, and respawns via stdin on `E2BIG`. `reportFailure` is a timed
  cooldown for every infra class (was permanent `unavailable`/`down`),
  expired cooldowns sweep back to available on `select()`, success resets
  model/provider health, and failures emit `model.status.changed`.
- **Reconciler swallowed handler errors** into a silent 5s loop: now records
  `project.error` + `lastError` per failure and blocks the lane with an
  intervention after 3 consecutive failures in one state. `onPreparing`
  honours a lost transition race instead of starting the execution anyway.
- Completion markers must be own-line and outside fences/blockquotes
  (quoted instructions no longer self-complete). Manual verification returns
  an already-running gate run instead of duplicating it; the input hash now
  covers env, required suites, and suite definitions. Snapshot bounds
  terminal tasks (50/project) and selects latest verification in SQL;
  `execution.output` returns the tail with a `truncated` flag. WS message
  handling is crash-guarded with `lastSeq` validation. Log cap prune never
  unlinks active logs. `on_idle` jobs: blocked/paused tasks count as theirs,
  cooldown stamps at dispatch, create/update wakes a `finished` lane.
  Preferred-model fallback emits `model.fallback`; `modelPreferences` now
  actually orders selection; `verificationTimeoutMs` is honoured.
  Model delete with history 409s cleanly; seeds insert only into an empty
  catalog; unregister tombstones survive portfolio auto-sync.

**Dashboard / UI**
- **Lane Start/Queue silently no-op while the system is paused**: lane (and
  Overview) now show a paused banner with a Resume-system button.
- **Composer leaked across lanes** (wrong-repo queue risk): keyed by project.
  Plan-file field syncs to the first detected candidate once inspect lands;
  `/` switches to Custom and focuses the textarea; Prompt-job mode loads the
  selected job when entered; successful queue clears the composer and
  confirms ("Queued …"); one-off queue rows label by the prompt's first line.
- **Interventions were a dead end** (raw ULID + snake_case): humanized
  reasons, project/task names with lane links, detail lines (dirty files,
  errors), "Approve & commit"/Dismiss for commit approval, and a next-step
  hint. Failed executions show a banner with the error and Retry.
- Terminal: reconnect refetches-and-replaces output (no disconnected hole,
  no subscribe/fetch duplication); auto-scroll pins only while at the bottom
  with a **↓ live** jump button. Commits panel shows per-run commits and
  labels verification as this-task vs latest-for-project honestly.
- `useRequest` clears stale data on param change, exposes `loading`, clears
  errors on success, refetches on reconnect; disconnected mutations fail
  fast ("may have applied") instead of hanging 15s into a duplicate retry;
  post-mutation refresh failures no longer report as action failures.
  Connection error banner clears on snapshot. Register success navigates to
  the new lane; Queue gains **Add all N** (`task.createMany`).
- Overview Preflight: Re-run button (`{run:true}`), timestamp, error state.
  Activity: live-tails on snapshot seq while on page 1, Refresh button,
  full payload in `title`, loading state. Models: row errors rendered,
  cleared priority reverts instead of silently becoming 0, probe relabelled
  "Probe & discover". Prompts: preview renders inside its card, Run shows a
  queued notice with lane link, disabled jobs drop the fake error badge.
  Settings: preview under its own field, active-variable field labelled,
  saved confirmation, cleared number fields stay empty instead of becoming
  0. Mobile CSS: queue actions wrap; Activity payload no longer per-letter.

**Ops / startup**
- Default bind is loopback (`127.0.0.1` in config + `.env.example`); a
  tokenless shared bind fails the now-critical auth preflight. README gained
  prerequisites, a toy-first quick start, the token flow
  (`openssl rand -hex 32`, first-visit `?token=` URL), stopping/restarting,
  data/log locations, a manual restore procedure, and upgrade order;
  corrected stale claims (registration form exists, Add-all existed only
  here — now implemented). Env table completed; booleans accept
  `1/0/yes/no`; bad values fail with a named, readable config error.
- **Double-start corruption fixed**: a per-database instance lock is taken
  before migrations/recovery (the second instance exits with pid + remedy
  and cannot reset the first's work); `EADDRINUSE` is a named error; restart
  recovery waits (bounded) for orphan agents to die and emits
  `system.recovered`. Missing dashboard build serves a "not built" help
  page instead of a bare 404. Toy smoke asserts a real HTTP 200 dashboard,
  builds it if absent, and never inherits the operator's token.
- Registration paths accept `~/…` and workspace-relative spellings, with
  distinct not-found / not-a-directory / subdirectory-of-root errors.
  Vite dev proxy honours `VITE_BACKEND_PORT`.

**Deferred by this pass (deliberate):** prose/checklist "slice done"
completion modes (false-incomplete can still burn continuations → blocked,
never false-complete); per-task wall-clock backoff (model cooldown + failover
is the infra backoff today); verification history keyed by execution in the
snapshot (labelled latest instead); fixing mobile table horizontal scroll
beyond the queue/payload tweaks above.

## Simulation pass #2 (2026-12-14) — shipped

Second fresh-operator simulation (cold start → overnight → restart →
blocked recovery), two independent audits (backend + dashboard).
80 tests + toy green.

**Backend / robustness**
- **Every git call is bounded**: `git/ops.ts` `runGit` spawns with a 30s
  timeout and throws `GitError`; probes degrade to empty values while
  integrity-critical readers (dirty gate, verification hash) fail loudly
  instead of reading a hang as "clean". `diff` passes `--binary` (binary
  edits no longer hash as one placeholder); `changedFiles` unions
  untracked files; `commitAll` stages scoped paths, never blind `-A`.
- **Verification integrity**: finish-time rehash discards results when
  the tree changed mid-run; bounded byte reads in the input hash (no
  whole multi-GB untracked file in memory). Suites now run under the
  adapter's allowlisted env — the factory's own env (incl. token) no
  longer leaks into agent-authored test scripts.
- **Suite runner wedge**: hard-finish ~6.5s after SIGTERM if a
  daemonized grandchild holds stdout open (was: lane stuck `verifying`
  forever). Runs are abortable (`AbortController` per run): pause
  aborts, manual runs during an execution 409, task-delete guard covers
  `verifying` tasks.
- **Recovery orphan safety**: a recorded pid is only killed if its
  process group still looks like an agent (`/proc` cmdline vs the
  configured binary) — a recycled pid is left alone and the lane blocks
  with `orphan_unverified`/`orphan_survived_restart` interventions
  instead of sharing the worktree with a possible survivor.
- **Stop timeout**: `executions.stop` past grace no longer marks the
  execution stopped/releases/redispatches; it blocks the lane with
  `execution_stop_timeout` (late completion still settles the slot).
- **Intervention CAS**: resolve only applies to `open` rows (second
  decision is a no-op); a failed commit approval reopens the
  intervention instead of stranding a blocked lane with none open.
- **Timer/DB-failure survival**: retention + backup interval callbacks
  and output flushes are exception-guarded (disk-full degrades instead
  of dying); event prune counts via `changes`; `executions.fail`
  releases slots in `finally`; streamed-output rows capped at 1MB;
  events-fallback assembles under a byte budget.
- **Bounds**: env numerics capped (`BACKUP_INTERVAL_HOURS` ≤720 — the
  ~596h `setInterval` overflow backup-storm — retention days, keeps);
  adapter/runner clamp timeouts to 2^31−1; project settings capped
  (continuations ≤100, reviews ≤20, failures ≤50, timeouts ≤24h);
  unknown `verificationRequiredSuites` rejected at update with the
  detected list, and gate blocks now name the missing suites.
- **Model discovery is async** (no 15s event-loop freeze on Probe);
  manual `availability=cooldown` stamps a 10-minute expiry;
  `execution.list`/`interventions` lists are clamped and filterable.
- **Pause/resume CAS races** reload-and-retry (or explicit 409) instead
  of silent no-ops; WS messages serialize per client (Resume cannot
  overtake an in-flight Pause). Corrupt TODO paths (directory/unreadable)
  read as missing, not opaque reconciler errors. Shim parser covers
  `--namespace`/`--super-prefix` value globals (both copies).
- **Dead config removed**: `allowDefaultBranch` (operator rejected
  branch guards; nothing enforced it) and `queueOrder` (queue is manual
  by position; candidates always alphabetical).
- Lane commits panel labels no-change completions via a `commit.no_changes`
  event; dirty remainders after task commits warn instead of stranding.

**Dashboard / UI**
- Stop has its own busy flag — unrelated slow actions can no longer
  disable ⏹ Stop for up to the 30s request timeout.
- Realtime watchdog: >90s inbound silence force-reconnects (half-open
  sockets after sleep); reconnect backs off exponentially; repeated
  failures surface a "Clear saved token & reload" recovery banner;
  `?token=` is stripped from the URL after capture. ANSI stripping is
  per-chunk (was O(n²) over the retained buffer).
- Routing: safe hash decoding (no white-screen on `%`), explicit
  Not-found page, top-level ErrorBoundary; sidebar lane highlight
  ignores the `?execution=` query.
- Interventions: **Dismiss (two-step confirm) for every reason**, not
  just commit approval; primary action renamed "Resolve & requeue".
- Quick prompts are step-aware: a failed resume/start says "queued at
  the front — press Start, don't re-click" instead of inviting a
  duplicate. Terminal hydration failures show an error + Retry (was
  silent "No output yet"); pin resets on execution switch; picker
  shows full date+time. Lane history loads per-project via
  `execution.list` (snapshot's global recent-100 no longer starves a
  lane's picker), and history/deep-link/inspect failures render inline.
- Composer drafts persist per project in localStorage (lane switches,
  incl. Alt+1-9 peeks, no longer destroy a pasted prompt); composer
  warns when no model is selectable. Activity keeps previous data
  during live-tail refetch and Refresh drops loaded-older rows (no
  blanking/duplicates). Settings save disables on empty limits.
  Mobile lane tabs scroll horizontally instead of walling content.

**Deferred from this pass (deliberate):** external mid-run commits are
still indistinguishable from agent commits by path alone when both edit
the same files (dirty-remainder warnings are the mitigation); ARIA/keyboard
deepening, URL-synced view state, virtualized Activity, and focus
management remain backlog items below.

## Simulation pass #3 (2026-12-14) — shipped

Backlog sweep from the two audits (dashboard remainder). 80 tests +
toy + CDP screenshots (desktop Overview/Lane, true-390px mobile) green.

- **URL-synced view state**: execution picker (`?execution=`), Prompts
  project (`?project=`), and Activity filters (`search/project/level/type`)
  survive refresh/share/new-tab via silent `replaceState`; App page
  matching strips the query. Lane deep-links and picker changes no
  longer fight (hashchange still drives real navigation).
- **Document title** reflects lane + state (▶ running / ⚠ blocked /
  ⏸ paused) so a blocked lane is visible in the tab bar overnight.
- **Keyboard/ARIA**: skip-to-content link, focus moves to `<main>` on
  route change, Alt+1–9 number badges in the sidebar, focusable
  terminal (`tabIndex=0`), help dialog traps Tab and restores focus,
  queue grips are `aria-hidden` (↑↓ are the operable path, now labeled),
  `role="alert"` on principal error regions.
- **Queue destructives**: Skip/Remove are two-step confirms (mobile
  misclicks destroyed queued work); focus returns to the queue after a
  row is removed/skipped.
- **Stale cross-project UI**: Prompts preview resets + sequence-guards
  on project switch; Settings preview/saved reset on project change
  and unsaved edits warn on tab close (`beforeunload`).
- **Empty states**: Models page explains the no-provider/no-model
  dead ends inline; Overview's no-projects hero has a CTA that opens
  Register and focuses the path input; composer no-model warning
  shipped in pass #2.
- **Activity scaling**: rows are memoized (full-payload `title` stringify
  no longer runs per row per render); live stream chunks batch into one
  store update per 75ms window (was a full terminal re-render per event).
- **Mobile layout bug fixed**: the layout grid used `1fr`
  (= `minmax(auto, 1fr)`), so min-content (nowrap sidebar links, wide
  panels) sized the column to ~675px at a 390px viewport — everything
  clipped sideways. Now `minmax(0, 1fr)` + `min-width: 0` guards;
  verified `scrollWidth == 390` via CDP and by screenshot. Sidebar
  stats hide on mobile; `.spread` wraps.

**Still deferred:** Activity row virtualization beyond memoization
(cap loaded rows if the pilot loads thousands), Settings route-change
dirty warning (tab-close covered), full-table mobile redesign.

## UI improvement backlog (prioritized, small slices)

Shipped 2026-12-14:

- **Queue drag-to-reorder** — `⋮⋮` grip on pending rows (HTML5 drag, same
  pattern as the lane dock grips); drop takes the target row's position via
  the existing `task.reorder`; ↑↓ remains the touch/keyboard path. Note:
  fixing the drag exposed a pre-existing bug — QueuePanel sent
  `{id: project.id, taskId}` to methods that require `{projectId, taskId}`
  (reorder) or read the task id from `id` (retry/skip/delete), so
  ↑↓/Retry/Skip/Remove were broken. Call sites now match each contract.
- **Activity links** — project filter dropdown by name (value is still the
  project id; backend `event.list projectId` already existed), project cell
  links to its lane, and clicking a row (without selecting text) opens the
  lane. Shipped later on 2026-12-14: events carrying an execution link to
  `#/projects/<id>?execution=<id>` and the lane opens on that exact
  execution (the running-follow effect no longer overrides a deep link
  with whatever is running at mount; a *newly* started run still wins).

Evaluated, not shipped:

- **Find-in-terminal** — deferred. Browser find (`⌘F`) already searches the
  `<pre>` output; custom highlight would split streamed text nodes and add
  chrome for little gain. Revisit only if the pilot asks.

Still gated / conditional:

- **Dock beyond the lane** — reuse the dock pattern for Overview sections
  only if lane docking proves used in the pilot (no evidence yet).
- **Split-view experiment** — two lanes side-by-side on wide screens; only
  post-pilot, only if wanted (see deferred list).

Recently shipped (do not redo): the 2026-12-14 simulation pass above
(paused-system lane banner, Stop=stop+pause, composer lane isolation,
intervention guidance, failover classification/cooldowns, instance lock,
loopback default), queue drag-to-reorder + Activity project
filter/lane links + Activity execution deep links (2026-12-14, incl. the
QueuePanel param-contract fix above), terminal-first lane with dockable panels
(`⛶ Layout`, persisted per device), proportional responsive CSS, keyboard
workflow (`/`, `⌘↵`, `Alt+1-9`, `?` help), terminal wrap/elapsed/session
bridge, in-UI repository registration, brand-free chrome (no “Factory”
labels in the UI; title is `lanes`).

## Architecture pass (2026-12-13)

- **Dashboard monolith split:** `App.tsx` 2,400 → 95 lines. Pages live in
  `pages/{Overview,Lane,Prompts,Settings,Activity,Models}.tsx`, shared
  chrome in `components/{Shell,Interventions}.tsx`, shared format/Badge/
  state helpers in `lib.tsx`, hooks in `hooks.ts`; `App.tsx` owns routing
  and keyboard shortcuts only. Page modules are the unit for future UI work.
- **Backend queue allocation unified** in `tasks/service.ts`:
  `maxQueuePosition` / `nextQueuePosition` / `frontQueueStart` /
  `insertQueuedTask`, reused by create/createMany/createPrompt task paths
  and the maintenance run/ensure paths (front + repeat semantics preserved).
- **Caution:** React UMD global types can hide a missing hook import from
  `tsc` (bit Settings/Models `useEffect` at runtime; CDP screenshots caught
  it). Import hooks explicitly per module and keep screenshot verification.

## Hard constraints (carried — do not violate)

1. **Do not touch the operator's existing repositories.** No edits, no
   branches (agents run on the checked-out branch, like a terminal tab).
2. **No soak runs** until the operator explicitly says so.
3. **Backups and search are non-essential** — don't prioritize them.
4. **Symlinked repos are supported** (canonicalized via `realpath`).
5. **Dashboard over plain HTTP/LAN** — never secure-context-only APIs
   (e.g. no `crypto.randomUUID`).
6. **Validate on toy data only** until the operator pilots one real
   project: `pnpm factory:toy` (fake agent), optionally the real-model
   `TOY_MODEL=…` pass. Loose behaviour-level tests only — no brittle
   exact-string assertions, batch test executions.

## Validation habit for UI changes

`pnpm exec tsc --noEmit` + `pnpm dashboard:build` (+ targeted tests when
backend changes), then CDP screenshots at desktop (1600×1100) and mobile
(390px) on a seeded temp instance — read the PNGs, fix disasters, re-shoot.

2026-12-14 verification (queue drag + Activity links): `tsc` and
`dashboard:build` pass; no backend change. Seeded temp instance (two toy
repos, one real toy execution each so Activity has rows, then a fresh
3-pending queue) driven over CDP: synthetic HTML5 drag reordered the server
queue, ↓ button reordered via the same path, Activity filter narrowed to
one project by name, project cells link to `#/projects/<id>`. Screenshots
read at desktop and 390px mobile (`/tmp/opencode/factory-*.png`, not
committed); mobile Activity filters wrap 2×2. Note for future harnesses:
register/create emit no events — seed Activity by running a toy execution;
and separate synthetic dragstart/dragover/drop with delays so React state
flushes between events.

2026-12-14 verification (execution deep links): `tsc` + `dashboard:build`
pass; no backend change. Same seeded CDP harness, 19/19 checks: Activity
hrefs carry `?execution=` when the event has one, navigating to
`#/projects/<id>?execution=<id>` selects that execution in the picker, and
the QueuePanel Skip/Remove buttons (fixed previous iteration) now work
end-to-end against the server. Observed, deferred: at 390px the Activity
table's payload column wraps per-letter — pre-existing for all tables at
that width, not introduced by these changes; revisit if mobile table use
matters to the pilot.

2026-12-14 verification (simulation pass): root `tsc`, dashboard `tsc`
(found and fixed a latent `formatTime` number-type error in Backups), and
`dashboard:build` pass; **74/74 tests** (8 new: pause→resume same task,
Stop pauses without restart, skip/retry running guards, cooldown expiry
recovery, fenced-marker completion, instance lock, model-delete history
guard, seed no-resurrect, malformed-WS survival); `pnpm factory:toy` passes
16/16 checks including the new strict dashboard-200 assert. Manual checks:
second instance on the same DB exits with the lock error and the first
instance keeps serving (200 before/after); lock releases on Ctrl-C;
`START_PAUSED=yes` boots; `PORT=99999` and `START_PAUSED=maybe` fail with
named config errors. CDP screenshots (seeded temp instance, fake agent,
system paused at capture): desktop Overview shows Resume-system + Preflight
Re-run/timestamp, lane shows the paused banner and hydrated terminal output;
390px lane renders cleanly. Observed: the seed paused the system
mid-`committing`, so that screenshot's lane state reads `committing` — a
capture artifact, resume continues it. Mobile Activity still needs
horizontal table scroll (payload now sits off-edge instead of wrapping
per-letter); left deferred per the pilot note above.
