# Factory v1 Archive

> **Reference only (TODO13 archive):** the active tool is
> `/home/me/bizagent/autofactory`; root `pnpm factory*` scripts point there.
> This archive is kept for reference and is not the active factory.

Extracted from `factory/` (deleted) for potential future use. Contains production-grade modules for a complex OpenCode orchestration system.

## Contents

### `git/` — Git operations
- `ops.ts` — Core git ops: `changedFiles`, `commitAll`, `executionCommits`, `headSha`, `statusPorcelain`, `currentBranch`, `logSinceSha`, `recentLog`, `isRepoRoot`
- `associate.ts` — Commit association logic with gitPolicy support (`trunk`, `factory_managed`, `opencode_managed`, `human_approval`)
- `shim.ts` — Low-level git command execution

### `prompts/` — Prompt building system
- `build.ts` — Template system with lazy variable evaluation, per-execution-type templates (continue, review, maintenance, verification, synthetic), plan-aware delta prompts
- `render.ts` — Variable substitution with unknown-variable detection
- `seeds.ts` — Built-in prompt templates

### `workitems/` — Plan file parsing
- `parse.ts` — Checkbox parsing, progress markers (`<!-- factory:progress: 42% -->`), feedback extraction (`<!-- factory:feedback: ... -->`), TODO sequence discovery (`TODO.md` → `TODO2.md`)

### `models/` — Model/provider management
- `service.ts` — CRUD for providers/models, OpenCode catalog discovery (`opencode models`), agent listing (`opencode debug agents`), health probing
- `classify.ts` — Error classification (context overflow, auth, rate limit, etc.)
- `selector.ts` — Model selection with cooldown, priority, availability
- `seed.ts` — Env-seeded model presets

### `orchestration/` — State machine orchestration
- `reconciler.ts` — Per-project state machine tick loop (idle → selecting → preparing → executing → checking → reviewing → verifying → committing → advancing)
- `handlers/` — State handlers: `prepare`, `execute`, `check`, `verify`, `commit`, `shared`
- `transitions.ts` — Allowed state transitions matrix
- `completion.ts` — Execution completion logic (review gates, verification, handoff)

### `sessions/` — Lane session management
- `service.ts` — Dispatch resolution (continue/fresh/fork), context gauge, handoff rendering, session adoption, repo-move handling

### `system/` — Production infrastructure
- `recovery.ts` — Startup crash recovery: orphan process detection/kill, execution crash marking, project/turn state reset
- `preflight.ts` — Comprehensive checks: git, opencode version, disk (free + projection), models, egress, repos, auth, security
- `backup.ts` — SQLite backup with rotation (`sqlite.backup()`)
- `retention.ts` — Event/log pruning with per-project caps
- `logger.ts` — Pino logger with rotation
- `egress.ts` — Outbound request proxy
- `instance-lock.ts` — Single-instance enforcement
- `security.ts` — Security snapshot (non-root, capabilities, etc.)
- `process.ts` — Process group management
- `state.ts` — Global system state (paused/running)

### `events/` — Event system
- `log.ts` — Event append with broadcast (seq, type, ts, projectId, payload)
- `coalesce.ts` — Output chunk buffering (250ms windows, 1MB cap, head+tail preservation)
- `query.ts` — Event filtering

### `executions/` — Execution management
- `adapter.ts` — OpenCode CLI spawning, output streaming, token capture
- `service.ts` — Enqueue, stop, list runs
- `repository.ts` — Execution persistence
- `log.ts` — Output file management

### `db/` — Database layer (Drizzle)
- `schema.ts` — Full schema (projects, turns, executions, models, providers, events, verification, maintenance, interventions)
- `queries.ts` — Load/patch helpers
- `migrate.ts` — Migration runner
- `client.ts` — Drizzle client

### `files/` — File utilities
- `files.ts` — `headBytes`, `tailBytes`, `readHead`, `isFile`, `listSequencePlanFiles`, `resolveInRepo`

### `shared/` — Shared types/enums
- Complete type system: Project, Turn, Execution, Provider, Model, VerificationRun, MaintenanceJob, Intervention, EventRecord, Snapshot
- Enums: ProjectState, TurnStatus, TurnKind, ExecStatus, ExecTemplate, DispatchKind, TurnFlavor, Availability, etc.

---

## Integration Notes

These modules assume:
- Drizzle ORM with SQLite (or PostgreSQL)
- `@factory/shared` types package
- Pino logging
- OpenCode CLI in PATH

To adopt in factory2:
1. Port `workitems/parse.ts` → `packages/core/src/plan.ts` (plan file parsing)
2. Port `prompts/build.ts` + `render.ts` → `packages/core/src/prompt.ts` (prompt templates)
3. Port `git/ops.ts` → `packages/core/src/git.ts` (git operations)
4. Port `models/selector.ts` + `classify.ts` → `packages/core/src/selector.ts` (model selection + error classification)
5. Port `sessions/service.ts` → `packages/core/src/sessions.ts` (dispatch resolution, gauge)
6. Port `system/preflight.ts` → `packages/core/src/preflight.ts` (startup checks)
7. Port `events/coalesce.ts` → `packages/core/src/output.ts` (output buffering)
8. Port `orchestration/` → if complex workflows needed later

The factory2 architecture intentionally omits: auth, migrations, portfolio sync, model catalog, complex orchestration, backup/retention/recovery. Adopt selectively.

---

## Adoption Attempt Log (2026-12-18)

Attempted to port `plan.ts` (deriveWork), `prompt.ts` (BUILT_IN template), `git.ts` (robust git ops) and adjust the runner in one pass. **Result: reverted** — 14/19 tests failed. Base state at `081657d` passes 19/19.

### What broke and why

- **Prompt task content dropped.** The archived `buildPrompt` reads `{{task.content}}` from a plan file on disk. In factory2, prompt tasks carry text in `task.prompt`, and the test `queues a prompt task` asserts the last arg sent to opencode equals the task prompt verbatim. The async `buildPrompt` path rendered an empty `{{task.content}}`, so prompt tasks no longer received their text.
- **`lookupContextWindow` calls `opencode api GET /api/model?...`.** Any fake opencode must handle this subcommand and must NOT write it to `FAKE_LOG`, or tests that read the last run args pick up `api` (model) / `/api/model?...` (prompt). Fixed separately in `081657d`.
- **Async prompt building inside `runTask`** added an await outside the run's try/finally; failures there left the queue stuck and tests timed out.

### Safe path for the next session

1. Port **one module at a time**, run `npx vitest run tests/factory.test.ts` after each. Keep `getPromptForTask` as the prompt source for prompt tasks until the template honors `task.prompt`.
2. `plan.ts` (`deriveWork`, `nextSequencePlanFile`, `reportedProgress`, `fileProgress`) is self-contained and has no test-visible side effects beyond `event.list` payloads — port it first.
3. `git.ts` (`recentLog`, `logSinceSha`, `currentBranch`, `branchOf`) — keep `branchOf` exported; `handlers.ts` imports it from `packages/core/src/git.js`.
4. `prompt.ts` last: keep `{{task.content}}` backed by `task.prompt` for prompt tasks (or pre-render synchronously), and keep the last arg sent to opencode exactly the task prompt.
5. Do not add `meta` columns / config fields unless the tests and dashboard read them; schema changes across `store.ts` + `runner.ts` widened blast radius in the attempt.
