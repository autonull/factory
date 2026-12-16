# Software Factory

Session-centric turn loop for git repositories: each lane is a conversation with OpenCode — prompts dispatched Continue/Fresh/Fork in one lane session, plan files (`TODO<N>.md`) as the cross-session memory. One Node process, SQLite WAL, Fastify static hosting, React dashboard, and a WebSocket-only control plane.

## Prerequisites

- Node.js 22+ (tested on 26) and pnpm 10.33 (`corepack enable` provides it).
- Git, with a commit identity configured if you use the `factory_managed` commit policy.
- OpenCode installed and signed in to at least one provider **as the same OS user /
  HOME the server runs as** (the server passes its allowlisted environment through;
  provider auth lives in OpenCode's own store, never in factory config).

## Quick start

Prove the loop on disposable data first — a scratch repo + database, fake agent,
no model calls, nothing real touched:

```bash
cd factory
pnpm install
pnpm factory:toy        # step 1: disposable end-to-end smoke (see below)
cp .env.example .env
```

Then start (the bind is `0.0.0.0` by default, so other LAN hosts can open
the dashboard at `http://<this-host>:8091/`; set `HOST=127.0.0.1` in `.env`
for loopback only):

```bash
pnpm factory          # builds the dashboard, migrates, recovers, serves
```

Recommended on a LAN bind: set a token in `.env`
(`FACTORY_TOKEN=$(openssl rand -hex 32)`), restart, and open the dashboard
once as `http://<host>:8091/?token=<token>` (stored in localStorage).
Tokenless LAN binds work but warn in preflight (anyone on the network can
then control the factory). Portfolio auto-sync registers every active
project in `../projects/`; for a first pilot set `DISABLE_PORTFOLIO_SYNC=true`,
register just the smallest repo via **＋ Register a repository** on Overview
(paths may use `~/…` or be relative to the workspace root), then open its lane
and click **▶ Summarize status**.

The lane is a single-column task screen: a plain-language status line with one
**Start** / **Stop** / **Resume** control, a Task + Next model card (the running
or queue-head task, and the model the selector would pick next, ordered by
project model preferences then priority with a free provider slot), the viewed
run's streamed output with its own Run details disclosure, then **Queue**
management (waiting tasks with reorder/remove, attention tasks with
Retry/Remove, detected plan starters, and one prompt line). One Options
disclosure inside the prompt line carries session dispatch (**Continue** /
**Fresh** / **Fork**, persisted per lane), quick prompts, prompt jobs, plan
file, repeat, agent, and require-commit; its summary names the active choices.
Continue runs in the lane's existing OpenCode session with a short delta
prompt, Fresh starts a new session from the plan-file bootstrap (and becomes
the lane session), Fork branches the session without disturbing the thread.
Quick prompts always run Fresh. The latest-step context gauge (tokens vs the
model's window, absolute tokens when the window is unknown) is named in the
Options and Details summaries. At ~70% the prompt line hints to wrap up; at
~90% it warns inline (nothing auto-switches) and the gate blocks
Continue/Fork. **Wrap up & hand off** (Details → Session) ends the session
cleanly: below 90% an agent-curated turn collects remaining work into the
next `TODO<N>.md` sequence file, at ≥90% Factory writes that handoff itself
from recorded facts (no model call) and commits it — either way a Fresh turn
seeded from the plan files follows automatically.

One Details disclosure holds Checks (commits + verification), History (earlier
runs; pick one to view its output), Session, Project (including the lane
on/off master switch and Unregister), and Run settings as separate collapsible
sections whose summaries carry live facts. The queue starts **empty**. Open a
project, click a detected plan starter (or **Queue all N** inside Options), or
type any path in Options → Plan file and **Queue this plan**, or type a prompt
and **Send**. The system also starts **paused**; review Preflight (Re-run
button on Overview), then resume deliberately — from the lane's paused banner,
Overview, or the sidebar. See `SECURITY.md` before unattended runs.

## Control plane

There is no REST API. The dashboard and any client use one WebSocket at `/ws`.

Client messages:

```ts
{ kind: 'hello', lastSeq?: number }
{ kind: 'request', id: string, method: string, params?: unknown }
{ kind: 'subscribe', topics?: string[], projectId?: string, executionId?: string }
{ kind: 'unsubscribe', topics?: string[], projectId?: string, executionId?: string }
{ kind: 'pong', ts: number }
```

Server messages:

```ts
{ kind: 'hello', serverSeq: number, protocol: 2, snapshot: Snapshot }
{ kind: 'snapshot', snapshot: Snapshot, reason?: string }
{ kind: 'event', seq: number, type: string, ts: number, payload: unknown }
{ kind: 'response', id: string, ok: true, result?: unknown }
{ kind: 'response', id: string, ok: false, error: { code: string, message: string } }
{ kind: 'ping', ts: number }
```

A client sends `hello`, receives the full snapshot plus any replay after `lastSeq`, then requests or watches events. State changes are delivered as a fresh snapshot; output is streamed as `execution.output`.

Example registration:

```js
const socket = new WebSocket('ws://host:8091/ws');
socket.onopen = () => socket.send(JSON.stringify({
  kind: 'request',
  id: 'register',
  method: 'project.register',
  params: { repoPath: '/absolute/path/to/repo' },
}));
```

Useful methods: `snapshot.get`, `event.list`, `project.*`, `turn.*`, `session.*`, `execution.*`, `model.*`, `intervention.*`, `maintenance.*`, `verification.*`, `system.*`. See `apps/backend/src/ws/methods.ts`.

## Portfolio registration

At startup the factory scans `../projects/*/data.json`:

- `maturity: archived` is skipped.
- The repo is `../repos/<slug>` when present, else the `repo` field.
- A valid git work tree is registered; `TODO*.md` files are recorded as candidates, not queued.
- The turn queue is empty until a turn is queued from a lane starter or the prompt line.

Current portfolio: Computronium, Notention, SeNARS, SpaceGraphJS, Sumonix, TrikeShed. `opencode-spacegraph` is archived and skipped (startup logs every skipped project with its reason). Unregistering a project in Settings tombstones its path, so auto-sync will not resurrect it; the Overview registration form (or `project.register`) revives it explicitly. Any other repository can be registered from that form — registration never touches the repo beyond reading git state.

## Models

The Models page defines providers and the model queue:

- Add, rename, retype, resize multiplicity (concurrent-turn slots), or remove a provider.
- Provider removal is blocked while models or an active execution reference it.
- Top to bottom is the order jobs try models.
- Move a model up or down to change its priority.
- Add a model to the selected provider.
- Remove a model.
- Disabled models are skipped; infrastructure failures (auth, rate limit, provider
  outage, network) put the model on a timed cooldown and fail over to the next
  model — cooldowns expire and a successful run restores availability and provider
  health. Coding errors never penalize the model. Seeded `FACTORY_MODELS` are
  inserted only into an empty catalog, so deletions are permanent.

## Agents

Runs invoke `opencode run --model <provider/model> --agent <id>` when an
agent is configured (omitted otherwise, so OpenCode's default applies).
Agents are the OpenCode-side definitions already visible to the server
process (e.g. `~/.config/opencode/agents/crunch.md`, built-ins `build` /
`plan` / `explore`); the Settings pickers list them via `agent.list`
(`opencode debug agents`). Resolution order, highest first:

1. Per-run pin — prompt-line Agent disclosure (prompt turns) or a quick prompt's
   pinned agent (`Summarize status` runs as read-only `plan`).
2. Prompt-job agent (`meta.agent`, set via `promptJob.create/update`).
3. Per-stage project config (`stageAgents.{continue,review,maintenance}`
   in Settings).
4. Project default (`agent` in Settings).

The execution row records the agent it ran as; the Lane terminal shows
it beside the model. Read-only agents such as `plan` cannot edit files —
use them for Review, quick prompts, and other no-change runs, not for
Work continuations. Unlike models, agents are not catalog rows: there is
no slot/cooldown/failover semantics, and an unknown agent id fails the
run at spawn. Review turns fork the lane session (branch from its head,
read-only `plan` agent unless a stage/project agent is configured) so
reviewer context never pollutes the thread; the verdict returns as a
Continue feedback turn carrying the review text.

## Commands

```bash
pnpm factory              # dashboard build + backend
./run.sh                  # pilot launcher: build-if-needed + server in this terminal
./run.sh --check          # launcher preflight: versions, .env, dashboard freshness (starts nothing)
pnpm factory:toy          # disposable end-to-end smoke (fake agent)
pnpm factory:server       # backend only (needs a prior dashboard build)
pnpm factory:dev          # backend watch (needs a prior dashboard build)
pnpm factory:test         # unit + integration tests
pnpm factory:soak         # wall-clock soak run
pnpm factory:egress       # host-managed allowlisting proxy
pnpm dashboard:build      # dashboard assets
pnpm dashboard:dev        # Vite dev server on :5173 (proxy needs VITE_BACKEND_PORT if PORT != 8091; run backend in another terminal)
pnpm db:generate          # generate Drizzle migration
pnpm db:migrate           # apply migrations manually (server auto-migrates; export DB_PATH in this shell and stop the server first)
```

`factory:server`/`factory:dev` without a built dashboard serve a plain
"Dashboard not built" page at `/` (the `/ws` control plane still works) — run
`pnpm dashboard:build` or just use `pnpm factory`. Starting a second instance
against the same database exits immediately with an instance-lock error instead
of disturbing the running one's work.

## Soak run

```bash
SOAK_MINUTES=60 SOAK_CHECK_SECONDS=30 pnpm factory:soak
```

The soak driver creates a scratch repository and database under `factory/data/soak`, runs the reconciler with a local adapter for the requested wall-clock duration, then pauses, drains active executions, and exits non-zero on failed work, an active execution, a leaked slot, or an open intervention. Every `SOAK_CHECK_SECONDS` it compares active executions with reserved provider slots and records persistent drift as a violation. Set `SOAK_SUMMARY` to write the final JSON report. It does not call a model provider.

## Toy project validation

Prove the factory works before pointing it at a real repository:

```bash
pnpm factory:toy            # fake agent binary; no model calls, no cost
TOY_MODEL='nvidia/nvidia/nemotron-3-ultra-550b-a55b' \
TOY_TIMEOUT_MS=600000 pnpm factory:toy   # same flow with a real model
```

The smoke creates a disposable git repo + database in a temp dir, starts the real server with `DISABLE_PORTFOLIO_SYNC=true` (your portfolio projects are **not** registered or touched), serves the dashboard, seeds prompt jobs, queues a TODO turn and a prompt-job run, resumes the factory, and asserts completion, commits, and a clean tree. It then exercises the “Summarize status” quick-prompt path (front-of-queue one-off + resume + start) and asserts the turn completes, prints a status summary, and makes no commit. Set `TOY_KEEP=1` to keep the temp dir for inspection.

## Environment

See `.env.example`. Important values (changes require a restart; booleans accept
`true/false/1/0/yes/no`):

| Variable | Default | Purpose |
|----------|---------|---------|
| `HOST` | `0.0.0.0` | Bind address; `127.0.0.1` pins loopback only |
| `PORT` | `8091` | HTTP/WS port |
| `DISABLE_PORTFOLIO_SYNC` | `false` | `true` = first-run/pilot mode: register repos by hand only |
| `LOG_LEVEL` | `info` | Server log level |
| `DB_PATH` | `./data/factory.db` | SQLite database |
| `BACKUP_DIR` | `./data/backups` | SQLite backup directory |
| `BACKUP_KEEP` | `7` | Number of backups to keep |
| `BACKUP_INTERVAL_HOURS` | `24` | Scheduled backup interval; `0` disables it |
| `OPENCODE_BIN` | `opencode` | CLI executable |
| `PROMPT_MODE` | `argv` | `argv` or `stdin` prompt delivery |
| `FACTORY_MODELS` | `kilo/~deepseek/deepseek-v4-flash-latest` | Seeded only when the model catalog is empty |
| `FACTORY_MODEL_CONCURRENCY` | `1` | Provider multiplicity seeded for a newly created provider |
| `FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION` | `true` | Global: allow a turn to Continue the lane session under a different model (gauge re-bases); `false` dispatches Fork on model change instead |
| `FACTORY_TOKEN` | empty | Shared secret for `/ws`; empty disables auth (preflight warns on a LAN bind) |
| `REQUIRE_ISOLATION` | `false` | Fail preflight unless container, non-root, and non-open egress |
| `FACTORY_CONTAINER` | `false` | Mark the process as containerized |
| `FACTORY_EGRESS_POLICY` | `open` | `open`, `allowlist`, or `deny` |
| `FACTORY_EGRESS_ALLOWLIST` | empty | Host[:port] entries for `allowlist`; `*.domain` matches subdomains |
| `FACTORY_EGRESS_PROXY` | empty | Host HTTP proxy the container must use with `allowlist` |
| `START_PAUSED` | `true` | Start the reconciler paused for safety |
| `MIN_DISK_MB` | `2048` | Preflight disk threshold |
| `LOG_RETENTION_DAYS` | `14` | Delete execution logs older than this |
| `MAX_LOG_MB_PER_PROJECT` | `2048` | Per-project execution log size cap |
| `MAX_LOG_MB_PER_EXECUTION` | `64` | Per-execution log size cap; appends a truncation marker |
| `EVENT_RETENTION_DAYS` | `14` | Delete events older than this |
| `MAX_EVENTS_PER_PROJECT` | `100000` | Per-project event cap |
| `VERIFICATION_REUSE_DAYS` | `30` | How long identical-input verification results stay reusable |

Script-only variables (shell environment, not `.env`): `TOY_MODEL`,
`TOY_OPENCODE_BIN`, `TOY_KEEP=1`, `SOAK_MINUTES`, `SOAK_CHECK_SECONDS`,
`SOAK_SUMMARY`, `FACTORY_EGRESS_PROXY_HOST`, `FACTORY_EGRESS_PROXY_PORT`.
Sandbox variables (`FACTORY_ENGINE`, …) must be exported in the shell — see
`sandbox/README.md`.

## Stopping and restarting

Press Ctrl-C once and wait (up to ~10s): active executions are stopped
(SIGTERM escalating to SIGKILL), output flushed, the database closed, and the
instance lock released. A second signal during shutdown is ignored with a
log line. Avoid SIGKILL: the next start reconciles interrupted executions as
`crashed`, resets their projects/turns to idle/pending, waits for orphan
agents to die, and resumes queued work — the in-flight turn restarts from its
last saved progress, never silently twice-concurrently.

## Data and logs

| What | Where |
|------|-------|
| SQLite database (+ `-wal`/`-shm`) | `DB_PATH` (default `factory/data/factory.db`) |
| Per-execution agent logs | `factory/data/logs/<executionId>.log` (capped, pruned daily) |
| Backups | `BACKUP_DIR` (default `factory/data/backups/`) |
| Server logs | the terminal running `pnpm factory` (stdout); with `FACTORY_LOG_FILE` set, Fastify logs append to that file instead (one startup rotation to `.1` over 50MB) |

Never copy only `factory.db` while the server runs (WAL sidecars hold recent
commits). Take a manual backup from Overview → Backups (the first automatic
one lands after `BACKUP_INTERVAL_HOURS`). Manual restore: stop the server,
copy a backup file over `DB_PATH`, delete any `DB_PATH-wal`/`-shm`, start.

## Upgrade

1. Overview → **Back up now** (while the server still runs; copying
   `data/backups/` afterwards is the extra-credit version).
2. Stop the server (Ctrl-C).
3. `git pull`, `pnpm install`.
4. `pnpm factory` — migrations apply automatically at startup.

## Pilot gate sheet (TODO.factory.5 Stages A–B)

Minimal Stage-A sheet; the full runbook is Stage C, written from pilot
notes. One writer per repo: factory lane XOR a manual opencode process,
never both. Tick in order; any gate can stop the pilot for that repo.

### Install (Stage A, one time)

- [ ] `cp .env.pilot.example .env`, then edit `.env` (LAN bind `0.0.0.0`,
  token unset, `DISABLE_PORTFOLIO_SYNC=true`, `START_PAUSED=true`,
  1 provider slot).
- [ ] `./run.sh --check` — versions, `.env`, dashboard freshness; starts nothing.
- [ ] `./run.sh` — builds the dashboard if needed, runs the server in this
  terminal. Open `http://localhost:8091/`. Ctrl-C once stops cleanly (see
  Stopping and restarting); restart = run it again.

### G0 — Readiness (disposable data only)

- [x] `pnpm factory:test` green (169 passing, 2026-12-16)
- [x] `pnpm factory:toy` green (18 checks, 2026-12-16)
- [x] `pnpm factory:pilot` green (23 checks, 2026-12-16)
- [ ] B2 restore drill recorded below

Expected preflight (Overview → Re-run): `git`, `opencode`, `disk`, `models`
ok; `auth` warns "LAN bind without token" (or reads "token set" /
"loopback bind"); one `repo:<name>` per registered repo
(branch shown, clean tree). `non-root user` is critical; `container`,
`egress`, `secrets` are informational unless `REQUIRE_ISOLATION=true`
(pilot profile leaves it `false`).

### G1 — Shadow registration (HUMAN confirms; queue nothing)

- [ ] Repo tree clean, branch known; the old opencode process for this repo
  is identified (not yet stopped).
- [ ] Register the lane by hand (Overview → ＋ Register a repository).
  Dashboard git status/branch and preflight `repo:*` match reality.

### G2 — First touch, read-only (HUMAN present)

- [ ] Stop the old opencode process for this repo — the one-writer rule
  starts here.
- [ ] Run only ▶ Summarize status (`requireCommit=false`) — a Fresh
  read-only quick turn, never a continuation of any lane session.
- [ ] Exit: output correct; `git log -1` and `git status` unchanged.

### G3 — First write (HUMAN present for the whole run)

- [ ] One tiny TODO slice as a directive turn, `verificationPolicy=required`
  against the repo's real detected suites, `gitPolicy=opencode_managed` (R2). The Work prompt
  must tell the agent to commit — a silent no-commit run surfaces as
  `commit_missing`, not a pass. In the UI: lane → Workflow settings →
  Verification = Required (block on failure) — the factory default is Off
  (`none`), so set it explicitly; Commit policy already defaults to Agent
  commits (`opencode_managed`). Rehearsed end-to-end on toy data
  2026-12-14 (UI register → Summarize → first write, 15/15 checks).
- [ ] Exit: one sane agent commit, clean tree, the repo's own test command
  also green.

### Pilot notes (record during Stage B; seed the Stage-C runbook)

Manual edits while a lane is paused/blocked are the operator's: factory
does not dispatch while paused or blocked, and continuations inherit the
tree as-is. The clean-tree gate applies only at a never-started turn's
first dispatch (`executionCount===0`) — commit hand fixes before
Resume/Resolve if the agent should build on a committed state rather
than silently inherit uncommitted edits.

- G1 <date>: repo/branch/tree as registered; surprises:
- G2 <date>: summarize output correct? HEAD and tree unchanged?
- G3 <date>: commit(s) made, verification result, repo's own tests green?
- Interventions/surprises log (date, class, what the operator did):

### Rollback (any gate)

1. Pause the system; confirm the lane is paused.
2. Inspect `git log`/`git status` in the repo; revert factory commits by
   hand if needed (`git revert` per factory commit).
3. Unregister/tombstone the lane.
4. Keep the DB backup. The old workflow resumes by reopening opencode;
   nothing factory did blocks it except commits already made.

### B2 restore drill record

2026-12-14, disposable DB + scratch repos, `DISABLE_PORTFOLIO_SYNC=true`:
boot → register repo-a → backup (`system.backup`, the Overview → Backups
action) → register repo-b → Ctrl-C stop → `cp` backup over `DB_PATH`,
`rm -f DB_PATH-wal DB_PATH-shm` (no sidecars present after a clean stop)
→ boot: HTTP 200, lanes = [repo-a] only (post-backup repo-b rolled back).
Result: pass, no friction worth automating — no `factory:restore` helper
(per the B2 conditional in TODO.factory.5). Never copy live DB files while
the server runs; stop first (see Data and logs).

## Architecture

- `apps/backend/src/db` — 10-table schema, migrations, queries.
- `apps/backend/src/orchestration` — transition table, reconciler, phase handlers (`handlers/`), completion detection.
- `apps/backend/src/executions` — OpenCode CLI adapter (JSON-event capture: session id and per-step tokens recorded on each execution; optional `-s`/`--fork` session dispatch), execution service, read side.
- `apps/backend/src/sessions` — lane session thread: dispatch resolution (Continue/Fresh/Fork + model-change rule), gauge vs models.dev limits, branch/orphan bookkeeping in `projects.meta.session`.
- `apps/backend/src/workitems` — plan-file parsing + work derivation (checkboxes, next item, completion) — derived, never stored.
- `apps/backend/src/gates` — ordered gate chain around dispatch/completion (repo/todo, generator limits, context threshold, clean-tree-on-first-dispatch, review limit, verification need); handlers apply decisions, gates never create work.
- `apps/backend/src/ws` — hub, hello/replay, subscriptions, request methods.
  A mutating method that appended no event of its own gets one generic
  `snapshot.changed` event appended after it, so other dashboards refresh
  instead of sitting stale until an unrelated event (B4 class, generalized
  2026-12-14; read-only methods are allowlisted).
- `apps/backend/src/projects` — registration, inspection, controls.
- `apps/backend/src/verification` — suite detection input hash, async runner, reuse, gate.
- `apps/backend/src/review` — review execution and `STATUS:` verdict parsing.
- `apps/backend/src/maintenance` — CRUD and lazy `on_idle` turn creation.
- `apps/backend/src/system` — recovery, shutdown, snapshot, preflight, retention, backups, shared spawn-capture core (`runCaptured`).
- `apps/backend/src/git` — commit association, repo checks, destructive-command shim.
- `apps/dashboard` — React 18 + Vite + Zustand; no HTTP client. Single-column
  task lane screen (status sentence, Task + Next model card, output, Queue
  management, collapsible Details sections). Snapshot
  application is seq-guarded (`apps/dashboard/src/realtime.ts`): an older
  snapshot never regresses state (forced only on hello/reconnect resync),
  and overlapping refreshes coalesce into one in-flight fetch.
- `packages/shared` — enums, types, defaults, WS protocol.
- `scripts/soak.ts` — wall-clock soak runner with a scratch repository.
- `sandbox/` — optional container recipe, disabled by default; requires `FACTORY_ENGINE`.

The `events` table is the sequence, replay, and audit source. The reconciler is idempotent, locked per project, and driven by event kicks plus a safety poll.

## Milestone status

Milestones A (walking skeleton), B (reliability), C (verification), D (review/maintenance), and E (hardening) are complete. A multi-hour wall-clock run remains optional.

- Registration and inspection: complete.
- Queue and reconciler: complete.
- CLI adapter, prompt, completion, commit association: complete.
- Event log and WebSocket-only control plane: complete.
- Model selection, failover, duplicate-start guard, recovery, pause transitions: complete.
- Verification: detection, input-hash reuse, async suite runner, summary, required/advisory gate, Verification tab.
- Review: `STATUS:` verdict, feedback into the next prompt, `maxReviews` cap, block on failure.
- Maintenance: lazy `on_idle` creation with cooldown, execution cap, one active turn, todo priority.
- Git policies: `opencode_managed`, `factory_managed` commit after verification, `human_approval`.
- Hardening: retention prune, WS drop/close limits, settings tab, model discovery, optional `FACTORY_TOKEN` auth.
- Safety: starts paused, preflight report, one execution at a time, clean-tree guard, destructive git shim. No branch requirements: agents run on your current branch, like a terminal tab.
- Overnight simulation: todos, failover, restart, maintenance, no leaked slots.
- Workflow: one turn queue per project in position order. Queue TODO plan files, or run reusable **Prompt jobs** (the terminal-tab equivalent) with an optional plan file, repeat count, and preferred model. Built-in jobs are seeded per project from backend config (`apps/backend/src/prompts/seeds.ts`) and run from the lane prompt-line Prompt-job starter — there is no prompt-editor screen; edit definitions in config. Stages: Work → Review → Verification → Commit check → Next. Collapsed Workflow settings in the lane edit each stage prompt (built-in / clear / preview, clickable `{{variables}}`); clean no-op runs need no commit.
- Operations: activity history and search with cursor paging, scheduled SQLite backups with retention, bulk turn add, project unregister, provider management with health probes, log pruning with per-run caps, human commit approval, isolation preflight, egress allowlist proxy, wall-clock soak with invariant checks, graceful shutdown.
- Shutdown aborts active executions, waits for them, then closes the database.
- Dashboard: terminal-tab lanes — Overview lane cards; per-project lane is a single-column task screen (plain-language status sentence with one Start/Stop/Resume control; a Task + Next model card from the running or queue-head task and the selector's next available model; the viewed run's output with a Run details disclosure; Queue management with waiting tasks (reorder/remove), attention tasks (Retry/Remove), plan starters, and one non-sticky prompt line whose Options disclosure carries dispatch/quick prompts/jobs/plan/repeat/agent/commit with active choices in its summary; and one Details disclosure holding collapsible Checks, History (pick an earlier run to view its output), Session, Project (lane on/off, Unregister) and Run settings sections with fact summaries; proportional responsive layout (rem/em/vw/clamp CSS, no fixed-px), no panels to arrange; keyboard shortcuts `?` `/` `Alt+1-9` with help overlay, in-UI repository registration, Overview cards showing lane-off state, blocked-intervention reason and running elapsed, last-known-state disconnect banner; a never-run lane shows no empty terminal panel, and Overview Preflight collapses while passing (failures/warnings stay in its summary)); Activity, Models (full OpenCode catalog auto-imported at first boot, discovered models disabled until enabled, searchable/filterable); output grows to its content up to a capped height, and Activity can pause its live tail.
- Tests: 167 passing (`unit`, `orchestration`, `reliability`, `verification`, `review-maintenance`, `hardening`, `ws`, `ws-backpressure`, `auth`, `overnight`, `portfolio`, `safety`, `ops`, `egress`, `execution-log`, `prompt-jobs`, `realtime-seq`, `concurrency`, `capacity-wait`, `adapter`, `coalesce`, `gates`, `log-file`, `sessions`).
- Operator actions: Lane **Stop** stops the execution and pauses the lane (no auto-restart); Stop→Resume continues the same task; Skip/Retry refuse while a task is running; intervention **Resolve** re-queues its task with counters reset, **Dismiss** abandons it (Resolve/Approve/Dismiss are all armed two-step confirms); reconciler errors surface as `project.error` events and block the lane after 3 consecutive failures instead of looping silently.

Deferred: the HUMAN pilot (Stages A–B gates above, deferred indefinitely — all validation is toy/scratch until revived), multi-hour soak validation, delta snapshot patches, off-machine backups and restore, and session export (the audit fallback in `TODO.factory.8.md` §2.2 — plumbing unsliced, by design).

## Tests

```bash
pnpm factory:test   # unit/integration suite (temp DB + scripted adapter)
pnpm factory:toy    # real server + fake agent smoke (dashboard HTTP 200)
pnpm factory:pilot  # pilot rehearsal: failover, verification gate, dirty
                    # block, stop/resume, SIGKILL restart — disposable data
pnpm factory:live   # manual browser rigs (8, not CI; see scripts/live/README.md)
```

Integration tests use a temporary SQLite database and a real git repository with a scripted adapter. They assert state, manual queue advancement, completion, commit association, model failover and reorder, duplicate-start protection, restart recovery, verification reuse and gating, review feedback/caps, maintenance, events, and WS request/reply. No UI snapshots. Dashboard behavior the suite intentionally omits is covered by the manual live rigs above (loose, behavior-level assertions; port faithfully when behavior intentionally changes).

## Safety

- Starts paused; inspect Preflight in the dashboard before resuming.
- One execution per project at a time; projects run in parallel, bounded by per-provider multiplicity (concurrency slots, default 1 per provider: the dispatcher reaches for the next model in the queue whose provider has room). A lane that finds every selectable provider at its cap waits in `preparing` (the Overview card and Lane header name the wait) and retries on the next tick automatically; only a genuine no-model outage (provider down, models cooling, or none enabled) blocks with an intervention. Each lane has a master enable switch (Details → Project → Turn lane on/off). Preflight checks `git`, `opencode`, disk, models, repos, and auth.
- A lane session measured at ~90% of its model's context window blocks Continue/Fork dispatch with a `context_full` intervention (a warn hint at ~70%, prompt-line hint only — no behavior change); a provider context-length refusal on a Continue/Fork execution blocks the same way instead of retry-looping. Remedies are named, never silent: **Wrap up & hand off** in the Session disclosure (agent-curated below 90%, factory-synthetic — deterministic facts written to the next `TODO<N>.md` and committed, no model call — at ≥90%), or a Fresh turn seeded from the plan file. Idle session threads never consume provider multiplicity; only running turns do.
- Refuses dirty work trees at a turn's first dispatch (internal continuations and failover retries inherit the previous attempt's edits). Works on whatever branch is checked out.
- PATH shim blocks `git push`, `reset --hard`, `clean`, `rebase`, `remote set-url`, and branch deletion.
- Child processes receive an allowlisted environment; provider keys are never forwarded.
- Git commands are argv arrays, never shell strings.
- No automatic amend, reset, or force-push.
- Destructive git happens only under `factory_managed`; `opencode_managed` never auto-commits.
- The server binds `0.0.0.0` by default (LAN-reachable). Without `FACTORY_TOKEN` the auth preflight check warns (non-critical) that anyone on the network can control the factory; set a token (`openssl rand -hex 32`) to require one, or `HOST=127.0.0.1` for loopback only.
- Preflight reports **non-root user**, **container**, **egress**, and **secrets** checks. `REQUIRE_ISOLATION=true` makes the container, egress, and secret checks blocking.
- `FACTORY_EGRESS_POLICY=allowlist` requires a non-empty `FACTORY_EGRESS_ALLOWLIST` and an `http://` `FACTORY_EGRESS_PROXY`; `deny` expects host-level blocking.
- `pnpm factory:egress` starts the host-managed allowlisting proxy; `sandbox/run.sh` routes the container through it and blocks direct egress when the network is internal.
- `sandbox/run.sh` is an opt-in container recipe, disabled by default. It requires `FACTORY_ENGINE=docker|podman`; the factory does not install, start, or assume Docker.
- `pnpm factory:soak` runs the loop for a wall-clock duration, checks invariants on `SOAK_CHECK_SECONDS`, and exits non-zero on leaks, drift, or failures. Set `SOAK_SUMMARY` to write the final report.
- The dashboard reads `?token=` once and keeps it in localStorage for reconnects.

Read `SECURITY.md` for the threat model and the isolation, network, and secret checks required before unattended runs.
