# Software Factory — Implementation Plan v3

**Focus:** fastest path to a working autonomous loop, with an interactive WebSocket control plane, a flexible hybrid schema, and explicit deferral of non-critical work.

**Derived from:** `TODO.factory.md` (specification v1.0)\
**Repo constraints:** Node 26, pnpm, existing `dashboard/` (3D portfolio viz) and `web/` (static site)\
**Status:** Milestones A–E complete (accelerated overnight simulation; wall-clock run remains optional)

> **Superseded for remaining UI work:** see `TODO.factory.2.md` (terminal-tab UX redesign). Backend/progress history below remains the record.

---

## Implementation progress (2026-12-13)

### A — Walking skeleton — COMPLETE

- [x] `factory/` workspace with pnpm, backend, dashboard, shared types.
- [x] 10-table Drizzle schema, generated migration, WAL/FK/busy-timeout.
- [x] Project registration/inspection: absolute git work tree, language, package manager, suites, TODO files, remote, branch.
- [x] Queue and task CRUD, reorder, retry, skip.
- [x] Transition table and reconciler: `idle → selecting → preparing → executing → checking → committing → advancing`.
- [x] CLI adapter (`opencode run`, argv/stdin), allowlisted env, process-group kill, timeout.
- [x] Continue prompt with `{{var}}` override, completion marker/checkbox detection.
- [x] Commit association: base/head SHAs, policy checks, intervention on missing commit.
- [x] Append-only `events` log; WebSocket-only control plane: hello + snapshot, request/reply methods, replay, subscriptions, heartbeats, backpressure.
- [x] Recovery: orphan PID kill, stale executions `crashed`, transient projects `idle`, slot recomputation.
- [x] WS methods for snapshot, projects, tasks, executions, models, interventions, maintenance, verification, commits, and system control.
- [x] Dashboard: Overview with inline registration, Project (queue/executions/commits/verification, live output), Models. React + Zustand; no HTTP client.
- [x] Tests: 11 passing — unit, walking-skeleton orchestration, empty-project finish, selector/recovery/events, WS request/reply.
- [x] Verified: `pnpm exec tsc`, dashboard build, HTTP static `/`, WS protocol 2, and dashboard registration through headless Chromium.

### Architecture change — WebSocket-only (2026-12-13)

The REST API was removed after the first run. All state and control now use one socket at `/ws`:

- `hello` returns the server sequence plus the full snapshot.
- `request { id, method, params }` calls a server method; `response { id, ok, result|error }` replies.
- State events trigger a coalesced `snapshot.get`; output streams as `execution.output`.
- `snapshot` messages replace REST snapshots and the old resync message.
- Static HTTP remains only to serve the dashboard assets. There are no JSON HTTP endpoints.

Sections 4 and 9 below describe the original REST + WS design. Treat §4 as the control-plane contract with protocol v2, and §9.1 as deferred.

### B — Reliability — COMPLETE (2026-12-13)

- [x] Provider outage during an active execution fails over to the next model; a coding error does not penalize the model.
- [x] Duplicate-start guard: an active execution in `preparing` is adopted, never duplicated.
- [x] Restart recovery: stale executions `crashed`, transient projects `idle`, tasks `pending`, concurrency recomputed; the project then finishes without concurrent executions.
- [x] `project.pause` runs through the transition table from every active state.
- [x] Tests: provider failover, duplicate-start guard, interrupted-project recovery, pause transitions.

### C — Verification — COMPLETE (2026-12-13)

- [x] Detection: TypeScript (vitest/jest/playwright/tsc/eslint/build) and Python (pytest/ruff); config files added to `filePatterns`; no suites → `skipped`.
- [x] `inputHash`: base SHA, working diff, cached diff, untracked contents, suite config files; relevant edits invalidate reuse.
- [x] Async suite runner: argv arrays, two at a time, per-suite timeout with process-group kill, per-suite pass/fail/skip/duration.
- [x] Reuse: identical `projectId + inputHash` within `VERIFICATION_REUSE_DAYS` (default 30) reuses the run; `force` bypasses.
- [x] Gate: `required | advisory | none`; `requiredSatisfied` checks configured suites; failure blocks with `verification_failed` / `verification_unavailable`; advisory emits a warning and continues.
- [x] `verificationSummary` returns commit, per-suite PASS/FAIL/SKIP, and stale-suite hints.
- [x] Verification tab: latest run, suite table, manual force run.
- [x] Tests: reuse/invalidation, no-suite skip, required failure blocks, passing gate finishes, advisory continues, TS/Python detection.

### D — Review, git policies, maintenance — COMPLETE (2026-12-13)

- [x] Review execution: `template:'review'`, `reviewOfExecutionId`, built-in prompt with recent git log.
- [x] Parse `STATUS: approved|changes_requested`; approved → verification/commit; changes → feedback into the next continue prompt.
- [x] `reviewCount` increments on changes; `maxReviews` blocks with `review_limit`; missing status blocks with `review_missing_status`; failed review blocks with `review_failed`.
- [x] `on_idle` maintenance: creates one task per eligible job, respects `cooldownMinutes`, `maxExecutions`, and an existing active task; todo work always wins.
- [x] Maintenance prompt template and execution template.
- [x] `factory_managed` stages and commits after the verification gate; `human_approval` and `opencode_managed` unchanged.
- [x] Tests: changes→feedback→approval, review limit, missing status, maintenance creation/completion, implementation priority, factory-managed commit after verification.

**Tests:** 27 passing across `unit`, `orchestration`, `reliability`, `verification`, `review-maintenance`, `ws`.

### E — Hardening — COMPLETE (2026-12-13)

- [x] Retention: daily prune by `EVENT_RETENTION_DAYS` and per-project cap by `MAX_EVENTS_PER_PROJECT`; start-time prune and 24h interval.
- [x] WS backpressure tests: output dropped above 2 MB; clients closed above 8 MB.
- [x] Model discovery: `opencode models` parsed, providers/models upserted, manual entries preserved; parse helper tested.
- [x] Dashboard settings tab: review, verification, git policy, continuations, reviews, failure limits.
- [x] Auth: optional `FACTORY_TOKEN` query/`Bearer` token on `/ws`; dashboard persists it in localStorage.
- [x] Overnight scenario: accelerated test covers todos, provider failover, restart, maintenance, and no leaked slots.
- [x] Audit remains the append-only `events` table.
- [ ] Optional: a multi-hour wall-clock run outside the dev watchdog.

**Tests:** 34 passing across `unit`, `orchestration`, `reliability`, `verification`, `review-maintenance`, `hardening`, `ws`, `ws-backpressure`, `auth`, `overnight`.

### Operational — Portfolio registration (2026-12-13)

- [x] Auto-sync at startup: scan `projects/*/data.json`, skip `maturity: archived`, resolve `repos/<slug>`, register git work trees.
- [x] Registered 6 active projects: Computronium, Notention, SeNARS, SpaceGraphJS, Sumonix, TrikeShed.
- [x] Skipped `opencode-spacegraph` as archived.
- [x] Registration records `TODO*.md` candidates but does **not** queue them.
- [x] Removed the dashboard **Register a repository** form. Registration happens behind the scenes; the WS method remains for tooling.
- [x] Tests: portfolio sync registers active, skips archived, and leaves the queue empty.

**Tests:** 35 passing.

### Operational — Safety gate (2026-12-13)

- [x] Starts paused by default (`START_PAUSED=true`); resume is deliberate.
- [x] Preflight: `git`, `opencode`, disk, models, repository root/clean/branch, and auth; shown in the dashboard Preflight panel.
- [x] One execution at a time globally (`MAX_EXECUTIONS=1`).
- [x] Refuses dirty work trees and default branches unless `allowDefaultBranch` is set.
- [x] Destructive-command PATH shim: blocks push, `reset --hard`, clean, rebase, remote set-url, branch deletion.
- [x] Requires `repos/<slug>` to be the repository root, not a subdirectory of another repo.
- [x] Initialized the two missing repos (SpaceGraphJS, TrikeShed) and created a `factory` branch in all 6.
- [x] Added `SECURITY.md` with the threat model and required isolation/network/secret checks.
- [x] Tests: preflight-independent safety tests for paused start, dirty tree, default branch, and the git shim.

**Tests:** 39 passing.

### Operational — Manual queue and model order (2026-12-13)

- [x] Queue starts empty; registration no longer enqueues TODO files.
- [x] Project Queue tab: detected TODO candidates, manual add, remove, reorder, retry, skip.
- [x] `task.delete` and duplicate-task guards.
- [x] Models page: top-to-bottom order, move up/down, priority edit, add, remove.
- [x] Selector uses the global model priority order; per-project preference override removed.
- [x] Tests: model reorder and manual queue behavior.

**Tests:** 43 passing.

### Operational — Activity, backups, bulk add, unregister (2026-12-13)

- [x] `task.createMany`: bulk add detected TODO candidates, skip queued paths, keep queue order.
- [x] Queue tab: **Add all N** for the detected candidates.
- [x] `event.list`: filter events by project, execution, level, type, and text; newest first, `limit` ≤ 500.
- [x] Activity page: search, level filter, event type filter, payload preview.
- [x] Database backups: `system.backup` uses SQLite online backup; `system.backups` lists files; `BACKUP_KEEP` prunes old files and their WAL/SHM sidecars.
- [x] Overview backups panel: manual backup, latest five files, size, and timestamp.
- [x] Project Settings: **Unregister project** removes factory state without touching the repository.
- [x] Tests: bulk add/skip/order, event filters, readable backup, retention prune.

**Tests:** 43 passing.

### Operational — Provider management and log retention (2026-12-13)

- [x] `provider.add` / `provider.update` / `provider.delete` with duplicate-name guards.
- [x] Provider removal blocks while models or an active execution reference it.
- [x] Models page: add provider, edit name/type/max concurrency, remove provider, per-provider model count.
- [x] `pruneLogs`: age prune by `LOG_RETENTION_DAYS` and per-project size cap by `MAX_LOG_MB_PER_PROJECT`.
- [x] Log prune runs at startup and daily; skips active executions; removes orphan files.
- [x] Execution output falls back to streamed events when its log file was pruned.
- [x] Tests: provider add/update/delete guards, log age and size pruning.

**Tests:** 45 passing.

### Operational — Human approval gate (2026-12-13)

- [x] `human_approval` commit policy blocks in `committing` with `commit_approval_required`.
- [x] **Resolve** on that intervention records commits since the execution base or commits pending changes after approval.
- [x] Approval marks the task completed, records commit SHAs on the task and execution, and returns the project to `idle`.
- [x] **Dismiss** keeps the existing abandon path.
- [x] Test: blocked → approval → recorded commits → completed task and idle project.

**Tests:** 46 passing.

### Operational — Isolation gate, container recipe, wall-clock soak (2026-12-13)

- [x] Security preflight: non-root user, container marker, egress policy, secret-like env names.
- [x] `REQUIRE_ISOLATION=true` makes container, egress, and secret checks blocking.
- [x] `sandbox/Dockerfile` and `run.sh`: optional, disabled by default, explicit `FACTORY_ENGINE`, non-root, read-only root, dropped capabilities, `no-new-privileges`, memory/CPU/PID limits, selected mounts.
- [x] No container dependency in `pnpm factory`, tests, or preflight defaults; Docker is never installed, started, or assumed.
- [x] `pnpm factory:soak`: scratch repository and database, local adapter, wall-clock duration, pause and drain, leak/failure checks.
- [x] 30-second soak smoke: zero active executions, leaked slots, failures, and interventions.
- [x] Tests: security checks and preflight inclusion.
- [x] Host-managed egress allowlist proxy, preflight validation, and container wiring.
- [ ] Multi-hour provider-backed soak validation remains deployment work.

**Tests:** 48 passing.

### Operational — Egress allowlist and soak invariants (2026-12-13)

- [x] `FACTORY_EGRESS_ALLOWLIST` parser: exact hosts, `*.domain` subdomains, host:port, IPv6.
- [x] `FACTORY_EGRESS_PROXY` validation with redacted preflight detail; `allowlist` requires both.
- [x] `pnpm factory:egress`: host-managed HTTP and `CONNECT` allowlisting proxy.
- [x] `sandbox/run.sh`: allowlist requires list and proxy, maps the host gateway, sets proxy env; `deny` uses `--network none`.
- [x] Proxy variables forwarded to child processes with `NODE_USE_ENV_PROXY=1`.
- [x] Soak: `SOAK_CHECK_SECONDS` samples active executions against reserved slots; persistent drift is a violation; `SOAK_SUMMARY` writes the report.
- [x] Tests: allowlist parsing/matching, proxy allow/deny, `CONNECT` denial.
- [ ] Multi-hour provider-backed soak run remains deployment validation.

**Tests:** 52 passing.

### Operational — Activity paging, scheduled backups, provider probes (2026-12-13)

- [x] Activity **Load older** uses the `event.list.before` cursor and resets on filter changes.
- [x] `BACKUP_INTERVAL_HOURS` schedules SQLite backups; `0` disables the timer.
- [x] Backup failures append `system.backup.failed`; shutdown clears the timer.
- [x] `provider.probe` refreshes provider health from `opencode models`; Models page has **Probe health**.
- [ ] Off-machine backup copies and a restore command remain.

**Tests:** 52 passing.

### Reliability — Graceful shutdown (2026-12-13)

- [x] Execution promises are tracked from start to final status.
- [x] Shutdown aborts active executions, waits up to 10 seconds, marks leftovers `crashed`, flushes output, then closes SQLite.
- [x] The server close handler awaits shutdown before exiting.

**Tests:** 52 passing.

### Reliability — Execution log cap (2026-12-13)

- [x] Each execution log stops at `MAX_LOG_MB_PER_EXECUTION` and appends a truncation marker.
- [x] Streamed events still reach the dashboard; only the on-disk log is capped.
- [x] Unit test covers partial write, marker, and no writes after truncation.

**Tests:** 53 passing.

### Workflow revision — prompt jobs replace terminal tabs (2026-12-13)

Reviewed against the operator's actual workflow: one terminal tab per
(repo × repeated prompt). Backups and search are explicitly non-essential.

- [x] One queue per project in `queuePosition` order across kinds; TODO no longer jumps ahead of queued prompt jobs. `on_idle` jobs remain a lazy fallback appended only when nothing is queued.
- [x] **Prompt jobs** tab: create/edit/pause/delete named prompt jobs, Run now with optional plan file and repeat ×1–20, per-job preferred model, require-commit toggle, prompt preview.
- [x] Built-in jobs seeded on demand from the operator's pasted prompts, distilled: Implement plan, Refactor and clean up, Profile hot paths, Complete planned architecture, UI/UX audit and polish.
- [x] Workflow editor: per-prompt Load built-in / Clear / Preview, clickable variables ({{task.plan}}, {{git.branch}}, {{git.status}}, …), unknown-variable warnings, correct stage order copy.
- [x] Retry resets continuation/failure/review counters so a blocked task can actually restart.
- [x] Commit check: clean no-op runs pass without a commit; prompt jobs may opt out of require-commit when files change.
- [x] Snapshot includes prompt jobs; executions and queue show job names.
- [ ] Remaining: delta snapshots if portfolios grow; nothing else essential. Backups/search/soak are deferred as non-essential.

**Tests:** 62 passing.

### Toy validation — proof before touching real projects (2026-12-13)

- [x] Dashboard trust surface: verification badges on Overview rows and project summary, branch/dirty state, last commit (sha + subject), readable current task/execution with model, parsed commits table, model column in Executions.
- [x] `DISABLE_PORTFOLIO_SYNC=true` runs the server without registering/touching portfolio projects.
- [x] `pnpm factory:toy`: disposable repo + DB, real server/dashboard/WS, fake agent binary; TODO + prompt-job runs complete with commits and a clean tree.
- [x] Real-model pass (`TOY_MODEL=nvidia/nvidia/nemotron-3-ultra-550b-a55b`): both slices completed and committed by the model.
- [x] Bug found by toy run: git shim used CommonJS `require` under Node 26 ESM detection — every agent git call would have failed. Shim is ESM now, with an executable regression test.
- [ ] Operator runs `pnpm factory:toy` themselves, then pilots one real project. No other code prerequisite.
- [x] Symlinked repos (e.g. `repos/computronium -> /home/me/computronium`): paths canonicalized via `realpath` in git root checks and registration; re-registering via either spelling dedupes to one row.
- [x] No branch requirements. Operator rejected the earlier `factory`-branch guard: agents run on the currently checked-out branch, like a terminal tab. Factory code creates branches only inside disposable soak/toy repos, never in registered projects.

**Deviations (intentional, documented):**

| Area | Plan | Current | Follow-up |
|------|------|---------|-----------|
| Bind address | `127.0.0.1` | `0.0.0.0`; optional `FACTORY_TOKEN` guards `/ws` | Set a token on any shared network |
| Control plane | REST + WS | WS-only, protocol 2 | Keep REST only if external ops tooling needs it |
| Dashboard styling | Tailwind 3 | Plain CSS; no TanStack Query | Add Tailwind only if UI work needs it |
| Review | `disabled`/`always` | review execution, feedback, cap, block on missing status | Add label/risk-based policies later if needed |
| Verification | detect/run/hash/gate | detect, hash, async runner, reuse, gate, Verification tab | Real-suite parsing is heuristic; add exact framework parsers if needed |
| Maintenance | `on_idle` scheduler | prompt jobs: manual Run (repeat, plan file, preferred model) plus lazy `on_idle` fallback | Add cron/interval schedules later |
| `factory_managed` commit timing | after verification | stages and commits in `committing`, after the verification gate | Keep; no pre-commit hook yet |
| Model discovery | best-effort later | `opencode models` discovery with allowlisted env; manual models preserved | Add provider-specific probes if the CLI format changes |
| Retention | daily prune | daily prune by age plus per-project cap; start-time prune; log prune by age and project size | Add log rotation for active executions if needed |
| Provider management | not in plan | Models page add/edit/remove providers; `provider.probe` refreshes health from `opencode models`; removal blocked by models or active executions | Add per-provider endpoint checks |
| Overnight validation | wall-clock run | accelerated multi-task test covers failover, restart, maintenance | Run a multi-hour process when deploying |
| Project registration | dashboard form + WS | startup sync from `projects/`, archived skipped; WS method remains | Add per-project config overrides if needed |
| Queue population | scan and enqueue all TODO files | one unified queue in position order; empty at start; manual TODO add, **Add all**, and prompt-job runs | Bulk import from external manifests if needed |
| Activity history | not in plan | `event.list` filters plus Activity page; newest first; **Load older** cursor | Add full-text event index if needed |
| Backups | not in plan | SQLite online backup with `BACKUP_KEEP`, `BACKUP_INTERVAL_HOURS` schedule, and WAL/SHM cleanup | Add off-machine copies and a restore command |
| Project removal | `DELETE /api/v1/projects/:id` | Settings **Unregister project**; WS `project.delete`; active executions block | Add archived-project cleanup policy |
| Model order | per-project `modelPreferences` + priority | global Models queue order; per-prompt-job preferred model falls back to queue order | Add per-project overrides only if needed |
| Agent isolation | not in plan | guarded same-user process; `factory` branches; no container | Add dedicated user/container and egress policy before unattended runs |
| Isolation gate | not in plan | non-root, container, egress, and secret-name preflight; `REQUIRE_ISOLATION` makes them blocking | Enforce on every unattended host |
| Container recipe | not in plan | optional `sandbox/run.sh`, disabled by default, explicit `FACTORY_ENGINE`; read-only root, caps drop, limits | Add image signing |
| Egress allowlist | host-managed | parser, preflight gate, host proxy, container proxy env; requires an internal network and host firewall | Enforce network policy and non-proxy clients |
| Wall-clock validation | multi-hour run | `pnpm factory:soak` samples invariants every `SOAK_CHECK_SECONDS`, writes `SOAK_SUMMARY`; smoke green | Run multi-hour against a provider before deployment |

**Remaining work (ordered):**

1. **B — Reliability**: complete. Failover, duplicate-start, restart recovery, and pause-transition tests are green.
2. **C — Verification**: complete. Runner, hash, reuse, gate, summary, and Verification tab are green.
3. **D — Review/maintenance**: complete. Review feedback/caps, `on_idle` maintenance, and factory-managed commit after verification are green.
4. **E — Hardening**: complete. Retention, WS drop/close tests, settings, model discovery, token auth, and accelerated overnight simulation are green.
5. **Safety gate**: paused start, preflight, one execution, clean-tree/branch guards, and the git shim are done.
6. **Manual queue and model order**: empty queue, manual task add/remove/reorder, model reorder/add/remove, global priority.
7. **Operational batch**: bulk task add, project unregister UI, activity search, and database backups are done.
8. **Provider and log batch**: provider add/edit/remove UI and log-file pruning are done.
9. **Approval gate**: `human_approval` commit approval records commits and completes the task.
10. **Isolation and soak**: security preflight, container recipe, wall-clock soak runner, and periodic invariants are done.
11. **Remaining optional**: a multi-hour provider-backed soak run (only on operator request); the egress allowlist is implemented and host-managed.
12. **UI**: Tailwind stays deferred; controls ship in plain CSS.
13. **Prompt jobs and workflow editor**: unified queue order, manual prompt-job runs with repeat/plan/model, built-in jobs from the operator's pasted prompts, preview, and retry resets are done.
14. **Non-essential deferred**: off-machine backups, restore command, indexed event search, delta snapshots.

**Known gaps after A–E:**

- Every non-output event coalesces into a full snapshot request. Fine for small portfolios; add delta patches if snapshots grow.
- Watchdog timeout is checked only while the reconciler polls; a long tick delay can exceed it.
- `factory_managed` dirty-tree checks run in `preparing`; pre-execution hooks are not wired.
- Verification counts are parsed heuristically from suite output; a suite that prints no counts reports pass/fail as 1.
- `partial` means some suites ran and some errored; the gate treats it as a failure.
- The suite runner uses Node scripts as fixtures; real TS/Python execution is covered only by detection tests.
- Review verdicts depend on an output log line; a missing `STATUS:` blocks rather than guessing.
- Prompt jobs run when queued manually; `on_idle` jobs are a lazy fallback when the queue would otherwise be idle. There is no wall-clock scheduler or cron.
- Server binds `0.0.0.0`; set `FACTORY_TOKEN` on any shared network.
- Log pruning runs at startup and daily; active execution logs are capped per run (`MAX_LOG_MB_PER_EXECUTION`) rather than pruned.
- Agents run with the factory user's permissions unless launched through the container recipe; preflight only blocks isolation gaps when `REQUIRE_ISOLATION=true`.
- Egress allowlisting is host-managed: `pnpm factory:egress` filters application HTTP/`CONNECT` traffic, but direct-IP or non-proxy clients still need an internal network and host firewall.
- The soak runner uses a local adapter and supports `SOAK_MINUTES`; a multi-hour provider-backed run is still deployment validation.
- The git shim is a PATH defense; absolute-path or library-level git bypasses it.
- The dashboard is not a hardened remote console; keep it on loopback or behind TLS/token.
- Task add accepts one path or all detected candidates; there is no external manifest import.
- Project unregister deletes factory state but does not remove the repository or its `factory` branch.
- Backups and activity search exist but are non-essential for the terminal-tab replacement; off-machine copies, restore, and indexed search stay deferred.
- Models are ordered globally, with an optional per-prompt-job preferred model that falls back to queue order.
- Provider health is refreshed by `provider.probe` from `opencode models`; providers absent from that list return to `unknown`, and there is no per-endpoint network check.

---

## 0. Why v3 — Efficiency, Consolidation, Flexibility

v2 was complete but heavy. v3 keeps the required behavior and cuts the path to a working loop.

### 0.1 Changes at a glance

| Area | v2 | v3 |
|------|----|----|
| Delivery order | 8 phases, dashboard last | **5 milestones, vertical slice first** (working loop in week 1) |
| Schema | 17 normalized tables | **10 tables**, JSON `config`/`meta`/`payload`/`summary` for extensibility |
| Event transport | In-memory bus seq + WS | **DB-backed append-only `events` table** is the sequence, replay, and audit log; WS uses its `id` |
| Interactivity | One-way broadcast + REST commands | **Two-way WS**: subscriptions, live output, command RPC, approvals, replay, resync |
| Prompt rendering | Handlebars + `prompts` table | **TS prompt builders** + simple `{{var}}` override; no template dependency |
| Reviews/commits/knowledge | Separate tables | Folded into `tasks.meta` / `executions.meta`; knowledge deferred |
| Verification results | `verification_results` + `verification_cache` | **`verification_runs.summary` JSON** + `inputHash` reuse; no extra tables |
| Audit | `audit_events` table | **`events` table** + pino; no separate table |
| Dashboard | 8 pages + charts | **3 routes + tabs**, live WS, no charts in MVP |
| OpenCode | SDK/HTTP first | **CLI first**, fresh session, context injected; HTTP deferred |

### 0.2 Critical path (what must exist first)

1. Register project → inspect → enqueue TODOs.
2. Select a task, build prompt, run `opencode run`, stream output.
3. Detect completion marker, verify commits, advance the queue.
4. Fail over models, retry/block, recover after restart.
5. Verify (detect → run → hash → reuse → summarize → gate).
6. Interactive dashboard over WebSocket: watch, pause, retry, approve.

### 0.3 Deferred register (explicit)

Deferred until the MVP loop is stable:

- HTTP/`serve` adapter, SDK adapter.
- Git worktrees; multi-machine workers.
- DB-configurable prompt table; Handlebars.
- `project_knowledge`, `reviews`, `commits`, `audit_events`, `verification_results`, `verification_cache` tables.
- Verification cache table (reuse is by `verification_runs.inputHash`).
- Review policies beyond `disabled`/`always`.
- Cron maintenance (only `on_idle`).
- Model discovery UI (API best-effort later; manual/seed catalog first).
- Dashboard charts, analytics, log search, settings page, per-entity pages.
- Playwright/watch-mode verification; additional languages.
- Notifications beyond in-dashboard; cost optimization; advanced isolation.

---

## 1. Decisions

### 1.1 Database strategy — hybrid document-relational

The factory needs transactions, ordered queues, foreign keys, and durable event ordering. A pure NoSQL store makes those harder. The pragmatic answer is **SQLite as a relational core with JSON documents for extensible fields**, then a clean path to Postgres JSONB.

| Option | Verdict | Why |
|--------|---------|-----|
| SQLite + JSON columns | **Chosen** | ACID, FKs, ordered queues, `json_extract`, single file, zero ops |
| Postgres / PGlite + JSONB | Future | Same schema, GIN indexes, multi-machine later |
| MongoDB / CouchDB | Not chosen | Ops overhead; weak ordered-queue/transaction fit for one machine |
| JSON files / lowdb | Not chosen | No transactions/concurrency; not durable enough |
| `documents(collection,id,data)` only | Not chosen | Flexible but loses referential integrity and queue queries |

**Flexibility rules:**

1. Queried state lives in columns (`state`, `status`, `queue_position`, timestamps, FKs).
2. Everything else lives in JSON `config` / `meta` / `details` / `summary` / `payload`.
3. Adding a JSON field needs **no migration**. Adding a column is **additive only** (`ALTER TABLE ADD COLUMN ... DEFAULT`).
4. Never drop/rename in place. Add a new column, dual-write, backfill, switch reads, remove later.
5. Promote a hot JSON field to an indexed **generated column** when it must be queried:
   `ALTER TABLE tasks ADD COLUMN x GENERATED ALWAYS AS (json_extract(meta,'$.x')) STORED;`
6. Every JSON document carries `v` when its shape may evolve. Readers accept `v1`/`v2`.
7. Avoid SQLite-specific SQL outside `sql` defaults; the schema must port to Postgres JSONB by swapping the Drizzle dialect.
8. `settings.schemaVersion` + `settings.features` gate behavior.

This gives NoSQL-like schema evolution without giving up the guarantees the orchestrator needs.

### 1.2 Dependencies (lean)

| Concern | Choice | Notes |
|---------|--------|-------|
| Runtime | Node ≥ 22 (repo: 26) | `spawn`, `AbortController`, native fetch |
| Build/run | `tsx` dev, `tsc` + `node` prod | No experimental TS stripping in prod |
| Backend | Fastify 5 + `@fastify/websocket` | WS is first-class |
| WebSocket | `ws` (via plugin) | Two-way, replay, subscriptions |
| Validation | Zod | Env, API bodies, WS messages, shared enums |
| DB | SQLite WAL + `better-sqlite3` + Drizzle | Sync driver is fine for small queries |
| IDs | `ulid` | Sortable text PKs |
| Glob | `picomatch` | Verification file patterns |
| Frontend | React 18 + Vite 6 + Tailwind 3 | Minimal pages, tabs |
| Server state | TanStack Query 5 | Snapshot + invalidation |
| Client state | Zustand 5 | Connection, live output, UI |
| Tests | Vitest | Unit + fake adapter |

No Handlebars. No chart library. No HTTP adapter in MVP. No ORM beyond Drizzle.

### 1.3 Architecture

```
                           ┌──────────────────────────────┐
                           │        React Dashboard       │
                           │  snapshot (REST) + WS RPC    │
                           └──────────────┬───────────────┘
                                          │ /api/v1/*, /ws
                           ┌──────────────▼───────────────┐
                           │          Fastify 5           │
                           │  routes ── WS hub ── eventLog │
                           └───┬─────────────┬────────────┘
                               │             │
                 ┌─────────────▼──┐   ┌──────▼──────────┐
                 │  Reconciler    │   │  Execution      │
                 │  (state machine)│  │  Service/Monitor │
                 └──────┬─────────┘   └──────┬──────────┘
                        │                    │
                 ┌──────▼─────────┐   ┌──────▼──────────┐
                 │ Model Selector │   │ OpenCode CLI    │
                 │ (concurrency)  │   │ adapter         │
                 └──────┬─────────┘   └──────┬──────────┘
                        │                    │
                 ┌──────▼──────────┐  ┌──────▼──────────┐
                 │ Verification    │  │ Git / commits   │
                 │ (detect/run/hash)│ │ (association)   │
                 └──────┬──────────┘  └──────┬──────────┘
                        └──────────┬─────────┘
                                   │
                           ┌───────▼────────┐
                           │ SQLite WAL     │
                           │ 10 tables      │
                           └────────────────┘
```

Single process, modular monolith. The DB is authoritative. The WebSocket hub is the interactive control plane; REST remains for snapshot, CRUD, and history.

### 1.4 Layout

```
factory/
├── package.json                 # npm workspaces: apps/*, packages/*
├── drizzle.config.ts
├── .env.example
├── apps/
│   ├── backend/
│   │   ├── src/
│   │   │   ├── main.ts          # migrate → recover → start HTTP/WS
│   │   │   ├── config.ts
│   │   │   ├── db/{client,schema,migrate}.ts
│   │   │   ├── events/{log,coalesce}.ts
│   │   │   ├── ws/{hub,handler,protocol,commands}.ts
│   │   │   ├── orchestration/{reconciler,transitions,handlers,completion}.ts
│   │   │   ├── executions/{service,adapter}.ts
│   │   │   ├── models/{selector,classify}.ts
│   │   │   ├── verification/{detector,runner,summary,routes}.ts
│   │   │   ├── git/{ops,associate}.ts
│   │   │   ├── review/service.ts
│   │   │   ├── maintenance/scheduler.ts
│   │   │   ├── projects/{inspect,routes}.ts
│   │   │   ├── tasks/routes.ts
│   │   │   ├── interventions/{service,routes}.ts
│   │   │   ├── system/{recovery,signals,routes}.ts
│   │   │   └── prompts/{build,render}.ts
│   │   └── drizzle/
│   └── dashboard/
│       └── src/{api,store,hooks,components,pages}
├── packages/shared/{enums,types}.ts
└── scripts/probe-opencode.ts
```

---

## 2. Data Model (10 tables)

### 2.1 Shared enums and types (`packages/shared`)

```ts
export const PROJECT_STATES = [
  'idle','selecting','preparing','executing','checking','reviewing',
  'verifying','committing','advancing','blocked','paused','finished','error',
] as const;
export type ProjectState = typeof PROJECT_STATES[number];

export const TASK_STATUSES = [
  'pending','active','checking','reviewing','verifying',
  'completed','blocked','paused','skipped','failed',
] as const;

export const TASK_KINDS = ['todo','maintenance'] as const;
export const EXEC_STATUSES = ['starting','running','completed','failed','stopped','crashed'] as const;
export const EXEC_TEMPLATES = ['continue','review','maintenance'] as const;
export const AVAILABILITY = ['unknown','available','degraded','unavailable','cooldown'] as const;
export const PROVIDER_HEALTH = ['unknown','healthy','degraded','down'] as const;
export const VERIFICATION_STATUS = ['running','passed','failed','partial','skipped','error'] as const;
export const INTERVENTION_STATUS = ['open','resolved','dismissed'] as const;

export interface ProjectConfig {
  todoDir: string;                              // default '.'
  queueOrder: 'alphabetical' | 'manual';
  continuationPrompt?: string;                  // optional full override
  reviewPolicy: 'disabled' | 'always';          // more policies later
  maxContinuations: number;                     // default 6
  maxReviews: number;                           // default 2
  maxExecutionFailures: number;                 // default 3
  verificationPolicy: 'required' | 'advisory' | 'none';
  verificationRequiredSuites: string[];
  gitPolicy: 'opencode_managed' | 'factory_managed' | 'human_approval';
  streamingEnabled: boolean;
  executionTimeoutMs: number;                   // default 1_800_000
  verificationTimeoutMs: number;                // default 600_000
  modelPreferences: string[];                   // provider-qualified, ordered
  env: Record<string, string>;
}

export interface TaskMeta {
  commits?: string[];
  lastProgress?: string;
  reviewRequested?: boolean;
  review?: {
    outcome: 'pending' | 'approved' | 'changes_requested' | 'error';
    feedback?: string;
    cycle: number;
    executionId?: string;
  };
  verification?: {
    status: 'pending' | 'passed' | 'failed' | 'skipped' | 'error';
    runId?: string;
  };
  error?: { message: string; at: string };
}

export interface ExecutionMeta {
  commits?: string[];
  failoverFrom?: string;
  summary?: string;
}

export interface ProjectMeta {
  detected?: Record<string, unknown>;           // test/lint/build tooling
  // knowledge is deferred; progress lives in TaskMeta.lastProgress
}
```

### 2.2 Drizzle schema (`apps/backend/src/db/schema.ts`)

Timestamps use `timestamp_ms`. Booleans use integer mode. Enums use `text({ enum })`. Import the schema namespace as `t` in code.

```ts
import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import type { ProjectConfig, TaskMeta, ExecutionMeta, ProjectMeta } from '@factory/shared';

const now = sql`(unixepoch() * 1000)`;
const ts = (name: string) => integer(name, { mode: 'timestamp_ms' });
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: json<unknown>('value'),
  updatedAt: ts('updated_at').default(now),
});

export const providers = sqliteTable('providers', {
  id: text('id').primaryKey(),                       // ULID
  name: text('name').notNull(),                       // 'anthropic', 'openrouter', ...
  connection: text('connection').notNull().default('default'),
  type: text('type', { enum: ['api','local','openrouter','custom'] }).notNull().default('api'),
  maxConcurrency: integer('max_concurrency').notNull().default(1),
  currentConcurrency: integer('current_concurrency').notNull().default(0),
  health: text('health', { enum: ['unknown','healthy','degraded','down'] }).notNull().default('unknown'),
  meta: json<Record<string, unknown>>('meta').default({}),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  nameConn: uniqueIndex('providers_name_conn_idx').on(t.name, t.connection),
}));

export const models = sqliteTable('models', {
  id: text('id').primaryKey(),
  providerId: text('provider_id').notNull().references(() => providers.id, { onDelete: 'cascade' }),
  identifier: text('identifier').notNull(),            // 'anthropic/claude-sonnet-4'
  displayName: text('display_name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  priority: integer('priority').notNull().default(100),
  availability: text('availability', { enum: ['unknown','available','degraded','unavailable','cooldown'] })
    .notNull().default('unknown'),
  cooldownUntil: ts('cooldown_until'),
  meta: json<Record<string, unknown>>('meta').default({}), // contextWindow, pricing, notes, lastSuccess
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  ident: uniqueIndex('models_ident_idx').on(t.providerId, t.identifier),
  enabledPriority: index('models_enabled_priority_idx').on(t.enabled, t.priority),
}));

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  repoPath: text('repo_path').notNull(),
  remoteUrl: text('remote_url'),
  defaultBranch: text('default_branch').notNull().default('main'),
  language: text('language'),
  packageManager: text('package_manager'),
  config: json<ProjectConfig>('config').notNull(),
  meta: json<ProjectMeta>('meta').notNull().default({}),
  state: text('state', { enum: [
    'idle','selecting','preparing','executing','checking','reviewing',
    'verifying','committing','advancing','blocked','paused','finished','error',
  ]}).notNull().default('idle'),
  currentTaskId: text('current_task_id'),
  currentExecutionId: text('current_execution_id'),
  currentVerificationRunId: text('current_verification_run_id'),
  lastError: text('last_error'),
  stateEnteredAt: ts('state_entered_at').default(now),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  repo: uniqueIndex('projects_repo_idx').on(t.repoPath),
  state: index('projects_state_idx').on(t.state),
}));

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['todo','maintenance'] }).notNull().default('todo'),
  path: text('path').notNull(),                        // TODO path or maintenance job name
  maintenanceJobId: text('maintenance_job_id'),
  queuePosition: integer('queue_position').notNull().default(0),
  status: text('status', { enum: [
    'pending','active','checking','reviewing','verifying',
    'completed','blocked','paused','skipped','failed',
  ]}).notNull().default('pending'),
  continuationCount: integer('continuation_count').notNull().default(0),
  reviewCount: integer('review_count').notNull().default(0),
  failureCount: integer('failure_count').notNull().default(0),
  executionCount: integer('execution_count').notNull().default(0),
  currentExecutionId: text('current_execution_id'),
  meta: json<TaskMeta>('meta').notNull().default({}),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  queue: index('tasks_queue_idx').on(t.projectId, t.kind, t.status, t.queuePosition),
  status: index('tasks_status_idx').on(t.status),
}));

export const executions = sqliteTable('executions', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  modelId: text('model_id').notNull().references(() => models.id),
  providerId: text('provider_id').notNull().references(() => providers.id),
  template: text('template', { enum: ['continue','review','maintenance'] }).notNull(),
  reviewOfExecutionId: text('review_of_execution_id'),
  status: text('status', { enum: ['starting','running','completed','failed','stopped','crashed'] })
    .notNull().default('starting'),
  opencodeSessionId: text('opencode_session_id'),
  pid: integer('pid'),
  slotReleased: integer('slot_released', { mode: 'boolean' }).notNull().default(false),
  streamingEnabled: integer('streaming_enabled', { mode: 'boolean' }).notNull().default(true),
  baseSha: text('base_sha'),
  headSha: text('head_sha'),
  promptDigest: text('prompt_digest'),
  exitCode: integer('exit_code'),
  error: text('error'),
  outputRef: text('output_ref'),
  meta: json<ExecutionMeta>('meta').notNull().default({}),
  startedAt: ts('started_at').default(now),
  endedAt: ts('ended_at'),
  durationMs: integer('duration_ms'),
}, (t) => ({
  project: index('executions_project_idx').on(t.projectId),
  task: index('executions_task_idx').on(t.taskId),
  status: index('executions_status_idx').on(t.status),
}));

// Append-only event log: sequence, replay, audit, and WS source.
export const events = sqliteTable('events', {
  id: integer('id').primaryKey({ autoIncrement: true }), // global seq
  projectId: text('project_id'),
  executionId: text('execution_id'),
  type: text('type').notNull(),                          // 'project.state.changed', ...
  level: text('level', { enum: ['debug','info','warn','error'] }).notNull().default('info'),
  payload: json<unknown>('payload'),
  ts: ts('ts').default(now),
}, (t) => ({
  project: index('events_project_idx').on(t.projectId, t.id),
  execution: index('events_execution_idx').on(t.executionId, t.id),
  type: index('events_type_idx').on(t.type, t.id),
}));

export const verificationRuns = sqliteTable('verification_runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id'),
  trigger: text('trigger', { enum: ['initial','gate','manual'] }).notNull().default('gate'),
  baseSha: text('base_sha'),
  inputHash: text('input_hash').notNull(),
  status: text('status', { enum: ['running','passed','failed','partial','skipped','error'] })
    .notNull().default('running'),
  summary: json<{
    v: 1;
    suites: Array<{
      name: string; tool: string; type: 'test'|'build'|'lint'|'typecheck';
      passed: number; failed: number; skipped: number; durationMs: number;
    }>;
    note?: string;
  }>('summary'),
  startedAt: ts('started_at').default(now),
  endedAt: ts('ended_at'),
  durationMs: integer('duration_ms'),
}, (t) => ({
  hash: index('verification_runs_hash_idx').on(t.projectId, t.inputHash, t.status),
}));

export const maintenanceJobs = sqliteTable('maintenance_jobs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  prompt: text('prompt').notNull(),
  schedule: text('schedule').notNull().default('on_idle'), // only on_idle in MVP
  cooldownMinutes: integer('cooldown_minutes').notNull().default(1440),
  maxExecutions: integer('max_executions'),
  executionCount: integer('execution_count').notNull().default(0),
  lastRunAt: ts('last_run_at'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  meta: json<Record<string, unknown>>('meta').default({}),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  project: index('maintenance_jobs_project_idx').on(t.projectId, t.enabled),
}));

export const interventions = sqliteTable('interventions', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id'),
  executionId: text('execution_id'),
  reason: text('reason').notNull(),
  status: text('status', { enum: ['open','resolved','dismissed'] }).notNull().default('open'),
  details: json<Record<string, unknown>>('details'),
  resolution: text('resolution'),
  createdAt: ts('created_at').default(now),
  resolvedAt: ts('resolved_at'),
}, (t) => ({
  open: index('interventions_open_idx').on(t.projectId, t.status, t.reason),
}));
```

**Consolidations (documented):**

| Removed table | Now lives in |
|---------------|--------------|
| `repositories` | `projects` columns |
| `queues` | `tasks.queue_position` |
| `execution_logs` / `execution_events` | `events` |
| `audit_events` | `events` + pino |
| `commits` | `tasks.meta.commits`, `executions.meta.commits`, live `git log` |
| `reviews` | `tasks.meta.review` + a review `executions` row |
| `project_knowledge` | Deferred; `tasks.meta.lastProgress` + TODO notes |
| `prompts` | Built-in builders + `project.config.continuationPrompt` |
| `verification_results` | `verification_runs.summary.suites` |
| `verification_cache` | `verification_runs.input_hash` lookup |

### 2.3 Migration policy

- `factory/drizzle.config.ts` → schema `apps/backend/src/db/schema.ts`, out `apps/backend/drizzle`.
- Migrations are additive; `drizzle-kit generate` + `migrate` at startup.
- JSON fields absorb new attributes without migrations. Add columns only for queried state.
- `settings.schemaVersion` and `settings.features` gate behavior.
- SQLite WAL, `foreign_keys=ON`, `busy_timeout=5000`.

### 2.4 Registration and inspection

`POST /api/v1/projects` validates an absolute repo path (git work tree), then inspects:

- Language: `package.json` → TypeScript; `pyproject.toml`/`requirements.txt` → Python; both → mixed.
- Package manager: lockfile precedence (pnpm, yarn, npm; uv, poetry, pip).
- Suites: test/build/lint/typecheck as **argv arrays** (see §6.1).
- TODO files: `TODO*.md` under `config.todoDir`, sorted by `queueOrder`.
- Git: remote and default branch (best-effort).
- OpenCode config: `.opencode/` or `opencode.json`.

Registration is idempotent per `repoPath`. Re-inspection adds only new TODO files as `pending`; existing tasks keep status/order/history. New tasks get `queuePosition` after the current max; reorder rewrites positions in one transaction. `DELETE` refuses while an execution is active (409); it never deletes repository files.

---

## 3. Orchestration

### 3.1 States and transitions

| State | Meaning |
|-------|---------|
| IDLE | Awaiting eligible work |
| SELECTING | Choosing a task/job |
| PREPARING | Building context, selecting model, creating execution |
| EXECUTING | OpenCode process is running |
| CHECKING | Evaluating completion |
| REVIEWING | Review execution is running |
| VERIFYING | Verification run is running |
| COMMITTING | Confirming/creating commits |
| ADVANCING | Marking complete, selecting next |
| BLOCKED | Human intervention required |
| PAUSED | Intentionally paused |
| FINISHED | No work and no fallback |
| ERROR | Unrecoverable orchestration error |

```ts
export const ALLOWED: Record<ProjectState, ProjectState[]> = {
  idle:        ['selecting','finished','paused'],
  selecting:   ['preparing','finished','paused','blocked'],
  preparing:   ['executing','blocked','error','paused'],
  executing:   ['checking','preparing','blocked','error','paused'],
  checking:    ['preparing','reviewing','verifying','committing','advancing','blocked','error'],
  reviewing:   ['verifying','preparing','committing','advancing','blocked','error'],
  verifying:   ['committing','advancing','preparing','blocked','error'],
  committing:  ['advancing','blocked','error'],
  advancing:   ['selecting','finished'],
  blocked:     ['idle','selecting','paused'],
  paused:      ['idle','selecting'],
  finished:    ['idle'],
  error:       ['idle','blocked'],
};

export async function transition(projectId: string, from: ProjectState, to: ProjectState) {
  if (!ALLOWED[from]?.includes(to)) throw new Error(`Invalid transition ${from} -> ${to}`);
  const updated = await db.update(t.projects)
    .set({ state: to, stateEnteredAt: new Date(), updatedAt: new Date() })
    .where(and(eq(t.projects.id, projectId), eq(t.projects.state, from)))
    .returning({ id: t.projects.id });
  if (updated.length === 0) return false;              // lost race; caller re-reads
  await eventLog.append({ projectId, type: 'project.state.changed', payload: { from, to } });
  return true;
}
```

### 3.2 Reconciler

Idempotent handlers, one in-memory lock per project, DB state guards, event-driven kicks, and a safety poll.

```ts
export class Reconciler {
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private anyExecutable = false;

  start() { this.schedule(0); }
  kick() { if (!this.stopped) this.schedule(0); }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); }

  private schedule(delay: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick().finally(() => {
      if (!this.stopped) this.schedule(this.anyExecutable ? 1000 : 5000);
    }), delay);
  }

  private async tick() {
    const rows = await db.select({ id: t.projects.id }).from(t.projects)
      .where(notInArray(t.projects.state, ['paused','blocked','error','finished']));
    this.anyExecutable = rows.length > 0;
    for (const { id } of rows) {
      await withLock(id, () => this.step(id)).catch(err =>
        log.error({ err, projectId: id }, 'reconciler step failed'));
    }
  }

  private async step(projectId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    switch (p.state) {
      case 'idle':       return onIdle(p);
      case 'selecting':  return onSelecting(p);
      case 'preparing':  return onPreparing(p);
      case 'executing':  return onExecuting(p);
      case 'checking':   return onChecking(p);
      case 'reviewing':  return onReviewing(p);
      case 'verifying':  return onVerifying(p);
      case 'committing': return onCommitting(p);
      case 'advancing':  return onAdvancing(p);
      // finished/paused/blocked/error: event-driven or human-driven
    }
  }
}
```

### 3.3 Handlers (consolidated)

```ts
async function onIdle(p: Project) {
  const work = await selectNextWork(p);
  if (!work) return transition(p.id, 'idle', 'finished');
  await db.update(t.projects).set({ currentTaskId: work.taskId }).where(eq(t.projects.id, p.id));
  await transition(p.id, 'idle', 'selecting');
}

async function onSelecting(p: Project) {
  const task = p.currentTaskId ? await loadSelectableTask(p.currentTaskId) : null;
  const work = task ? { taskId: task.id } : await selectNextWork(p);
  if (!work) {
    await clearCurrent(p);
    return transition(p.id, 'selecting', 'finished');
  }
  await db.update(t.projects).set({ currentTaskId: work.taskId }).where(eq(t.projects.id, p.id));
  await transition(p.id, 'selecting', 'preparing');
}

async function onPreparing(p: Project) {
  const active = await findActiveExecution(p.id);
  if (active) {
    await db.update(t.projects).set({ currentExecutionId: active.id }).where(eq(t.projects.id, p.id));
    return transition(p.id, 'preparing', 'executing');
  }
  const task = await loadTask(p.currentTaskId);
  if (!task || !['pending','active','checking','reviewing','verifying'].includes(task.status)) {
    await clearCurrent(p);
    return transition(p.id, 'preparing', 'selecting');
  }
  if (task.kind === 'todo' && !existsSync(join(p.repoPath, task.path))) {
    await blockTask(p, task.id, 'todo_missing');
    return transition(p.id, 'preparing', 'blocked');
  }
  if (task.continuationCount >= p.config.maxContinuations ||
      task.failureCount >= p.config.maxExecutionFailures) {
    await blockTask(p, task.id, 'retry_limit');
    return transition(p.id, 'preparing', 'blocked');
  }

  const model = await selector.select(p);
  if (!model) {
    await blockTask(p, task.id, 'no_available_model');
    return transition(p.id, 'preparing', 'blocked');
  }
  const baseSha = await git.headSha(p.repoPath).catch(() => null);
  let execution: Execution;
  try {
    execution = await executions.create({
      projectId: p.id, taskId: task.id, modelId: model.modelId,
      providerId: model.providerId, template: 'continue', baseSha,
    });
  } catch (err) {
    await selector.releaseReservation(model.providerId);
    throw err;
  }
  await db.update(t.projects).set({ currentExecutionId: execution.id }).where(eq(t.projects.id, p.id));
  await db.update(t.tasks).set({
    status: 'active', currentExecutionId: execution.id,
    executionCount: sql`${t.tasks.executionCount} + 1`,
  }).where(eq(t.tasks.id, task.id));

  await transition(p.id, 'preparing', 'executing');
  void executions.start(execution.id);                  // async; emits execution.finished
}

async function onExecuting(p: Project) {
  if (!p.currentExecutionId) return transition(p.id, 'executing', 'preparing');
  const exec = await loadExecution(p.currentExecutionId);
  if (!exec) { await clearCurrent(p); return transition(p.id, 'executing', 'preparing'); }
  if (exec.status === 'completed') return transition(p.id, 'executing', 'checking');
  if (exec.status === 'stopped') {
    await selector.releaseForExecution(exec.id);
    await patchTaskMeta(exec.taskId!, { });
    await db.update(t.tasks).set({ status: 'pending', currentExecutionId: null })
      .where(eq(t.tasks.id, exec.taskId!));
    await db.update(t.projects).set({ currentExecutionId: null }).where(eq(t.projects.id, p.id));
    return transition(p.id, 'executing', 'preparing');
  }
  if (exec.status === 'failed' || exec.status === 'crashed') return onExecutionFailure(p, exec);
  const age = Date.now() - exec.startedAt.getTime();
  if (age > p.config.executionTimeoutMs + 60_000) {
    await executions.stop(exec.id, 'watchdog timeout');
    return onExecutionFailure(p, { ...exec, status: 'crashed', error: 'watchdog timeout' });
  }
}

async function onExecutionFailure(p: Project, exec: Execution) {
  await selector.releaseForExecution(exec.id);
  const task = await loadTask(exec.taskId ?? p.currentTaskId);
  if (!task) { await clearCurrent(p); return transition(p.id, 'executing', 'selecting'); }
  await db.update(t.tasks).set({
    status: 'pending', currentExecutionId: null,
    failureCount: task.failureCount + 1,
  }).where(eq(t.tasks.id, task.id));
  await patchTaskMeta(task.id, { error: { message: exec.error ?? 'execution failed',
    at: new Date().toISOString() } });
  await db.update(t.projects).set({ currentExecutionId: null, lastError: exec.error ?? null })
    .where(eq(t.projects.id, p.id));

  if (task.failureCount + 1 >= p.config.maxExecutionFailures) {
    await blockTask(p, task.id, 'execution_failure_limit');
    return transition(p.id, 'executing', 'blocked');
  }
  return transition(p.id, 'executing', 'preparing');
}

async function onChecking(p: Project) {
  const exec = p.currentExecutionId ? await loadExecution(p.currentExecutionId) : null;
  const task = await loadTask(exec?.taskId ?? p.currentTaskId);
  if (!task) { await clearCurrent(p); return transition(p.id, 'checking', 'advancing'); }

  await selector.releaseForExecution(exec?.id);
  const result = await completion.check(p, task, exec);
  await patchTaskMeta(task.id, { lastProgress: result.summary });

  if (!result.complete) {
    const next = task.continuationCount + 1;
    await db.update(t.tasks).set({
      status: 'pending', currentExecutionId: null, continuationCount: next,
    }).where(eq(t.tasks.id, task.id));
    await db.update(t.projects).set({ currentExecutionId: null }).where(eq(t.projects.id, p.id));
    if (next >= p.config.maxContinuations) {
      await blockTask(p, task.id, 'continuation_limit');
      return transition(p.id, 'checking', 'blocked');
    }
    return transition(p.id, 'checking', 'preparing');
  }

  await db.update(t.tasks).set({ failureCount: 0 }).where(eq(t.tasks.id, task.id));

  if (p.config.reviewPolicy === 'always' && task.reviewCount < p.config.maxReviews) {
    await db.update(t.tasks).set({ status: 'reviewing' }).where(eq(t.tasks.id, task.id));
    await review.begin(p, task, exec);
    return transition(p.id, 'checking', 'reviewing');
  }
  if (needsVerification(p, task)) {
    await db.update(t.tasks).set({ status: 'verifying', meta: {
      ...task.meta, verification: { status: 'pending' },
    }}).where(eq(t.tasks.id, task.id));
    const run = await verification.begin(p, task, exec, 'gate');
    await db.update(t.projects).set({ currentVerificationRunId: run.id }).where(eq(t.projects.id, p.id));
    return transition(p.id, 'checking', 'verifying');
  }
  return transition(p.id, 'checking', 'committing');
}

async function onReviewing(p: Project) {
  const task = await loadTask(p.currentTaskId);
  if (!task) return transition(p.id, 'reviewing', 'selecting');
  const r = task.meta.review;
  if (!r || r.outcome === 'pending') return;
  if (r.outcome === 'error') {
    await blockTask(p, task.id, 'review_execution_failed');
    return transition(p.id, 'reviewing', 'blocked');
  }
  if (r.outcome === 'approved') {
    await db.update(t.tasks).set({ status: 'pending' }).where(eq(t.tasks.id, task.id));
    await db.update(t.projects).set({ currentExecutionId: null }).where(eq(t.projects.id, p.id));
    if (needsVerification(p, task)) {
      await db.update(t.tasks).set({ status: 'verifying', meta: {
        ...task.meta, verification: { status: 'pending' },
      }}).where(eq(t.tasks.id, task.id));
      const run = await verification.begin(p, task, null, 'gate');
      await db.update(t.projects).set({ currentVerificationRunId: run.id }).where(eq(t.projects.id, p.id));
      return transition(p.id, 'reviewing', 'verifying');
    }
    return transition(p.id, 'reviewing', 'committing');
  }
  // changes requested
  const next = task.reviewCount + 1;
  await db.update(t.tasks).set({
    status: 'pending', reviewCount: next,
    meta: { ...task.meta, review: { ...r, outcome: 'changes_requested' } },
  }).where(eq(t.tasks.id, task.id));
  if (next >= p.config.maxReviews) {
    await blockTask(p, task.id, 'review_limit');
    return transition(p.id, 'reviewing', 'blocked');
  }
  await db.update(t.projects).set({ currentExecutionId: null }).where(eq(t.projects.id, p.id));
  return transition(p.id, 'reviewing', 'preparing');
}

async function onVerifying(p: Project) {
  const run = p.currentVerificationRunId
    ? await verification.getRun(p.currentVerificationRunId)
    : await verification.latestRun(p.id);
  if (!run) return transition(p.id, 'verifying', 'committing');
  if (run.status === 'running') return;
  const task = await loadTask(p.currentTaskId);
  if (!task) {
    await db.update(t.projects).set({ currentVerificationRunId: null }).where(eq(t.projects.id, p.id));
    return transition(p.id, 'verifying', 'advancing');
  }

  if (run.status === 'passed' || run.status === 'partial' || run.status === 'skipped') {
    if (p.config.verificationPolicy === 'required' &&
        !(await verification.requiredSatisfied(p, run))) {
      await blockTask(p, task.id, 'verification_unavailable');
      return transition(p.id, 'verifying', 'blocked');
    }
    await db.update(t.tasks).set({
      failureCount: 0,
      meta: { ...task.meta, verification: { status: 'passed', runId: run.id } },
    }).where(eq(t.tasks.id, task.id));
    await db.update(t.projects).set({ currentVerificationRunId: null }).where(eq(t.projects.id, p.id));
    return transition(p.id, 'verifying', 'committing');
  }
  if (run.status === 'error') {
    if (p.config.verificationPolicy === 'required') {
      await blockTask(p, task.id, 'verification_error');
      return transition(p.id, 'verifying', 'blocked');
    }
    await db.update(t.tasks).set({ meta: {
      ...task.meta, verification: { status: 'error', runId: run.id },
    }}).where(eq(t.tasks.id, task.id));
    await db.update(t.projects).set({ currentVerificationRunId: null }).where(eq(t.projects.id, p.id));
    return transition(p.id, 'verifying', 'committing');
  }
  if (p.config.verificationPolicy === 'required') {
    await blockTask(p, task.id, 'verification_failed');
    return transition(p.id, 'verifying', 'blocked');
  }
  await db.update(t.tasks).set({ meta: {
    ...task.meta, verification: { status: 'failed', runId: run.id },
  }}).where(eq(t.tasks.id, task.id));
  await db.update(t.projects).set({ currentVerificationRunId: null }).where(eq(t.projects.id, p.id));
  return transition(p.id, 'verifying', 'committing');
}

async function onCommitting(p: Project) {
  const task = await loadTask(p.currentTaskId);
  if (!task) return transition(p.id, 'committing', 'advancing');
  const exec = await latestContinueExecution(p.id, task.id);
  const result = await commits.reconcile(p, task, exec);   // verify/create per policy
  if (result.kind === 'intervention') {
    await createIntervention(p, { reason: 'commit_approval_required', details: result });
    return transition(p.id, 'committing', 'blocked');
  }
  await patchTaskMeta(task.id, { commits: result.shas });
  await db.update(t.projects).set({ currentExecutionId: null }).where(eq(t.projects.id, p.id));
  return transition(p.id, 'committing', 'advancing');
}

async function onAdvancing(p: Project) {
  const task = await loadTask(p.currentTaskId);
  if (task) {
    await db.update(t.tasks).set({
      status: 'completed', currentExecutionId: null,
    }).where(eq(t.tasks.id, task.id));
    if (task.maintenanceJobId) {
      await db.update(t.maintenanceJobs).set({
        lastRunAt: new Date(), executionCount: sql`${t.maintenanceJobs.executionCount} + 1`,
      }).where(eq(t.maintenanceJobs.id, task.maintenanceJobId));
    }
  }
  await db.update(t.projects).set({
    currentTaskId: null, currentExecutionId: null, currentVerificationRunId: null,
  }).where(eq(t.projects.id, p.id));
  const more = await hasEligibleWork(p);
  return transition(p.id, 'advancing', more ? 'selecting' : 'finished');
}
```

### 3.4 Selection, wake, and guards

```ts
async function selectNextWork(p: Project) {
  const todo = await db.select().from(t.tasks)
    .where(and(eq(t.tasks.projectId, p.id), eq(t.tasks.kind, 'todo'), eq(t.tasks.status, 'pending')))
    .orderBy(asc(t.tasks.queuePosition)).limit(1);
  if (todo[0]) return { taskId: todo[0].id, kind: 'todo' as const };

  const maint = await eligibleMaintenanceTask(p);
  if (maint) return { taskId: maint.id, kind: 'maintenance' as const };
  return null;
}

function needsVerification(p: Project, task: Task) {
  if (p.config.verificationPolicy === 'none') return false;
  if (p.config.verificationPolicy === 'advisory' && task.kind === 'maintenance') return false;
  return true;
}

async function findActiveExecution(projectId: string) {
  return db.select().from(t.executions)
    .where(and(eq(t.executions.projectId, projectId),
      inArray(t.executions.status, ['starting','running']))).get();
}

async function latestContinueExecution(projectId: string, taskId?: string) {
  return db.select().from(t.executions)
    .where(and(eq(t.executions.projectId, projectId),
      taskId ? eq(t.executions.taskId, taskId) : sql`1 = 1`,
      eq(t.executions.template, 'continue')))
    .orderBy(desc(t.executions.startedAt)).limit(1).get();
}

async function patchTaskMeta(taskId: string, patch: Partial<TaskMeta>) {
  const task = await loadTask(taskId);
  if (!task) return;
  await db.update(t.tasks).set({ meta: { ...task.meta, ...patch } }).where(eq(t.tasks.id, taskId));
}

async function clearCurrent(p: Project) {
  await db.update(t.projects).set({
    currentTaskId: null, currentExecutionId: null, currentVerificationRunId: null,
  }).where(eq(t.projects.id, p.id));
}

async function blockTask(p: Project, taskId: string, reason: string) {
  await db.update(t.tasks).set({ status: 'blocked' }).where(eq(t.tasks.id, taskId));
  await createIntervention(p, { reason, taskId });
}

async function createIntervention(p: Project, details: Record<string, unknown>) {
  const reason = String(details.reason);
  const taskId = (details.taskId as string) ?? null;
  const existing = await db.select({ id: t.interventions.id }).from(t.interventions)
    .where(and(eq(t.interventions.projectId, p.id), eq(t.interventions.status, 'open'),
      eq(t.interventions.reason, reason),
      taskId ? eq(t.interventions.taskId, taskId) : sql`1 = 1`)).get();
  if (existing) return existing.id;
  const id = ulid();
  await db.insert(t.interventions).values({
    id, projectId: p.id, taskId, executionId: p.currentExecutionId ?? null, reason, details,
  });
  await eventLog.append({ projectId: p.id, type: 'intervention.created',
    payload: { interventionId: id, reason } });
  return id;
}

async function hasEligibleWork(p: Project) {
  return (await selectNextWork(p)) !== null;
}

export async function wakeProject(projectId: string) {
  const p = await loadProject(projectId);
  if (!p) return;
  if (p.state === 'finished') await transition(p.id, 'finished', 'idle');
  if (p.state === 'idle') reconciler.kick();
}
```

**Duplicate-execution protection:** the per-project lock serializes handlers; `onPreparing` checks `findActiveExecution`; `executions.create` writes execution + project + task in one transaction. Multi-worker builds replace this with an optimistic claim (`UPDATE ... WHERE current_execution_id IS NULL`).

---

## 4. WebSocket Control Plane

### 4.1 Protocol

`/ws` is the only control plane: snapshot, state, live output, replay, subscriptions, and every mutation. Static HTTP serves dashboard assets only. Protocol version is 2.

**Server → client**

```ts
type WsServerMessage =
  | { kind: 'hello'; serverSeq: number; protocol: 2; snapshot: Snapshot }
  | { kind: 'snapshot'; snapshot: Snapshot; reason?: string }
  | { kind: 'event'; seq: number; type: string; ts: number; projectId?: string; entityId?: string; payload: unknown }
  | { kind: 'response'; id: string; ok: true; result?: unknown }
  | { kind: 'response'; id: string; ok: false; error: { code: string; message: string } }
  | { kind: 'ping'; ts: number };
```

**Client → server**

```ts
type WsClientMessage =
  | { kind: 'hello'; lastSeq?: number }
  | { kind: 'request'; id: string; method: string; params?: unknown }
  | { kind: 'subscribe'; topics?: string[]; projectId?: string; executionId?: string }
  | { kind: 'unsubscribe'; topics?: string[]; projectId?: string; executionId?: string }
  | { kind: 'pong'; ts: number };
```

**Topics:** `projects`, `executions`, `verification`, `models`, `interventions`, `system`. Output requires a subscription to the specific `executionId`.

**Methods:** `snapshot.get`, `project.*`, `task.*`, `execution.*`, `model.*`, `intervention.*`, `maintenance.*`, `verification.*`, `system.*`. Methods are Zod-validated wrappers over services; see `apps/backend/src/ws/methods.ts`.

### 4.2 Connection flow

1. Dashboard opens `/ws` and sends `hello { lastSeq }`.
2. Server replies `hello { serverSeq, protocol: 2, snapshot }`; client sets `lastSeq = snapshot.seq`.
3. Server replays `events` with `id > lastSeq` (limit 1000); the client ignores `seq <= snapshot.seq`.
4. Client sends `subscribe { executionId }` for live output; topics default to all.
5. Output events append to the live buffer. Other events trigger a coalesced `snapshot.get`.
6. A sequence gap triggers `snapshot.get` instead of reconnect.
7. If the backlog exceeds 1000, the server sends a `snapshot` message with reason `backlog`.

### 4.3 Hub and handler

```ts
interface Client {
  id: string;
  socket: WebSocket;
  topics: Set<string>;
  projectId?: string;
  executionId?: string;
  alive: boolean;
}
const clients = new Map<string, Client>();

export const wsHub = {
  add(c: Client) { clients.set(c.id, c); },
  remove(id: string) { clients.delete(id); },
  broadcast(msg: WsServerMessage) {
    const data = JSON.stringify(msg);
    for (const c of clients.values()) {
      if (!interested(c, msg)) continue;
      if (c.socket.readyState !== c.socket.OPEN) continue;
      if (msg.kind === 'event' && msg.type === 'execution.output' &&
          c.socket.bufferedAmount > 2_000_000) continue;   // drop output under backpressure
      c.socket.send(data);
    }
  },
};

function interested(c: Client, msg: WsServerMessage) {
  if (msg.kind !== 'event') return true;
  if (msg.projectId && c.projectId && c.projectId !== msg.projectId) return false;
  if (msg.type === 'execution.output') return c.executionId === msg.entityId;
  return c.topics.has(topicOf(msg.type)) || c.topics.has('*');
}

function topicOf(type: string) {
  if (type.startsWith('project.') || type.startsWith('task.')) return 'projects';
  if (type.startsWith('execution.')) return 'executions';
  if (type.startsWith('verification.')) return 'verification';
  if (type.startsWith('model.') || type.startsWith('provider.')) return 'models';
  if (type.startsWith('intervention.')) return 'interventions';
  return 'system';
}
```

```ts
export async function wsHandler(socket: WebSocket) {
  const client: Client = { id: ulid(), socket, alive: true,
    topics: new Set(['projects','executions','verification','models','interventions','system']) };
  wsHub.add(client);

  const send = (m: WsServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m));
  };

  socket.on('message', async (raw) => {
    let msg: WsClientMessage;
    try { msg = JSON.parse(raw.toString()); } catch { return socket.close(1003, 'bad json'); }

    switch (msg.kind) {
      case 'hello': {
        if (env.WS_TOKEN && msg.token !== env.WS_TOKEN) return socket.close(1008, 'unauthorized');
        send({ kind: 'hello', serverSeq: await eventLog.maxSeq(), protocol: 1 });
        if (msg.lastSeq != null) await replay(socket, msg.lastSeq);
        break;
      }
      case 'subscribe':
        for (const t of msg.topics ?? []) client.topics.add(t);
        if (msg.projectId) client.projectId = msg.projectId;
        if (msg.executionId) client.executionId = msg.executionId;
        break;
      case 'unsubscribe':
        for (const t of msg.topics ?? []) client.topics.delete(t);
        if (msg.projectId && msg.projectId === client.projectId) client.projectId = undefined;
        if (msg.executionId && msg.executionId === client.executionId) client.executionId = undefined;
        break;
      case 'command':
        try {
          const result = await commands.execute(msg.command, msg.payload, client);
          send({ kind: 'reply', requestId: msg.requestId, ok: true, result });
        } catch (err: any) {
          send({ kind: 'reply', requestId: msg.requestId, ok: false,
            error: { code: err.code ?? 'command_failed', message: err.message } });
        }
        break;
      case 'pong': client.alive = true; break;
    }
  });

  socket.on('pong', () => { client.alive = true; });
  socket.on('close', () => wsHub.remove(client.id));
}

async function replay(socket: WebSocket, lastSeq: number) {
  const rows = await db.select().from(t.events)
    .where(gt(t.events.id, lastSeq)).orderBy(asc(t.events.id)).limit(1001);
  if (rows.length > 1000) {
    socket.send(JSON.stringify({ kind: 'resync', snapshotUrl: '/api/v1/snapshot',
      reason: 'backlog' }));
    return;
  }
  for (const e of rows) {
    socket.send(JSON.stringify({ kind: 'event', seq: e.id, type: e.type,
      ts: e.ts.getTime(), projectId: e.projectId ?? undefined,
      entityId: e.executionId ?? undefined, payload: e.payload }));
  }
}

// Heartbeat: close dead sockets.
setInterval(() => {
  for (const c of clients.values()) {
    if (!c.alive) { c.socket.terminate(); clients.delete(c.id); continue; }
    c.alive = false;
    if (c.socket.readyState === c.socket.OPEN) c.socket.send(JSON.stringify({ kind: 'ping', ts: Date.now() }));
  }
}, 30_000);
```

### 4.4 Event log

The `events` table is the sequence, replay, and audit source. Append, then broadcast; output is coalesced.

```ts
export const eventLog = {
  async append(input: {
    projectId?: string; executionId?: string; type: string;
    level?: 'debug'|'info'|'warn'|'error'; payload?: unknown;
  }) {
    const [row] = await db.insert(t.events).values({
      projectId: input.projectId ?? null,
      executionId: input.executionId ?? null,
      type: input.type,
      level: input.level ?? 'info',
      payload: input.payload ?? null,
    }).returning({ id: t.events.id });
    wsHub.broadcast({ kind: 'event', seq: row.id, type: input.type, ts: Date.now(),
      projectId: input.projectId, entityId: input.executionId, payload: input.payload });
    return row.id;
  },
  async maxSeq() {
    const row = await db.select({ max: sql<number>`coalesce(max(${t.events.id}), 0)` })
      .from(t.events).get();
    return Number(row?.max ?? 0);
  },
};
```

```ts
const outputBuffers = new Map<string, { chunks: string[]; projectId: string; timer: NodeJS.Timeout }>();

export function queueOutput(projectId: string, executionId: string, chunk: string) {
  let b = outputBuffers.get(executionId);
  if (!b) {
    b = { chunks: [], projectId, timer: setTimeout(() => flushOutput(executionId), 250) };
    outputBuffers.set(executionId, b);
  }
  b.chunks.push(chunk);
}

async function flushOutput(executionId: string) {
  const b = outputBuffers.get(executionId);
  if (!b) return;
  outputBuffers.delete(executionId);
  const chunk = b.chunks.join('');
  if (chunk) await eventLog.append({
    projectId: b.projectId, executionId, type: 'execution.output', payload: { chunk },
  });
}
```

**Retention:** coalesced output; prune `events` by age (`EVENT_RETENTION_DAYS`, default 14) or per project cap (`MAX_EVENTS_PER_PROJECT`, default 100k) and log files by age/size. Keep the newest state events and the newest execution output.

---

## 5. Execution

### 5.1 Adapter

```ts
export interface AdapterEvent { kind: 'stdout'|'stderr'|'json'|'started'|'finished'; data: unknown; ts: number }
export interface AdapterRunOptions {
  prompt: string; model: string; cwd: string;
  env?: Record<string, string>;
  timeoutMs: number; signal: AbortSignal;
  onEvent: (e: AdapterEvent) => void;
  onSpawn?: (pid: number) => void;
}
export interface AdapterRunResult {
  status: 'completed'|'failed'|'stopped'|'timeout';
  exitCode: number | null; durationMs: number; error?: string;
}
export interface IOpenCodeAdapter {
  run(opts: AdapterRunOptions): Promise<AdapterRunResult>;
  stop(executionId: string): Promise<void>;
}
```

### 5.2 CLI adapter (MVP)

```ts
export function createCliAdapter(bin = process.env.OPENCODE_BIN ?? 'opencode'): IOpenCodeAdapter {
  const running = new Map<string, ReturnType<typeof spawn>>();
  return {
    run(opts) {
      return new Promise((resolve) => {
        const started = Date.now();
        const mode = process.env.PROMPT_MODE ?? 'argv';     // argv | stdin (validated in Phase 0)
        const args = ['run', '--model', opts.model];
        if (mode === 'argv') args.push(opts.prompt);

        const child = spawn(bin, args, {
          cwd: opts.cwd,
          env: childEnv(opts.env),
          stdio: [mode === 'stdin' ? 'pipe' : 'ignore', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
        });
        if (mode === 'stdin') child.stdin?.end(opts.prompt);
        if (child.pid) opts.onSpawn?.(child.pid);

        let killed = false;
        const killTree = (sig: NodeJS.Signals) => {
          try { process.kill(-child.pid!, sig); } catch { child.kill(sig); }
        };
        const timer = setTimeout(() => {
          killed = true; killTree('SIGTERM');
          setTimeout(() => killTree('SIGKILL'), 5000);
        }, opts.timeoutMs);
        const abort = () => { killed = true; killTree('SIGTERM'); };
        opts.signal.addEventListener('abort', abort, { once: true });

        child.stdout?.on('data', (b) => opts.onEvent({ kind: 'stdout', data: b.toString(), ts: Date.now() }));
        child.stderr?.on('data', (b) => opts.onEvent({ kind: 'stderr', data: b.toString(), ts: Date.now() }));

        const finish = (status: AdapterRunResult['status'], code: number | null, error?: string) => {
          clearTimeout(timer);
          opts.signal.removeEventListener('abort', abort);
          running.delete(String(child.pid));
          opts.onEvent({ kind: 'finished', data: { status, code }, ts: Date.now() });
          resolve({ status, exitCode: code, durationMs: Date.now() - started, error });
        };

        child.on('error', (err) => finish('failed', null, err.message));
        child.on('close', (code) => {
          if (opts.signal.aborted) return finish('stopped', code, 'stopped');
          if (killed) return finish('timeout', code, 'timeout');
          finish(code === 0 ? 'completed' : 'failed', code,
            code === 0 ? undefined : `exit ${code}`);
        });
      });
    },
    async stop() { /* abort signal kills the child; HTTP adapter uses this */ },
  };
}

function childEnv(extra?: Record<string, string>) {
  // OpenCode owns its auth/config store under HOME/XDG_*. The factory never
  // forwards provider API keys on the command line or in the child environment.
  const allow = ['PATH','HOME','LANG','LC_ALL','TERM','SHELL','TMPDIR',
                 'XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME','OPENCODE_CONFIG'];
  const env: Record<string, string> = {};
  for (const k of allow) if (process.env[k]) env[k] = process.env[k]!;
  return { ...env, ...(extra ?? {}), CI: '1' };
}
```

Default is a **fresh session** per execution. Context (TODO, progress, commits, verification summary) is rebuilt externally, so session continuation is an optimization, not a dependency.

### 5.3 Execution service

```ts
const active = new Map<string, { abort: AbortController }>();

export const executions = {
  async create(input: {
    projectId: string; taskId: string; modelId: string; providerId: string;
    template: 'continue'|'review'|'maintenance'; baseSha?: string | null;
    reviewOfExecutionId?: string; streamingEnabled?: boolean;
  }) {
    return db.transaction(async (tx) => {
      const id = ulid();
      const [row] = await tx.insert(t.executions).values({
        id, projectId: input.projectId, taskId: input.taskId,
        modelId: input.modelId, providerId: input.providerId,
        template: input.template, baseSha: input.baseSha ?? null,
        reviewOfExecutionId: input.reviewOfExecutionId ?? null,
        streamingEnabled: input.streamingEnabled ?? true,
        status: 'starting',
      }).returning();
      await tx.update(t.projects).set({ currentExecutionId: id })
        .where(eq(t.projects.id, input.projectId));
      await tx.update(t.tasks).set({ currentExecutionId: id, status: 'active' })
        .where(eq(t.tasks.id, input.taskId));
      return row;
    });
  },

  async start(executionId: string) {
    const row = await loadExecution(executionId);
    if (!row) return;
    const project = await loadProject(row.projectId);
    const task = row.taskId ? await loadTask(row.taskId) : null;
    const model = await loadModel(row.modelId);
    if (!project || !model) return executions.fail(executionId, 'missing project or model');

    let prompt: string;
    try { prompt = await prompts.build(project, task, row); }
    catch (err: any) { return executions.fail(executionId, `prompt: ${err.message}`); }

    const adapter = createCliAdapter();
    const abort = new AbortController();
    active.set(executionId, { abort });

    await db.update(t.executions).set({ status: 'running', promptDigest: sha256(prompt) })
      .where(eq(t.executions.id, executionId));
    await eventLog.append({ projectId: row.projectId, executionId,
      type: 'execution.started', payload: { template: row.template, model: model.identifier } });

    const log = await openLogFile(executionId);
    adapter.run({
      prompt, model: model.identifier, cwd: project.repoPath,
      env: project.config.env, timeoutMs: project.config.executionTimeoutMs,
      signal: abort.signal,
      onSpawn: (pid) => db.update(t.executions).set({ pid })
        .where(eq(t.executions.id, executionId)).catch(() => {}),
      onEvent: (ev) => {
        if (ev.kind === 'stdout' || ev.kind === 'stderr') {
          const chunk = String(ev.data);
          void log.write(chunk);
          if (row.streamingEnabled && project.config.streamingEnabled) {
            queueOutput(row.projectId, executionId, chunk);
          }
        }
      },
    }).then(async (result) => {
      const status = result.status === 'completed' ? 'completed'
        : result.status === 'stopped' ? 'stopped'
        : result.status === 'timeout' ? 'crashed' : 'failed';
      const headSha = await git.headSha(project.repoPath).catch(() => null);
      await db.update(t.executions).set({
        status, exitCode: result.exitCode, error: result.error ?? null,
        headSha, endedAt: new Date(), durationMs: result.durationMs, outputRef: log.path,
      }).where(eq(t.executions.id, executionId));
      await log.close();
      active.delete(executionId);
      await selector.releaseForExecution(executionId);
      if (status === 'failed' || status === 'crashed') {
        await selector.reportFailure(row.modelId, result.error ?? 'execution failed');
      }
      await eventLog.append({ projectId: row.projectId, executionId,
        type: 'execution.finished', payload: { status, exitCode: result.exitCode } });
      reconciler.kick();
    }).catch(async (err: any) => {
      await executions.fail(executionId, err.message);
    });
  },

  async fail(executionId: string, message: string) {
    await db.update(t.executions).set({
      status: 'failed', error: message, endedAt: new Date(),
    }).where(eq(t.executions.id, executionId));
    active.delete(executionId);
    await selector.releaseForExecution(executionId);
    const exec = await loadExecution(executionId);
    if (exec) {
      await eventLog.append({ projectId: exec.projectId, executionId,
        type: 'execution.finished', payload: { status: 'failed', error: message } });
    }
    reconciler.kick();
  },

  async stop(executionId: string, reason: string) {
    active.get(executionId)?.abort.abort(reason);
    await db.update(t.executions).set({ status: 'stopped', error: reason, endedAt: new Date() })
      .where(eq(t.executions.id, executionId));
    active.delete(executionId);
    await selector.releaseForExecution(executionId);
    reconciler.kick();
  },
};
```

`start` is guarded end-to-end: prompt/build/spawn failures mark the execution failed, release the slot, and emit `execution.finished`.

---

## 6. Models and Providers

### 6.1 Selection, concurrency, failover

```ts
export const selector = {
  async select(project: Project) {
    const rows = await db.select().from(t.models)
      .innerJoin(t.providers, eq(t.models.providerId, t.providers.id))
      .where(and(
        eq(t.models.enabled, true),
        notInArray(t.models.availability, ['unavailable','cooldown']),
        notInArray(t.providers.health, ['down']),
        lt(t.providers.currentConcurrency, t.providers.maxConcurrency),
        or(isNull(t.models.cooldownUntil), lt(t.models.cooldownUntil, new Date())),
      )).orderBy(asc(t.models.priority));

    const prefs = project.config.modelPreferences ?? [];
    const ordered = rows.sort((a, b) => {
      const ai = prefs.indexOf(a.models.identifier);
      const bi = prefs.indexOf(b.models.identifier);
      if (ai !== -1 || bi !== -1) return (ai === -1 ? 1e9 : ai) - (bi === -1 ? 1e9 : bi);
      return a.models.priority - b.models.priority;
    });

    for (const row of ordered) {
      const reserved = await db.update(t.providers)
        .set({ currentConcurrency: sql`${t.providers.currentConcurrency} + 1` })
        .where(and(eq(t.providers.id, row.providers.id),
          lt(t.providers.currentConcurrency, t.providers.maxConcurrency)))
        .returning({ id: t.providers.id });
      if (reserved.length === 1) {
        return { modelId: row.models.id, providerId: row.providers.id };
      }
    }
    return null;
  },

  async releaseForExecution(executionId?: string | null) {
    if (!executionId) return;
    const released = await db.update(t.executions).set({ slotReleased: true })
      .where(and(eq(t.executions.id, executionId), eq(t.executions.slotReleased, false)))
      .returning({ providerId: t.executions.providerId });
    if (released.length !== 1) return;
    await db.update(t.providers)
      .set({ currentConcurrency: sql`max(0, ${t.providers.currentConcurrency} - 1)` })
      .where(eq(t.providers.id, released[0].providerId));
  },

  async releaseReservation(providerId: string) {
    await db.update(t.providers)
      .set({ currentConcurrency: sql`max(0, ${t.providers.currentConcurrency} - 1)` })
      .where(eq(t.providers.id, providerId));
  },

  async reportFailure(modelId: string, error: string) {
    const kind = classifyError(error);
    if (kind === 'coding') return;                        // never penalize coding errors
    const cooldown = kind === 'rate_limit' ? 5 * 60_000
      : kind === 'network' ? 2 * 60_000 : 10 * 60_000;
    await db.update(t.models).set({
      availability: kind === 'rate_limit' || kind === 'network' ? 'degraded' : 'unavailable',
      cooldownUntil: new Date(Date.now() + cooldown),
      meta: sql`json_set(coalesce(${t.models.meta}, '{}'), '$.lastFailure', ${new Date().toISOString()})`,
    }).where(eq(t.models.id, modelId));
    const model = await db.select({ providerId: t.models.providerId }).from(t.models)
      .where(eq(t.models.id, modelId)).get();
    if (model) {
      await db.update(t.providers)
        .set({ health: kind === 'provider_outage' ? 'down' : 'degraded' })
        .where(eq(t.providers.id, model.providerId));
    }
  },
};

export function classifyError(message: string):
  'auth'|'rate_limit'|'provider_outage'|'model_unavailable'|'network'|'coding' {
  const m = message.toLowerCase();
  if (/401|403|unauthor|authenticat|api key/.test(m)) return 'auth';
  if (/429|rate.?limit|quota|too many/.test(m)) return 'rate_limit';
  if (/404|model.*(not found|unavailable|unknown)/.test(m)) return 'model_unavailable';
  if (/econnrefused|enotfound|etimedout|eai_again|network|socket hang up|timed? ?out/.test(m))
    return 'network';
  if (/\b5\d\d\b|bad gateway|service unavailable|overloaded/.test(m)) return 'provider_outage';
  return 'coding';
}
```

**Startup reconciliation:** recompute provider concurrency from `starting`/`running` executions; this repairs any drift and makes releases idempotent.

**Discovery:** manual/seed catalog is the MVP. `POST /models/discover` best-effort later; manual entries are never deleted. `providers.config` stores no secrets (OpenCode owns auth).

---

## 7. Verification

### 7.1 Detection

Suites are argv arrays, never shell strings.

```ts
interface Suite {
  name: string; tool: string;
  type: 'test'|'build'|'lint'|'typecheck';
  command: string; args: string[];
  filePatterns: string[]; timeoutMs: number;
}
```

- TypeScript: `package.json` → pnpm/yarn/npm; `vitest` (`pm exec vitest run`), `jest`, `playwright`, `tsc --noEmit`, `eslint .`, `build` script.
- Python: `pyproject.toml`/`requirements.txt`; `.venv/bin/python` when present, else `poetry run`/`uv run`/`python`; `pytest -q`, `ruff check .`, `mypy .`, `python -m build`.
- Config files (`vitest.config.*`, `pytest.ini`, `conftest.py`, `eslint.config.*`, `tsconfig.json`, `ruff.toml`, lockfiles) are always in `filePatterns`.
- No suites → `skipped`, never `failed`.

### 7.2 Input hash and reuse (no cache table)

```ts
export function inputHash(repoPath: string, suite: Suite, baseSha: string | null): string {
  const h = createHash('sha256');
  h.update(baseSha ?? 'no-base');
  h.update(git.run(repoPath, ['diff']).slice(0, 5_000_000));
  h.update(git.run(repoPath, ['diff', '--cached']).slice(0, 5_000_000));
  for (const f of git.untrackedFiles(repoPath).sort()) {
    h.update(f);
    h.update(readFileSync(join(repoPath, f)).slice(0, 1_000_000));
  }
  for (const f of suite.filePatterns.filter(p => !p.includes('*')).sort()) {
    const full = join(repoPath, f);
    h.update(f);
    if (existsSync(full)) h.update(readFileSync(full));
  }
  return h.digest('hex');
}
```

`verification.begin` computes the hash for all detected suites, then:

- Looks up `verification_runs` for the same `projectId` and `inputHash` with status `passed|failed|partial`, within `VERIFICATION_REUSE_DAYS` (default 30). A hit **reuses** the run (no spawn), emits `verification.reused`, and returns it.
- Otherwise creates a `verification_runs` row (`running`), launches `run()` detached, returns it.

A passing result cannot be reused after a relevant edit because the hash includes file content. `POST /verification/run { force: true }` bypasses reuse.

### 7.3 Runner and summary

- Spawn each suite with a timeout; kill the process group on timeout. Run two at a time.
- Store per-suite pass/fail/skip/duration in `verification_runs.summary.suites`; set status `passed|failed|partial|skipped|error`.
- `error` = could not execute (spawn error/timeout/missing tool), distinct from test `failed`.
- Emit `verification.finished`, update task `meta.verification`, kick the reconciler.
- `summary(projectId)` returns a compact prompt block: last verified commit, per-suite PASS/FAIL/SKIP, stale suites (using `picomatch` against `git diff --name-only` since the last run), and outstanding failures.
- `requiredSatisfied` requires each configured `verificationRequiredSuites` to have a passing result; an empty list means "no suite may have failed". A missing required suite → `verification_unavailable`.

---

## 8. Git, Completion, Review

### 8.1 Commit association

- Record `executions.baseSha` at start; on completion read `headSha` and `git rev-list baseSha..headSha`; store SHAs in `tasks.meta.commits` and `executions.meta.commits`.
- If `headSha === baseSha`, check `git status --porcelain`; record a warning on the execution.
- If `baseSha` is not an ancestor (rebase), fall back to `git log --since=<startedAt>` and record the ambiguity.
- Policies:
  - `opencode_managed` (default): verify a commit exists; if the TODO is complete but no commit exists, create a `commit_missing` intervention. Never auto-commit.
  - `factory_managed`: require a clean tree **before** execution; after verification, stage and commit with `factory: complete <path>`. Dirty at start → intervention.
  - `human_approval`: create an intervention and block.
- Never amend, reset, or force-push. All git commands use `spawn` with argv arrays.

### 8.2 Completion detection

Signals in priority order:

1. Explicit marker in the TODO: `<!-- factory:status: complete -->`, `factory:\s*status:\s*complete`, or `**DONE**` on the task line.
2. Checkbox heuristic: no `- [ ]` and at least one `- [x]` or `**DONE**`.
3. Missing TODO → `blocked` (`todo_missing`), never complete.
4. Otherwise incomplete. Ambiguity never auto-completes; at `maxContinuations` the task blocks.

### 8.3 Review (optional, minimal)

- MVP policies: `disabled` or `always`. Other policies deferred.
- `review.begin`: set `tasks.meta.review = { outcome:'pending', cycle: reviewCount+1 }`; create a review execution (`template:'review'`, `reviewOfExecutionId`).
- On review execution finish, parse `STATUS: approved|changes_requested`; update `tasks.meta.review`.
- `changes_requested` feeds `feedback` into the next continue prompt, increments `reviewCount`, and at `maxReviews` blocks.
- Review execution failure → `tasks.meta.review.outcome='error'`; block + intervention.
- The review prompt is a built-in; no separate table.

---

## 9. API and Dashboard

### 9.1 REST (minimal) — DEFERRED; WS-ONLY SHIPPED

```
GET    /api/v1/health
GET    /api/v1/snapshot
GET    /api/v1/projects
POST   /api/v1/projects
GET    /api/v1/projects/:id
PATCH  /api/v1/projects/:id
DELETE /api/v1/projects/:id
POST   /api/v1/projects/:id/inspect

GET    /api/v1/projects/:id/tasks
POST   /api/v1/projects/:id/tasks
PATCH  /api/v1/tasks/:id
POST   /api/v1/tasks/:id/retry
POST   /api/v1/tasks/:id/skip
POST   /api/v1/tasks/reorder

GET    /api/v1/executions
GET    /api/v1/executions/:id
GET    /api/v1/executions/:id/events?after=
GET    /api/v1/executions/:id/output
POST   /api/v1/executions/:id/stop

GET    /api/v1/models
POST   /api/v1/models
PATCH  /api/v1/models/:id
DELETE /api/v1/models/:id
POST   /api/v1/models/discover
GET    /api/v1/providers

GET    /api/v1/projects/:id/verification
POST   /api/v1/projects/:id/verification/run
GET    /api/v1/verification/:id

GET    /api/v1/interventions
POST   /api/v1/interventions/:id/resolve

GET    /api/v1/maintenance
POST   /api/v1/maintenance
PATCH  /api/v1/maintenance/:id

GET    /api/v1/projects/:id/commits      # git log, read-only
```

Controls (`start`, `pause`, `resume`, `stopExecution`, `retry`, `skip`, `resolve`) are available over WS; REST duplicates are optional. CRUD and history stay REST.

The REST surface below was removed after the first run. It remains as a possible external-ops interface, not part of the running app. The equivalent snapshot is delivered in `hello`/`snapshot` messages.

`GET /api/v1/snapshot` (sync better-sqlite3 reads, atomic with event capture):

```ts
{
  seq: number,                        // max events.id at capture
  system: { running: boolean; paused: boolean },
  projects: Project[],
  tasksByProject: Record<string, Task[]>,
  executions: Execution[],            // recent + active
  latestVerificationByProject: Record<string, VerificationRun>,
  models: Model[],
  providers: Provider[],
  interventions: Intervention[]
}
```

### 9.2 Dashboard — 3 hash routes + tabs

- `#/` Overview: totals, provider/model availability, inline repository registration, interventions.
- `#/projects/:id` Project: Queue, Executions (live output), Commits, Verification. Controls: start/pause/resume/stop, retry/skip/reorder, resolve interventions.
- `#/models` Models: providers/models, enable/priority, manual add/delete.

Implemented with React 18, Vite, and Zustand. No TanStack Query, no HTTP client.

Data flow:

1. Open `/ws`; send `hello { lastSeq }`.
2. Server replies `hello { protocol: 2, snapshot }`; seed the store and set `lastSeq = snapshot.seq`.
3. `execution.output` appends to the live buffer. Other events trigger a coalesced `snapshot.get`.
4. For live output, `subscribe { executionId }`; on switch, `unsubscribe`.
5. A sequence gap triggers `snapshot.get`; a `snapshot` message replaces state and advances `lastSeq`.
6. Mutations send `{ kind:'request', id, method, params }` and await `response`; errors render inline.
7. After every mutation, request `snapshot.get` once for immediate UI consistency.

```ts
function applyEvent(message: WsServerMessage & { kind: 'event' }) {
  if (message.seq <= lastSeq) return;
  if (message.seq !== lastSeq + 1) return scheduleSnapshot();
  lastSeq = message.seq;
  if (message.type === 'execution.output') {
    live.append(message.entityId!, (message.payload as { chunk?: string }).chunk ?? '');
  } else {
    scheduleSnapshot();
  }
}
```
### 9.3 Legacy dashboard

`dashboard/` is a 3D portfolio viz with a different domain. v3 retires its operational role:

1. Build the new dashboard; add `pnpm factory` alongside the existing `npm start`.
2. Switch `npm start` to the factory in one commit; document the one-line revert.
3. `git mv dashboard archive/dashboard-3d/` (history preserved) and record it in `STRATEGY.md`.
4. Keep `web/` untouched.
5. Optional later: a read-only Portfolio page from the legacy filesystem JSON.

---

## 10. Recovery, Security, Retention

### 10.1 Recovery

1. Validate env (Zod), open DB, WAL, FKs, migrations.
2. `recover()`:
   - For executions `starting|running`, kill an orphan `pid` (SIGTERM, then SIGKILL after 5 s), mark `crashed`.
   - Reset projects in transient states to `idle`, clearing current IDs.
   - Mark pending reviews/verification runs with no live process as `error`.
   - Reset transient tasks to `pending`/`failed`.
   - Recompute provider concurrency from active executions.
3. Signal handlers (`SIGINT`/`SIGTERM`): stop the reconciler, abort active executions, mark `crashed`, release slots, close DB.
4. Start HTTP/WS, reconciler, maintenance scheduler.

### 10.2 Security

- Bind `0.0.0.0` for development so another host can reach it. There is no token or auth. Trusted networks only; add auth before wider exposure.
- Child env allowlist (`PATH`, `HOME`, `LANG`, `TERM`, `SHELL`, `TMPDIR`, XDG, `OPENCODE_CONFIG`). No provider keys forwarded; OpenCode owns auth.
- Project `config.env` rejects secret-like keys; logs redact `*_API_KEY`, `*_TOKEN`, `*_SECRET`, `Authorization:`.
- `providers.config`/`meta` scrubbed of secrets; DB stores none.
- Process timeouts, process-group kill, output/log caps, WS message size limit (1 MB) and backpressure (drop output above 2 MB, close above 8 MB).
- Destructive git disabled unless explicitly configured; `factory_managed` requires a clean tree and completion marker.

### 10.3 Retention

- Output coalesced (≤1 event per 250 ms per execution).
- `events` pruned by age (`14 d`) or per-project cap (`100k`); newest state events and newest execution output retained.
- Log files pruned by age (`14 d`) or per-project size (`2 GB`).
- Cleanup runs daily in the maintenance scheduler.

---

## 11. Testing — behavior first, not implementation detail

The UI is under active development. Tests must not lock down markup, CSS, copy, or component internals. Test the **stable contract**: orchestration state, queue advancement, failover, verification reuse, recovery, and the WS protocol.

### 11.1 Principles

- **Test behavior, not structure.** Assert outcomes (state, counts, one active execution, slot released) rather than exact strings, DOM, or call order.
- **Prefer integration over unit.** A temp SQLite DB + fake adapter exercises the real reconciler and services. Pure unit tests only for pure functions (transition table, classifier, hash, marker parser).
- **Few, high-value tests.** Target ~10–15 integration + ~5–8 unit tests for the MVP, not exhaustive coverage.
- **No snapshot tests** of UI or HTML. No CSS/layout assertions. No exact log text.
- **Stable selectors only.** When UI tests exist, use accessible roles/labels or `data-testid` for critical controls, never CSS classes or copy that may change.
- **No timing races.** Use the fake adapter and a `waitFor` helper with a generous timeout (e.g., 5 s). Do not assert wall-clock durations.
- **Opt-in UI tests.** Mark them `describe.skipIf(!process.env.UI_TESTS)`; they stay skipped during active UI work.

### 11.2 What to test

| Layer | Tests | Why it is stable |
|-------|-------|------------------|
| State machine | Table completeness; invalid transitions rejected; one active execution per project | Pure logic; independent of UI |
| Queue | todo before maintenance; paused/completed skipped; reorder | Business rule |
| Completion | explicit marker, `**DONE**`, unchecked boxes, missing TODO → blocked | Contract with TODO files |
| Model selector | reserve under max concurrency; release idempotent; failover on provider outage; coding error does not penalize | Core reliability |
| Verification | detect TS/Python suites; content hash changes on edit; reuse on identical inputs; `error` ≠ `failed` | Core efficiency |
| Recovery | restart marks running executions crashed; no duplicate start; concurrency recomputed | Core resilience |
| WS | hello/replay order; subscribe filter; command reply; gap → resync; output drop under backpressure | Protocol contract |
| API | snapshot shape; project/task CRUD; validation errors | Contract, not UI |
| UI smoke (opt-in) | overview loads; start/pause changes state; intervention resolves | 3 tests, roles/labels only |

### 11.3 What not to test

- Exact React component tree, class names, CSS, or layout.
- Marketing copy, labels, icons, or ordering of unrelated list items.
- Exact log lines or full OpenCode output.
- Millisecond timings, retry counts tied to wall clock, or scheduler tick cadence.
- Third-party UI library internals.

### 11.4 Test harness

- `tests/integration/*.test.ts` with a temp DB per file (`mkdtemp`), migrations, and a `FakeAdapter` that emits scripted events.
- `tests/unit/*.test.ts` for pure functions.
- `tests/ui/*.test.tsx` opt-in (`UI_TESTS=1`), Testing Library, roles/labels, no snapshots.
- `waitForState(projectId, state)` and `waitFor(predicate)` poll the DB with a 5 s timeout.
- Manual: `pnpm factory`, scratch repo, two TODOs, watch the dashboard. This is the primary acceptance signal while the UI is in flux.

### 11.5 Test budget

- MVP: ~15 integration + ~8 unit + 3 opt-in UI smoke tests.
- Add tests only when a bug escapes or a contract is at risk. Do not grow the suite for coverage's own sake.

---

## 12. Milestones (5, vertical slice first)

### A — Walking skeleton (week 1) — DONE (2026-12-13)

- 10-table schema, migrations, shared types.
- Project registration/inspection + task queue.
- Reconciler with idle→selecting→preparing→executing→checking→advancing.
- CLI adapter, continue prompt, completion marker, commit association.
- `events` table + WS hub: hello/replay, subscribe, live output, basic commands.
- Minimal dashboard: Overview + Project (queue, state, live output).
- **Acceptance:** scenario A on a scratch repo; dashboard shows the queue advance.

### B — Reliability (week 2) — COMPLETE (2026-12-13)

- Providers/models, selector, concurrency, classification, failover.
- Restart recovery, orphan PID cleanup, signals, retry/block, interventions.
- WS command surface: start/pause/resume/stop, retry/skip, resolve, system controls.
- **Acceptance:** scenario C (failover during an active execution) and scenario E (restart recovery). Covered by `tests/reliability.test.ts`; the full overnight wall-clock run remains under E.

### C — Verification (week 3) — COMPLETE (2026-12-13)

- TS/Python detector, async runner, input hash, reuse via `verification_runs`, summary, gate.
- Dashboard Verification tab.
- **Acceptance:** scenario D (TS + Python fixtures). Detection covers both; runner and gate are covered with Node fixtures.

### D — Review, git policies, maintenance (week 4) — COMPLETE (2026-12-13)

- Review execution + feedback + caps; `tasks.meta.review`.
- `opencode_managed` default, `factory_managed` clean-tree, `human_approval`.
- `on_idle` maintenance; implementation priority.
- **Acceptance:** scenario B (review changes → feedback → approval) and scenario F (maintenance starts, implementation wins). Covered by `tests/review-maintenance.test.ts`.

### E — Hardening and dashboard completion (week 5) — COMPLETE (2026-12-13)

- Retention, security, audit via events, all tabs/controls, overnight simulation.
- **Acceptance:** scenario G + all scenarios.
- Shipped: retention prune (age + per-project cap), WS backpressure tests, settings tab, model discovery, token auth, audit via events, accelerated overnight simulation.
- Optional: a multi-hour wall-clock run outside the dev watchdog.

Each milestone ends with a runnable `pnpm factory`, green `pnpm factory:test`, and a commit.

**Acceptance is functional, not pixel-level:** verify state transitions, queue advancement, failover, verification reuse, and recovery through the API/DB/WS. UI checks are manual or opt-in smoke tests; do not encode layout or copy into acceptance.

---

## 13. Risks

| Risk | Mitigation |
|------|------------|
| OpenCode CLI flags differ | Phase 0 probe; `PROMPT_MODE`; fresh sessions; CLI is default |
| Long executions hit a process watchdog | Signals mark crashed, release slots, recovery resumes; test overnight outside the dev watchdog |
| Model slot leaks | `slotReleased` guard + terminal-path release + startup recomputation |
| False completion | Explicit marker primary; ambiguity never completes; continuation cap → block |
| Verification flakiness | Content hash; reuse only on identical inputs; `force` rerun; `error` ≠ `failed` |
| WS event gaps/backlog | DB `seq` + replay + `resync`; snapshot is authoritative |
| Slow WS clients | Coalesced output; drop output above 2 MB; close above 8 MB |
| SQLite contention | WAL, `busy_timeout`, small transactions, batched events |
| JSON schema drift | `v` in JSON, additive migrations, generated columns for hot fields |
| Legacy dashboard removal | Single reversible `npm start` commit; `git mv` preserves history |

---

## 14. Immediate Next Steps

1. [x] Create `factory/` with pnpm workspaces; add `@factory/shared`.
2. [x] Implement the 10-table schema, migration, and seed (`settings.schemaVersion=3`, `features`).
3. [x] Implement `eventLog`, WS hub/handler, and the snapshot endpoint.
4. [x] Implement registration/inspection and task CRUD.
5. [x] Implement the transition table, reconciler, and `idle/selecting/preparing/executing/checking/advancing`.
6. [x] Wire the CLI adapter and continue prompt; pass scenario A.
7. [x] Add the minimal dashboard (snapshot + WS) and verify interactivity.
8. [x] B: failover test, duplicate-start guard, restart recovery, pause transitions.
9. [x] C: verification hash, async runner, reuse, gate, summary, Verification tab.
10. [x] D: review feedback/caps, `on_idle` maintenance, implementation priority, factory-managed commit after verification.
11. [x] E: retention prune, WS drop/close tests, settings tab, model discovery.
12. [x] E: optional `FACTORY_TOKEN` auth and accelerated overnight simulation.
13. [x] Register the 6 active portfolio projects and remove the dashboard registration form.
14. [x] Safety gate: start paused, preflight, single execution, clean-tree/branch guards, destructive git shim, `SECURITY.md`.
15. [x] Manual queue: empty at start, add/remove/reorder tasks from detected TODO candidates.
16. [x] Model queue: reorder, add, remove, global priority; selector follows it.
17. [x] Optional: bulk task add, project unregister UI, activity search, and database backups.
18. [x] Optional: provider add/edit/remove UI and log-file pruning.
19. [x] Optional: `human_approval` commit approval gate.
20. [x] Optional: isolation preflight, container recipe, and wall-clock soak runner.
21. [x] Optional: host-managed egress allowlist proxy, preflight gate, and container wiring.
22. [x] Workflow revision: unified queue order, prompt jobs (run/repeat/plan/model), workflow prompt editor with preview.
23. [ ] Optional: multi-hour provider-backed soak validation (only on operator request).

**A–E status:** complete. 62 tests pass. 6 portfolio projects registered on `factory` branches with empty queues. The system starts paused; unattended runs still need an internal network and host firewall behind the allowlist proxy.

Start:

```bash
cd /home/me/bizagent
mkdir -p factory/apps/backend factory/apps/dashboard factory/packages/shared
cd factory && pnpm init
# add workspaces and dependencies, then implement Phase A
```
