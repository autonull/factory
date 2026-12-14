# Software Factory

Autonomous TODO execution loop for git repositories. One Node process, SQLite WAL, Fastify static hosting, React dashboard, and a WebSocket-only control plane.

## Quick start

```bash
cd factory
pnpm install
cp .env.example .env
pnpm factory          # builds the dashboard, migrates, recovers, serves
```

Open `http://<host>:8091`. At startup the factory registers every active project in `../projects/` (skip `maturity: archived`) and resolves its `repos/<slug>` work tree. Registration is automatic; there is no registration form.

The queue starts **empty**. Open a project, pick a detected TODO file, or use **Add all** to queue every candidate. The system also starts **paused**; review Preflight, then resume deliberately. See `SECURITY.md` before unattended runs.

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

Useful methods: `snapshot.get`, `event.list`, `project.*`, `task.*`, `execution.*`, `model.*`, `intervention.*`, `maintenance.*`, `verification.*`, `system.*`. See `apps/backend/src/ws/methods.ts`.

## Portfolio registration

At startup the factory scans `../projects/*/data.json`:

- `maturity: archived` is skipped.
- The repo is `../repos/<slug>` when present, else the `repo` field.
- A valid git work tree is registered; `TODO*.md` files are recorded as candidates, not queued.
- The queue is empty until a task is added manually from the project Queue tab.

Current portfolio: Computronium, Notention, SeNARS, SpaceGraphJS, Sumonix, TrikeShed. `opencode-spacegraph` is archived and skipped. The dashboard no longer has a registration form; `project.register` remains a WS method for tooling.

## Models

The Models page defines providers and the model queue:

- Add, rename, retype, resize slots, or remove a provider.
- Provider removal is blocked while models or an active execution reference it.
- Top to bottom is the order jobs try models.
- Move a model up or down to change its priority.
- Add a model to the selected provider.
- Remove a model.
- Disabled, cooling-down, unavailable, and down-provider models are skipped.

## Commands

```bash
pnpm factory              # dashboard build + backend
pnpm factory:server       # backend only
pnpm factory:dev          # backend watch
pnpm factory:test         # unit + integration tests
pnpm factory:soak         # wall-clock soak run
pnpm factory:egress       # host-managed allowlisting proxy
pnpm dashboard:build      # dashboard assets
pnpm dashboard:dev        # Vite dev server on :5173
pnpm db:generate          # generate Drizzle migration
pnpm db:migrate           # apply migrations
```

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

The smoke creates a disposable git repo + database in a temp dir, starts the real server with `DISABLE_PORTFOLIO_SYNC=true` (your portfolio projects are **not** registered or touched), serves the dashboard, seeds prompt jobs, queues a TODO task and a prompt-job run, resumes the factory, and asserts completion, commits, and a clean tree. It then exercises the “Summarize status” quick-prompt path (front-of-queue one-off + resume + start) and asserts the task completes, prints a status summary, and makes no commit. Set `TOY_KEEP=1` to keep the temp dir for inspection.

## Environment

See `.env.example`. Important values:

| Variable | Default | Purpose |
|----------|---------|---------|
| `HOST` | `0.0.0.0` | Bind address (dev: reachable on LAN) |
| `PORT` | `8091` | HTTP/WS port |
| `DB_PATH` | `./data/factory.db` | SQLite database |
| `BACKUP_DIR` | `./data/backups` | SQLite backup directory |
| `BACKUP_KEEP` | `7` | Number of backups to keep |
| `BACKUP_INTERVAL_HOURS` | `24` | Scheduled backup interval; `0` disables it |
| `OPENCODE_BIN` | `opencode` | CLI executable |
| `PROMPT_MODE` | `argv` | `argv` or `stdin` prompt delivery |
| `FACTORY_MODELS` | `kilo/~deepseek/deepseek-v4-flash-latest` | Comma-separated seeded models |
| `FACTORY_MODEL_CONCURRENCY` | `1` | Provider slots for a newly seeded provider |
| `FACTORY_TOKEN` | empty | Optional shared secret for `/ws`; empty disables auth |
| `REQUIRE_ISOLATION` | `false` | Fail preflight unless container, non-root, and non-open egress |
| `FACTORY_CONTAINER` | `false` | Mark the process as containerized |
| `FACTORY_EGRESS_POLICY` | `open` | `open`, `allowlist`, or `deny` |
| `FACTORY_EGRESS_ALLOWLIST` | empty | Host[:port] entries for `allowlist`; `*.domain` matches subdomains |
| `FACTORY_EGRESS_PROXY` | empty | Host HTTP proxy the container must use with `allowlist` |
| `START_PAUSED` | `true` | Start the reconciler paused for safety |
| `MAX_EXECUTIONS` | `1` | Global concurrent execution cap |
| `MIN_DISK_MB` | `2048` | Preflight disk threshold |
| `LOG_RETENTION_DAYS` | `14` | Delete execution logs older than this |
| `MAX_LOG_MB_PER_PROJECT` | `2048` | Per-project execution log size cap |
| `MAX_LOG_MB_PER_EXECUTION` | `64` | Per-execution log size cap; appends a truncation marker |

## Architecture

- `apps/backend/src/db` — 10-table schema, migrations, queries.
- `apps/backend/src/orchestration` — transition table, reconciler, handlers, completion detection.
- `apps/backend/src/executions` — OpenCode CLI adapter, execution service, read side.
- `apps/backend/src/ws` — hub, hello/replay, subscriptions, request methods.
- `apps/backend/src/projects` — registration, inspection, controls.
- `apps/backend/src/verification` — suite detection input hash, async runner, reuse, gate.
- `apps/backend/src/review` — review execution and `STATUS:` verdict parsing.
- `apps/backend/src/maintenance` — CRUD and lazy `on_idle` task creation.
- `apps/backend/src/system` — recovery, shutdown, snapshot, preflight, retention, backups.
- `apps/backend/src/git` — commit association, repo checks, destructive-command shim.
- `apps/dashboard` — React 18 + Vite + Zustand; no HTTP client.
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
- Maintenance: lazy `on_idle` creation with cooldown, execution cap, one active task, todo priority.
- Git policies: `opencode_managed`, `factory_managed` commit after verification, `human_approval`.
- Hardening: retention prune, WS drop/close limits, settings tab, model discovery, optional `FACTORY_TOKEN` auth.
- Safety: starts paused, preflight report, one execution at a time, clean-tree guard, destructive git shim. No branch requirements: agents run on your current branch, like a terminal tab.
- Overnight simulation: todos, failover, restart, maintenance, no leaked slots.
- Workflow: one queue per project in position order. Queue TODO plan files, or run reusable **Prompt jobs** (the terminal-tab equivalent) with an optional plan file, repeat count, and preferred model. Stages: Work → Review → Verification → Commit check → Next. Collapsed Workflow settings in the lane edit each stage prompt (built-in / clear / preview, clickable `{{variables}}`); clean no-op runs need no commit.
- Operations: activity history and search with cursor paging, scheduled SQLite backups with retention, bulk task add, project unregister, provider management with health probes, log pruning with per-run caps, human commit approval, isolation preflight, egress allowlist proxy, wall-clock soak with invariant checks, graceful shutdown.
- Shutdown aborts active executions, waits for them, then closes the database.
- Dashboard: terminal-tab lanes — Overview lane cards; per-project lane is terminal-first (compact header with one-click quick prompts such as “▶ Summarize status”, dominant live terminal, composer input bar directly below it, and queue/commits/verification/tab-details/workflow-settings progressively disclosed in collapsed panels; proportional responsive layout (rem/em/vw/clamp CSS, no fixed-px) and reorderable lane panels via ⛶ Layout mode, saved per device; keyboard shortcuts `?` `/` `Alt+1-9` with help overlay, terminal wrap/elapsed controls, in-UI repository registration); Prompts library with always-visible built-in templates (add to project / preview) above per-project prompt jobs; Activity, Models.
- Tests: 66 passing (`unit`, `orchestration`, `reliability`, `verification`, `review-maintenance`, `hardening`, `ws`, `ws-backpressure`, `auth`, `overnight`, `portfolio`, `safety`, `ops`, `egress`, `execution-log`, `prompt-jobs`).

Deferred: multi-hour soak validation, delta snapshot patches, off-machine backups and restore.

## Tests

```bash
pnpm factory:test
```

Integration tests use a temporary SQLite database and a real git repository with a scripted adapter. They assert state, manual queue advancement, completion, commit association, model failover and reorder, duplicate-start protection, restart recovery, verification reuse and gating, review feedback/caps, maintenance, events, and WS request/reply. No UI snapshots.

## Safety

- Starts paused; inspect Preflight in the dashboard before resuming.
- One execution at a time by default; preflight checks `git`, `opencode`, disk, models, repos, and auth.
- Refuses dirty work trees. Works on whatever branch is checked out.
- PATH shim blocks `git push`, `reset --hard`, `clean`, `rebase`, `remote set-url`, and branch deletion.
- Child processes receive an allowlisted environment; provider keys are never forwarded.
- Git commands are argv arrays, never shell strings.
- No automatic amend, reset, or force-push.
- Destructive git happens only under `factory_managed`; `opencode_managed` never auto-commits.
- The server binds `0.0.0.0`. Set `FACTORY_TOKEN` to require a query or `Bearer` token on `/ws`; without it, use only on a trusted network.
- Preflight reports **non-root user**, **container**, **egress**, and **secrets** checks. `REQUIRE_ISOLATION=true` makes the container, egress, and secret checks blocking.
- `FACTORY_EGRESS_POLICY=allowlist` requires a non-empty `FACTORY_EGRESS_ALLOWLIST` and an `http://` `FACTORY_EGRESS_PROXY`; `deny` expects host-level blocking.
- `pnpm factory:egress` starts the host-managed allowlisting proxy; `sandbox/run.sh` routes the container through it and blocks direct egress when the network is internal.
- `sandbox/run.sh` is an opt-in container recipe, disabled by default. It requires `FACTORY_ENGINE=docker|podman`; the factory does not install, start, or assume Docker.
- `pnpm factory:soak` runs the loop for a wall-clock duration, checks invariants on `SOAK_CHECK_SECONDS`, and exits non-zero on leaks, drift, or failures. Set `SOAK_SUMMARY` to write the final report.
- The dashboard reads `?token=` once and keeps it in localStorage for reconnects.

Read `SECURITY.md` for the threat model and the isolation, network, and secret checks required before unattended runs.
