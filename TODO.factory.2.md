<!-- factory:schema: 2 -->
<!-- factory:progress: 100% -->

# Factory2 — Optional Work Plan (v2)

**Base:** commit `5298265` — `factory2` green (45/45 tests, 29 integration + 16 unit; typecheck clean).
**Audience:** fresh OpenCode session in `/home/me/bizagent`.
**Goal:** hold all remaining optional work from `TODO.factory.1.md` as scoped, verifiable packages. Nothing here is required for the core loop (`queue plan/prompt → run opencode → stream → repeat`); the loop is complete and v1 is closed.
**Status (2026-12-19):** **complete — all six packages (P1–P6) done.** `factory2` green at 60 tests (35 integration + 25 unit), typecheck clean, `node bin/verify.js` 0 errors / 6 warnings. P1 closed the restart safety gap, P2 fixed context-window fallback accuracy, P3 added the opt-in delta prompt, P4 bounded history, P5 added advisory preflight diagnostics, and P6 measured output traffic (gate not met; no coalescer built). See the completion log at the end.

---

## 1. Baseline check (run first; must stay true after every package)

```bash
cd /home/me/bizagent/factory2
npm run typecheck          # clean
npx vitest run              # 60/60 (35 integration + 25 unit), ~24 s
cd /home/me/bizagent && node bin/verify.js   # 0 errors, 6 orphan warnings
```

Current state reference:

- `packages/core/src/` — `runner.ts` (queue, run lifecycle, plan loop, recovery), `adapter.ts` (spawn, chunk-safe line split, timeouts), `store.ts` (schema, rows, events), `plan.ts` (progress + checkboxes), `models.ts` (context lookup + cache, classification), `prompt.ts` (delta prompt), `retention.ts` (history pruning), `bytes.ts`, `process.ts`, `preflight.ts`, `git.ts`, `presets.ts`, `config.ts`.
- `apps/backend/src/` — `main.ts` (Fastify, WS, lock, preflight), `handlers.ts`, `runner.ts`, `db.ts`.
- `apps/dashboard/app.js` — 2097 lines; live output, plan context, context meter.
- Tests: `tests/factory.test.ts` (fake-opencode integration), `tests/unit.test.ts`.

---

## 2. Guardrails (unchanged from v1; keep them)

- After every package: `npm run typecheck` clean, `npx vitest run` green plus the package's new tests.
- One logical change per commit (`factory2: P<n> — <scope>`), then a docs commit updating checkbox + progress here.
- Prompt tasks: the last arg to `opencode run` is **exactly** `task.prompt`. The default continuation prompt stays **exactly** `continue` unless the package explicitly changes and tests the mode.
- Keep `plan.progressMissing` when there is no report, marker, or checkbox data.
- Keep `opencode api GET /api/model` out of `FAKE_LOG`; update handlers in **all three** fake copies (`tests/factory.test.ts` `FAKE`, `test-manual.mjs`, `lab/fake-opencode.mjs`).
- Add no DB columns/config/tables unless code or the dashboard reads them; prefer additive event payloads.
- No new UI churn unless a package names the exact element.
- Port one archived module at a time; run the integration suite after each (see `factory-archive/README.md` Adoption Attempt Log for why bulk ports fail).

---

## 3. Packages (execution order)

### P1 — Never rerun a run whose agent may still be alive (recovery safety)

**Defect:** `healOnStartup` marks stale running runs failed and emits `run.recoverySkipped` with `not-agent` / `survived`, then turns every stale `running` task back to `pending` and re-enqueues all pending tasks. When the recorded pid does **not** look like the agent (`not-agent`, e.g. pid reused) or survived the kill (`survived`), the re-enqueued task can launch a second agent into the same worktree while the old one may still be running. The archive blocked the lane for a human in this case (`factory-archive/system/recovery.ts`, `stranded` handling).

**Repro:** with the server stopped (or on a fresh DB), insert a `running` run whose `pid` is a live non-agent process (spawn `sleep 60`) and a task in `running`; start the server → today the task is re-enqueued and a new run starts next to the unknown pid.

- [x] **P1.1** Track per-run recovery outcome in `healOnStartup`. When the outcome is `not-agent` or `survived`, do **not** flip that run's task to `pending`: mark it `failed` with a clear error (e.g. `recovered after restart: recorded pid is not the agent` / `previous agent still running`), and record the outcome in `run.recoverySkipped` payload (already emitted). `dead` and `no-pid` keep today's re-enqueue behavior. `killed` keeps today's re-enqueue behavior.
- [x] **P1.2** Tests: unit for the decision helper (`shouldReenqueue(outcome)`: `dead`/`killed`/`no-pid` → true, `not-agent`/`survived` → false). Integration: prepare a separate DB/port, seed a `running` task and run whose `pid` is a live non-agent child (spawn `sleep 60`), start a second server instance (`DB_PATH` pointing at that file, like the existing second-backend test), then assert over WS that the task is `failed`, no new run row appears for it, and a normally stale task still re-runs. Kill the second server and the dummy child at the end.
- [x] **P1.3** Document the behavior in `factory2/README.md` recovery notes.

**Acceptance:** green; both new tests pass; the stranded task is not auto-re-run; no regression in `run.recoverySkipped` events or the orphan project test.

---

### P2 — Context-window fallback from the OpenCode models cache (gauge + threshold accuracy)

**Defect:** `lookupContextWindow` only asks `opencode api GET /api/model?providerID=...`. On builds without that subcommand the probe fails, W5.1 caches `null`, and `contextWindowFor` returns the 1,000,000 fallback. Consequences: the `fresh` threshold (30% = 300k) practically never fires, and the dashboard meter shows ~1% against a fabricated window. The archive read `~/.cache/opencode/models.json` (provider → models → `limit.context`), cached by path + mtime (`factory-archive/sessions/service.ts:90-145`).

- [x] **P2.1** Add `lookupContextWindowFromCache(model, cachePath?)` in `models.ts`: read `FACTORY_MODELS_DEV_CACHE` or `$XDG_CACHE_HOME/opencode/models.json` (default `~/.cache/opencode/models.json`); parse tolerantly (missing file, bad JSON, missing fields → `null`); cache by path + mtime.
- [x] **P2.2** Source order in `lookupContextWindow`: CLI `api` probe → models cache → `null` (caller falls back to `config.contextWindowTokens`). Cache the resolved window per model as today. Log the fallback warning once, and add an additive field `contextWindowSource: 'api' | 'cache' | 'fallback'` to the `run.done`/`plan.continue` payloads (and `system.preflight` models detail if useful). No schema change.
- [x] **P2.3** Dashboard: never paint a percentage against the fallback when the window source is `fallback` — show absolute tokens only; keep the meter unchanged when a real window is known. (`apps/dashboard/app.js` `paintMeter`/`setContext`; the `context` WS message gains an optional `source`.)
- [x] **P2.4** Tests: unit — temp cache file parsed, malformed/missing yields `null`, mtime change re-reads, provider/model key match. Integration — keep the existing API path asserting the fake's `10000` window with source `api`; point `FACTORY_MODELS_DEV_CACHE` at a temp file in the harness, add a `cacheprov/model` → `20000` entry, and make the fake's `api` handler exit non-zero for `providerID=cacheprov` (still never logged); set the project model to `cacheprov/model` for one prompt and assert `plan.continue`/`run.done` carry `contextWindowSource: 'cache'` and the window is `20000`.

**Acceptance:** green; new unit + integration tests pass; api path unchanged; cache path resolves the window; fallback is labelled, not shown as a percent.

---

### P3 — Delta continuation prompt for plan loops (opt-in)

**Need:** the plan loop continues with the literal `continue` in the same session. That is correct for context reuse, but after long runs the continuation only knows the old context; a short delta restating the plan path, next unchecked item, remaining count, branch, and dirty state keeps the loop on track. The archive had this template (`factory-archive/prompts/build.ts` `DELTA`). Keep it **opt-in** so the default `continue` contract and tests stay unchanged.

- [x] **P3.1** Add `packages/core/src/prompt.ts` with pure `buildContinuePrompt(facts)`. It includes only known facts (plan path, next item text, remaining count, branch, dirty summary); unknown facts are omitted — never emit placeholders or `undefined`. It ends with `PROGRESS_REPORT_RULE`. Keep it short (no per-run prompt building in an async pre-run step; build it synchronously inside `maybeContinue`).
- [x] **P3.2** Config `continueMode: 'plain' | 'delta'` (`FACTORY_CONTINUE_MODE`, default `plain`). In `maybeContinue`, use `continue` (or `config.continuePrompt`) for `plain`; for `delta`, use `buildContinuePrompt` when facts exist, otherwise fall back to `continue`. Prompt tasks and the `sourcePrompt` fresh fallback are untouched.
- [x] **P3.3** Tests: unit — builder includes next item/remaining/branch when known, omits missing facts, no unresolved tokens, includes the progress rule; integration — a second server instance (separate DB/port, `FACTORY_CONTINUE_MODE=delta`) runs `loop-progress` and asserts the continuation's last arg contains the plan path and next item, differs from `continue`, and the task completes; default suite still asserts `continue`.
- [x] **P3.4** README: document the mode and the invariants (prompt text exact; mode default plain).

**Acceptance:** green; default mode unchanged; delta mode passes end-to-end and every generated prompt contains no unresolved tokens.

---

### P4 — Retention for runs, output, and events (database growth)

**Need:** events are capped globally at 2000 at insert; `runs` and their `output` are never pruned (only cascaded on project/task delete), and `run.list` returns every run for a task. The archive pruned events by age and per-project cap, and logs by age (`factory-archive/system/retention.ts`). Keep the policy simple and non-destructive.

- [x] **P4.1** Add `packages/core/src/retention.ts`: pure `selectRunsToPrune(runs, now, policy)` (keep the newest run of every task; keep runs newer than `runRetentionDays`; keep `running` runs) and `pruneHistory(db, policy, now)` deleting only selected runs and expired events; return counts.
- [x] **P4.2** Config: `runRetentionDays` (default 30; `0` disables) and `runListLimit` (default 100) for `run.list`. Run pruning once at startup after `healOnStartup`, and on an unref'd daily timer; emit `system.retention` with `{runsDeleted, eventsDeleted, kept}`. No schema change.
- [x] **P4.3** Dashboard: `run.list` capped; the run selector shows the newest N and notes when older runs were pruned (if any).
- [x] **P4.4** Tests: unit — policy keeps latest per task, fresh runs, running runs; prunes old non-latest runs; `0` disables. Integration — seed a separate DB file with an old run plus a latest run for the same task and a fresh run, start a second server instance on that file (own port), then assert the old row is gone, the latest and fresh rows survive, `system.retention` is emitted, and `run.list` respects the limit.

**Acceptance:** green; old output rows pruned only per policy; no active or latest-per-task run ever removed.

---

### P5 — Preflight expansion (diagnostics only; never pauses the queue)

**Need:** startup preflight covers git, opencode `--version`, disk free, and enabled models. The archive also checked git repos, disk projection, version floors, and system state. Add only cheap, non-critical checks that help an operator diagnose a broken setup.

- [x] **P5.1** Add checks (all `critical: false`): each project repo exists and is a git repo (`isRepoRoot`; one `repos` check listing bad paths); data directory writable (create + remove a temp file); SQLite `PRAGMA quick_check`; disk projection (warn when free is under 2× the current `MIN_DISK_MB`). Keep `ok` computed from critical checks only.
- [x] **P5.2** Tests: unit — temp dir writable check, missing repo flagged, writable root passes; integration — `system.preflight` payload contains the new check names and the queue still runs a task while a project path is missing (warn, not block).
- [x] **P5.3** README: list the checks and that none of them pause the queue.

**Acceptance:** green; preflight never blocks; existing git/opencode/disk/models/queue assertions pass.

---

### P6 — WS `output` coalescing (measure first; implement only if the gate trips)

**Need:** every `appendOutput` call broadcasts one WS `output` message; the dashboard coalesces rendering per frame and asks no changes. v1 skipped coalescing because no lag was observed. Do not build a coalescer without numbers.

- [x] **P6.1** Measurement: count output messages and bytes per run in the runner and add additive `outputMessages`, `outputBytes` to the `run.done`/`run.failed` payloads. No schema change.
- [x] **P6.2** Gate: implement `OutputCoalescer` (per run: 100 ms window, concat, head+tail cap, flush on run end/stop) **only if** a normal run emits >1000 messages or >1 MB/s sustained for 5 s. If the gate is not met, record the measured numbers in this plan and stop. **Gate not met — no coalescer built; measurements below.**
- [x] **P6.3** If implemented: unit tests for the coalescer (window, cap, flush on end); integration with a fake burst asserting far fewer WS messages while `run.get` output is identical. Update `factory-archive` notes if a similar module is adopted. *(Not applicable — gate not met.)*

**Acceptance:** either gate not met and measurements recorded, or coalescing implemented with tests and identical `run.get` output.

---

## 4. Human decisions (defaults shipped — confirm or override)

All packages shipped with the recommended option. Overrides are config-only
unless noted; no code change is needed to change a default.

- **P3 delta prompt:** shipped opt-in (`FACTORY_CONTINUE_MODE=delta`); default stays `plain`. Promote to default only after a real long plan run loses the thread with `continue`.
- **P4 retention defaults:** shipped 30 days and newest-run-per-task retention; `FACTORY_RUN_RETENTION_DAYS=0` disables. Default kept; override if a longer history is needed.
- **P5 preflight:** shipped local checks only; no OpenCode model/auth network probes. Add those only if a support case needs them.
- **P6 gate:** measured real runs first (see §7.1); no coalescer. Re-measure before building one.

---

## 5. Out of scope (keep dropped unless the human asks)

Review/verification gates, review and maintenance prompt templates, commit association / git policies, orchestration state machine, provider registry/catalog, provider health probes, concurrency slots, interventions, backups, portfolio sync, migrations, auth/egress/security snapshots, log file rotation (no log files in factory2).

---

## 6. Fresh-session protocol

1. Read `factory2/README.md`, `factory-archive/README.md` (Adoption Attempt Log), `TODO.factory.1.md` (closed), and this file.
2. Run the baseline check; confirm 60/60 tests (35 integration + 25 unit), typecheck clean, and `node bin/verify.js` 0 errors.
3. All packages P1–P6 are checked; take only a §7.2 trigger, or stop if none fired.
4. For any new work, follow the same loop: one logical commit per change, run its acceptance, tick the box, bump `<!-- factory:progress: N% -->` (count P1–P6 sub-boxes on a 0–100 scale), and commit the plan.
---

## 7. Completion log (2026-12-19)

All packages committed individually; this plan updated in a final docs commit.

**Fresh-session verification (2026-12-19, after `6b8800a`):**
`npm run typecheck` clean; `npx vitest run` 60/60 passed (24.1 s);
`node bin/verify.js` 0 errors, 6 orphan warnings. No unchecked packages.

| Package | Commit | What shipped |
|---------|--------|--------------|
| P1 | `8d3e29a` | `shouldReenqueue`; `healOnStartup` fails tasks on `not-agent`/`survived` instead of re-queuing; tests + README recovery notes |
| P2 | `c32928a` | `lookupContextWindowFromCache` (path/mtime cache), `resolveContextWindow` API→cache→fallback, `contextWindowSource` on `run.done`/`plan.continue`/`context`; dashboard shows absolute tokens on fallback; tests + README |
| P3 | `e34a601` | `prompt.ts` (`buildContinuePrompt`, `summarizeDirty`), `FACTORY_CONTINUE_MODE=delta` opt-in; default `plain` unchanged; tests + README |
| P4 | `0d7f6ba` | `retention.ts` (`selectRunsToPrune`, `pruneHistory`), startup + daily unref'd prune, `system.retention`, `runListLimit`; tests + README |
| P5 | `11c32d6` | Advisory `repos`, `datadir`, `sqlite`, `disk-projection` preflight checks; tests + README |
| P6 | `68352d5` | Per-run `outputMessages`/`outputBytes` on `run.done`/`run.failed`; measurement test; gate evaluated, no coalescer; README note |

### 7.1 P6 gate measurements

Measured with the runner's own counters over live WS `output` messages in real
`opencode` runs (model `apivolta/deepseek-v4.1-flash-1017`):

| Run | Duration | Messages | Bytes | Rate |
|-----|----------|----------|-------|------|
| Prompt, one-word reply | 4.2 s | 4 | 117 B | ~1 msg/s, 28 B/s |
| Full 5-item toy plan (`TODO1.md`) | 62.6 s | 49 | 8,530 B | 0.8 msg/s, 136 B/s |

Peak traffic is roughly 1 message per second and tens-to-hundreds of bytes per
second — far below the gate (>1,000 messages per run, or >1 MB/s sustained for
5 s). The dashboard already coalesces rendering per frame, so no
`OutputCoalescer` was built.

### 7.2 Remaining work (trigger-based; no planned code work)

None of these are scheduled. Act only when the trigger fires; otherwise this
plan is closed and a new `TODO.factory.3.md` should be drafted only for new
scope.

| Trigger | Action |
|---------|--------|
| WS lag, token-level adapter output, or a run with >1,000 `outputMessages` / >1 MB/s for 5 s | Re-run the P6 gate; if met, build `OutputCoalescer` (100 ms window, head+tail cap, flush on end/stop) with P6.3 tests |
| Audit history must outlive run output | Add `eventRetentionDays` to config/retention (default = `runRetentionDays`) |
| Past-run context needs a source label | Persist `context_window_source` on the run row (currently only live `run.done`/`plan.continue`/`context` carry it) |
| A real long plan loop loses the thread with `continue` | Evaluate promoting `FACTORY_CONTINUE_MODE=delta` to the default |
