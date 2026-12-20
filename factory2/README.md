# Factory v2 — OpenCode Session Wrapper

**One job:** queue plan files and prompts for a repo, run `opencode run` on them,
stream the output live, mark done or failed.

The old v1 factory (archived in `factory-archive/`) grew to ~15.5K lines / 169
tests. Its core job still failed in practice. This rewrite keeps the design
small and relaxed.

## What it does

1. Register a repo (`repoPath`)
2. Queue a **plan** (`TODO12.md`) or a **prompt** (free text)
3. Pick the next ready model from the **model queue** and run
   `opencode run --model <model> --format json <prompt>` in the repo
4. Stream the model's text output live to the browser
5. Record each attempt as a **run** (`running → done | failed`), with its output,
   session id, pid, error, model and duration
6. **Session dispatch** per task: `continue` (default), `fresh`, `fork`
7. **Retry** a failed task (same dispatch / session), or **remove** it
8. **Model queue**: ordered enabled models, per-model cooldown on failure,
   wait when every enabled model is cooling or none is enabled
9. **Activity**: append-only event log (project → task → run lifecycle)
10. **Project info**: detected `TODO*.md` files (sequence order) + git branch
11. Kill child processes on shutdown; heal stale `running` rows on startup

## Explicitly dropped (relaxed)

| Dropped | Why it's safe to drop |
|---------|-----------------------|
| Provider registry, catalog discovery, provider health | Models are identifiers; the queue is a flat ordered list |
| Provider concurrency slots | One task at a time, serial |
| Interventions, heavy recovery, backups | Errors are shown on the run; startup only clears stale runs and verifies agent pids; light preflight is advisory |
| Review / verification / handoff / wrap-up | opencode handles the work |
| Session branches / context gauge / prompt wrapping | `-s <id>` / `--fork` only |
| Git policy / shim / maintenance jobs / portfolio sync | opencode's own git |

## Data model (5 tables)

```sql
projects(id, name, repo_path UNIQUE, session_id, model, created_at)
tasks(id, project_id, kind plan|prompt, path, prompt, dispatch, status, error,
      plan_path, source_prompt, iteration, created_at, updated_at)
runs(id, task_id, project_id, status, session_id, pid, error, model, output,
     started_at, ended_at)
events(id, project_id, task_id, run_id, type, level, payload, ts)
models(id, identifier UNIQUE, enabled, priority, cooldown_until, created_at)
```

- `task.status`: `pending | running | done | failed | stopped`
- `task.plan_path` / `source_prompt` / `iteration`: plan loop state
- `task.dispatch`: `continue | fresh | fork`
- `project.session_id`: the lane's current OpenCode session (adopted from runs)
- `project.model`: optional lane preference (tried first, then the queue)
- `run.model`: model used by the latest attempt (fallback updates it)
- `run.output`: capped at `maxOutput` bytes (512 KB), keeping head + `[output truncated]` + tail; the live stream goes over WS (`output` push)
- `run.done` / `run.failed` payloads carry `outputMessages` and `outputBytes`
  for that run (WS `output` messages and UTF-8 bytes); measurement only
- `models`: selection queue; lower `priority` runs first, `enabled` and
  `cooldown_until` gate availability
- `events`: newest 2000 kept

## API (WebSocket `/ws`, JSON)

Request `{ id, method, params }` → Response `{ id, result }` or `{ id, error }`

| Method | Params | Result |
|--------|--------|--------|
| `snapshot.get` | — | `{ projects, tasks, runs, model, models, limits }` |
| `prompt.presets` | — | preset list (`id`, `name`, `needsPlan`, `template`) |
| `model.add` | `{ identifier }` | model (enabled, appended) |
| `model.remove` | `{ id }` | `true` (clears matching lane preferences) |
| `model.setEnabled` | `{ id, enabled }` | model |
| `model.reorder` | `{ ids }` | `true` (full ordered list) |
| `model.retry` | `{ id }` | `true` (clear cooldown now) |
| `project.add` | `{ repoPath, name? }` | project |
| `project.remove` | `{ id }` | `true` |
| `project.info` | `{ id }` | `{ todoFiles, branch, dirty, head }` |
| `project.setModel` | `{ id, model }` | project (`null` = Auto) |
| `project.clearSession` | `{ id }` | `true` |
| `task.add` | `{ projectId, path, dispatch? }` | task (plan) |
| `task.addPrompt` | `{ projectId, prompt, planPath?, dispatch? }` | task (prompt) |
| `task.retry` | `{ id }` | `true` (failed/stopped → pending) |
| `task.stop` | — | `true` (stops the active run) |
| `task.setDispatch` | `{ id, dispatch }` | `true` |
| `task.prompt` | `{ id }` | the exact prompt text |
| `task.remove` | `{ id }` | `true` |
| `run.get` | `{ id }` | run + `output` |
| `run.list` | `{ taskId }` | runs (newest first) |
| `event.list` | `{ projectId?, level?, limit? }` | events (newest first) |

Push: `{ type: 'snapshot', snapshot }`, `{ type: 'output', runId, text }`,
`{ type: 'event', event }`

## Prompt the runner sends

- plan: *"Complete the plan file TODO12.md in this repository. Read it first,
  then implement the next incomplete item as the smallest complete, verified
  slice. Follow the repository's AGENTS.md. Commit logical changes when the
  slice is complete. Update the plan file as you go; mark it complete when
  nothing remains."*
- prompt: the prompt text itself.

## Workflow prompts (wrapping the TUI sessions)

The manual workflow pastes prompts from the shared prompt doc into an OpenCode
TUI session. The wrapper does the same:

1. **Prompt presets** (`prompt.presets`) carry the doc templates:
   - Continue plan + commit
   - Continue plan (AGENTS + README)
   - Refactor / cleanup
   - Code cleanup (foundational)
   - Profile tests / hot paths
   - Revise / perfect plan & results
   - Audit / improve UI/UX

   Pick one in the lane; `{{plan}}` is replaced with the selected TODO path
   (or `TODO.md`). Edit the text, then **Queue prompt**.
2. **One persistent session per lane** (like the TUI): `continue` uses
   `-s <project.session_id>`; `fresh` starts a new session; `fork` branches.
   The returned `sessionID` is adopted so the next prompt keeps context.
3. The prompt asks the agent to update the plan file and **git commit**.
   The wrapper records the run and streams output; it does not re-implement
   plan parsing, commit checks, review or verification gates.
4. Timeouts report the duration, last activity age and last output tail
   (`timeout after 1800s — last activity 1800s ago; last output: ...`).
   A final `step_finish reason=stop` gets a 3 s exit grace, then the CLI is
   killed and the run settles `done` instead of burning the timeout.

The heavier v1 orchestration is archived in `factory-archive/` as a reference,
not the wrapper path. Use `factory2/` for the manual TUI workflow.

## Session dispatch

| Dispatch | Args | After the run |
|----------|------|---------------|
| `continue` (default) | `-s <project.session_id>` when present | adopt `sessionID` |
| `fresh` | none (new session) | adopt `sessionID` |
| `fork` | `-s <project.session_id> --fork` | adopt the forked `sessionID` |

## Model queue

Top to bottom is the selection queue (`priority` order). Each run picks the first
**ready** model: enabled and not cooling down.

- **Seed:** the first start on an empty database seeds `FACTORY_MODEL` then
  `FACTORY_FALLBACK_MODELS`, all enabled. After that the queue is managed in
  `Models` (or via the API); changing env does not reorder or re-enable it.
- **Lane preference:** a lane's `project.model` is tried first when it is
  enabled (or not in the queue yet), then the queue takes over. A disabled known
  model is skipped. Removing a model clears matching lane preferences.
- **Failure → cooldown:** a failed/timed-out attempt sets `cooldown_until` for
  that model (`FACTORY_COOLDOWN_MS`) and the run immediately tries the next
  ready model. `run.fallback` records `from` / `to` and `run.failed` / `run.done`
  record the last model. A success clears its cooldown.
- **Cooling / none enabled:** the queue holds the next pending task. If every
  enabled model is cooling, it waits until the earliest cooldown ends and retries
  (`model.wait` event). If no model is enabled, it waits until one is enabled
  in `Models`; `Retry now` clears a cooldown early. Removing the pending task
  or shutting down ends the wait.
- **Cooldown persistence:** cooldowns are in SQLite, so a restart keeps them
  until they expire. Context-window lookup failure no longer blocks the run.

## Context window

The window size comes from, in order:

1. `opencode api GET /api/model?providerID=...` (per-model `limit.context`)
2. the models.dev cache that opencode writes: `FACTORY_MODELS_DEV_CACHE`, else
   `$XDG_CACHE_HOME/opencode/models.json`, else `~/.cache/opencode/models.json`
3. the configured fallback `FACTORY_CONTEXT_WINDOW_TOKENS`

The cache is re-read when its mtime changes. `run.done` and `plan.continue`
payloads carry `contextWindowSource: api | cache | fallback`; the live `context`
WS message carries the same source. The dashboard shows an absolute token count
instead of a percentage when the source is `fallback`, because the fallback
window is a guess.

## Preflight

On start, `system.preflight` records diagnostics. Only `git`, `opencode`,
`disk`, and `models` are critical; the rest are advisory and never pause the
queue:

- `git`, `opencode` — `--version` succeeds
- `disk` — at least 100 MB free; `disk-projection` warns below 200 MB
- `models` — at least one enabled model
- `repos` — every registered project path is a git repo root (bad paths named)
- `datadir` — the database directory is writable (probe file created and removed)
- `sqlite` — `PRAGMA quick_check` returns `ok`

## Retention

At startup (after recovery) and once a day, old history is pruned:

- keep the newest run of every task, any `running` run, and runs newer than
  `FACTORY_RUN_RETENTION_DAYS`;
- delete only the remaining old runs;
- delete events older than the same window;
- emit `system.retention` with `{ runsDeleted, eventsDeleted, kept }`.

`FACTORY_RUN_RETENTION_DAYS=0` disables pruning. `run.list` returns the newest
`FACTORY_RUN_LIST_LIMIT` runs for a task; the dashboard marks the run count when
the list is capped. A pruned run's output is gone, so export a transcript first
if you need to keep it.

## Startup recovery

On start, every run left `running` is closed as `failed` (output gets
`[run.failed] interrupted by restart`). The recorded pid decides what happens
to its task:

- **Gone, killed, or no pid** — the old agent cannot still be working; the task
  is re-queued and runs again.
- **Pid belongs to another process, or the agent survived the kill** — the task
  is marked `failed` with `recovered after restart: ...` and is **not**
  re-enqueued. A reused pid is not evidence that the old agent is gone, and a
  second agent must never run in the same worktree. `run.recoverySkipped`
  records the reason; retry the task manually after checking the process.

## Architecture map

| Path | Role |
|------|------|
| `packages/core/src/store.ts` | SQLite schema, rows, snapshots, events |
| `packages/core/src/runner.ts` | Run lifecycle, model fallback, plan loop orchestration |
| `packages/core/src/scheduler.ts` | Priority queue pipeline, pause/cancel, fair yielding |
| `packages/core/src/task-state.ts` | Task status transition table and guarded updates |
| `packages/core/src/task-events.ts` | Single event/snapshot emission point |
| `packages/core/src/model-registry.ts` | Model list, selection order, cooldowns, API validation |
| `packages/core/src/continuation.ts` | Plan continuation prompts and retry scheduling |
| `packages/core/src/context-window.ts` | Cached context-window resolution per model |
| `packages/core/src/recovery.ts` | Startup orphan-run recovery and re-enqueue policy |
| `packages/core/src/output-buffer.ts` | In-memory run output buffering and flushing |
| `packages/core/src/adapter.ts` | Spawn `opencode run`, chunk-safe JSON line parsing, timeouts |
| `packages/core/src/plan.ts` | Progress reports, checkbox derivation, bounded plan reads |
| `packages/core/src/bytes.ts` | UTF-8-safe head/tail caps and bounded file reads |
| `packages/core/src/models.ts` | Context-window lookup, overflow and failure classification |
| `packages/core/src/process.ts` | `/proc` checks for safe orphan recovery |
| `packages/core/src/preflight.ts` | Light startup preflight event |
| `packages/core/src/git.ts` | TODO file discovery and git context helpers |
| `packages/core/src/prompt.ts` | Opt-in delta continuation prompt |
| `packages/core/src/retention.ts` | Old-run and expired-event pruning |
| `packages/core/src/presets.ts` | Manual workflow prompt templates |
| `apps/backend/src/main.ts` | Fastify, WebSocket RPC, startup preflight |
| `apps/backend/src/handlers.ts` | RPC method handlers |
| `apps/backend/src/db.ts` | Backend DB and snapshot exports |
| `apps/backend/src/runner.ts` | Backend runner facade |
| `apps/dashboard/` | Single-page dashboard UI |
| `tests/` | Vitest unit and fake-opencode integration suites |

## Commands

```bash
cd /home/me/bizagent/factory2
npm run factory              # start the backend + dashboard
npm run factory:dev          # watch-mode backend
npm run typecheck            # strict TypeScript check
npm test                     # unit + integration suites
npm run test:unit            # unit tests only
npm run test:integration     # fake-opencode integration tests
npm run lab:new              # create a toy repo
npm run lab:accept           # real CLI toy run
npm run vendor               # rebuild GoldenLayout vendor assets
```

From the workspace root, the same checks are available as `factory:test`,
`factory:test:unit`, `factory:test:integration`, and `factory:typecheck`.

## Run

```bash
cd /home/me/bizagent/factory2
pnpm install
pnpm run factory          # PORT=8092
# open http://localhost:8092 or http://<lan-ip>:8092 (printed on start)
```

Env: `PORT` (8092), `FACTORY_HOST` (`0.0.0.0` — LAN reachable; use
`127.0.0.1` for local only), `FACTORY_MODEL`
(`openscale/deepseek/deepseek-v4.1-flash`; seeds the model queue when empty),
`FACTORY_FALLBACK_MODELS` (comma-separated; seeds the queue after the default),
`FACTORY_COOLDOWN_MS` (120000; cooldown after a failed model attempt),
`FACTORY_EVENT_LOG` (optional JSONL file for all events),
`FACTORY_AUTO_CONTINUE` (`1`; `0` disables the plan loop),
`FACTORY_CONTEXT_THRESHOLD` (30 — fresh session above this % of context),
`FACTORY_CONTEXT_WINDOW_TOKENS` (1000000 — fallback when the API lookup and
models cache both miss), `FACTORY_MODELS_DEV_CACHE` (opencode models cache
path), `FACTORY_CONTINUE_PROMPT` (`continue`),
`FACTORY_CONTINUE_MODE` (`plain`; `delta` builds a short continuation prompt
with known plan/branch facts),
`FACTORY_CONTINUE_GAP_MS` (1000), `FACTORY_MAX_ITERATIONS` (0 = unlimited),
`OPENCODE_BIN` (`opencode`), `DB_PATH` (`data/factory2.db`),
`FACTORY_TIMEOUT_MS` (1800000), `FACTORY_FIRST_OUTPUT_TIMEOUT_MS` (120000),
`FACTORY_STALL_TIMEOUT_MS` (300000), `FACTORY_RUN_RETENTION_DAYS`
(30; `0` disables pruning), `FACTORY_RUN_LIST_LIMIT` (100 — newest runs
returned by `run.list`).

`pnpm typecheck` — strict TypeScript check (`tsc --noEmit`).

`pnpm test` — unit + fake-opencode integration suites (45 tests): plan run +
output + session, failed run error, retry continues session, fresh vs continue
dispatch, fork dispatch, prompt task, project info, event lifecycle,
serialized queue, per-project model + fallback, model queue order/disable +
hold-until-enabled, first-output/stall timeouts, stop (pending and active),
retry before a stopped run unwinds, shutdown kills child,
plan auto-continue loop (same session + fresh), overflow fresh retry, checkbox
plan completion, startup preflight, safe project removal, orphan recovery,
presets, visible tool/thinking output, chunk-split stream lines.

`pnpm run lab:accept` — real CLI toy run (fresh toy repo, TODO1 + TODO2 in the
same session, checks commits + plan updates). `pnpm run lab:accept -- <model>`
overrides the model.

## Plan loop (auto-continue)

Plan tasks (`Queue plan`) and prompt tasks with a plan path (plan chips, the
`Continue plan` preset, the Continue button) keep going until the plan reports
100%:

- Prompts end with the rule `End your reply with one line: Plan progress: <N>%`.
  The adapter also reads `<!-- factory:progress: N% -->` from the plan file.
- `progress < 100` → a **new task** is queued in the same lane (one run per
  task): prompt `continue` in the same session. Above
  `FACTORY_CONTEXT_THRESHOLD`% of the model context window (last `step_finish`
  tokens ÷ context window from `opencode api GET /api/model?providerID=...`,
  falling back to `FACTORY_CONTEXT_WINDOW_TOKENS`), the new task uses a fresh
  session and the full original prompt instead.
- No progress reported → assumed complete, with a `plan.progressMissing` warning
  event. `progress >= 100` → `plan.complete`. Each continuation logs
  `plan.continue` (progress, iteration, fresh, tokens, percent, window).
- Failed / timed-out / stopped runs end the loop. Retry or Continue resumes it.
- Events: `plan.continue`, `plan.complete`, `plan.progressMissing`,
  `plan.capReached` (only when `FACTORY_MAX_ITERATIONS` > 0).
- **Continue mode:** `FACTORY_CONTINUE_MODE=plain` (default) sends the literal
  `continue` (or `FACTORY_CONTINUE_PROMPT`). `delta` sends a short prompt
  built from known facts only: plan path, next unchecked item, remaining
  count, branch, and working-tree summary, ending with the progress rule.
  Unknown facts are omitted. The fresh-session fallback still uses the full
  original prompt, and prompt-task text is never rewritten.

## Try it on SpaceGraphJS

```bash
cd /home/me/bizagent/factory2 && pnpm run factory
# 1. Register repo: /home/me/opencode_spacegraph/spacegraphjs
# 2. Pick a plan from the TODO chips (e.g. TODO12.md) → Queue plan
# 3. Watch output stream live; status goes pending → running → done
```

## UI

Single page with hash routes:

- `#/` — Overview: system status strip (models ready/cooling/disabled, queue
  waiting, running, failed) and lane cards (status, next model, queued / failed
  / runs / session, plan progress and next item when known). Lane status:
  `running`, `queued`, `waiting` (queued, all
  enabled models cooling), `blocked` (queued, no model enabled), `done`,
  `failed`, `stopped`, `idle`.
- `#/models` — Model queue: top-to-bottom priority, enabled toggle, ↑↓ order,
  `next` badge, cooling countdown, `Retry now`, armed `Remove`, add identifier.
  Warnings when no model is enabled or all enabled models are cooling.
- `#lane/<id>` — Lane (fixed GoldenLayout dock). Header: name, repo path, status,
  branch, plan progress / next item, session, **model selector**
  (`Auto — next: …` or a lane preference),
  model queue summary, counts, sidebar toggle (`B`). Tabs: `➕ Add task`,
  `📋 Tasks`, `⚙️ Settings`, `📜 Log`. Output pane is the focus: status line
  (model, started / last output age, or final status + error + duration + next
  action; waiting / blocked note when queued without a ready model), stage
  chips (running/queued/done/failed/runs), output (model text + one
  `[tool] detail` line per tool call, indented output clipped to 2 KB,
  `[thinking]`, `[error]`, `[models]` wait notes), and the color-coded action
  bar (Stop, Continue, Retry + keycap hints). `➕ Add task`: dispatch, plan
  chips + plan form, preset, prompt, Queue plan/prompt. `📋 Tasks`: status,
  runs, dispatch, Retry, Remove, error + next action. `⚙️ Settings`: lane
  model preference, Clear session, limits and plan loop settings. `📜 Log`:
  raw lane events.
  The layout is intentionally fixed: tabs cannot be dragged or reordered,
  layouts are not saved, and toggling the dock sidebar (`B`) reloads the
  default layout (output + tab stack; collapsed leaves output only). Narrow
  screens stack the output above the tabs.
- `#/activity` — 📜 Activity: event list with project + level filters
- `#/runs` — 📊 Runs: recent run history with task/run ID search and status,
  model, and date-range filters
- Sidebar footer: `?` opens the shortcut modal; the theme toggle switches
  light/dark and persists in `localStorage` (`factory2.theme`)

Hotkeys (lane): `Esc` stop (blurs a field first), `C` continue-plan, `R` retry
last failed/stopped, `W` wrap up, `B` toggle the dock sidebar / reset the layout, `A` Add
task, `T` Tasks, `S` Settings, `L` Log, `M` Models, `Ctrl/Cmd+Enter` queue from
the focused sidebar form, `Ctrl/Cmd+K` open the command palette, `N` new lane,
`?` show all shortcuts (including `Ctrl+Enter`). On other views `M` opens
Models; `Esc` blurs a field.
Nav also shows the Models keycap (`M`).

**Mnemonics and color coding**

| Key | Emoji | Color | Action |
|-----|-------|-------|--------|
| `Esc` | ⏹️ | red | stop the active run |
| `C` | ▶️ | green | continue the current plan |
| `R` | 🔄 | amber | retry the last failed/stopped task |
| `W` | 🏁 | green | wrap up: finish, verify, and commit |
| `A` | ➕ | green | open Add task and focus the plan field |
| `T` | 📋 | cyan | show Tasks |
| `S` | ⚙️ | violet | show Settings |
| `L` | 📜 | muted | show Log |
| `B` | ↔️ | muted | toggle dock sidebar / reset layout |
| `M` | 🧠 | violet | open Models |
| `Ctrl+Enter` | ➕ | amber | queue from the focused form |
| `Ctrl+K` | ⌘ | muted | open the command palette |
| `N` | ➕ | muted | new lane |
| `?` | ⌨️ | muted | show all shortcuts |

Statuses always show an emoji + text and keep their semantic color: 🏃 running
(cyan), ⏳ queued/pending (amber), 🕒 waiting (amber), 🚫 blocked (red),
✅ done/ready (green), ❌ failed (red), ⏹️ stopped (amber), ⚪ idle
(muted). Icons are `aria-hidden`; labels remain plain text, so color is
never the only signal.

**Visual system**

- Surfaces use semi-opaque tinted gradients, not flat gray: page radial
  cyan/violet wash, gradient sidebar, gradient cards and panels, tinted
  badges, status pills, stage chips, task rows, model rows, notices and event
  rows. Each status keeps its color family (cyan active, green ready, amber
  waiting/retry, red failed/stop, violet config/models).
- Typography separates roles: system sans-serif for UI, headings, labels and
  prose; monospace for run output, identifiers, paths, limits, events and
  keycaps. Size/weight vary by hierarchy (`h2` strong and larger, labels
  uppercase/letter-spaced, identifiers bold, metadata smaller and muted).
- The sidebar is grouped into `Workspace`, `Lanes`, and `Add lane` sections;
  the lane header groups state, model selection, counts and sidebar toggle;
  Activity filters sit in their own gradient bar.

GoldenLayout is vendored into `apps/dashboard/vendor/` as an ES module bundle
(`golden-layout` 2.6.0, minified). Rebuild it with `pnpm run vendor`; the
package itself is a dependency in `package.json`.

Dark-mode screenshots (headless Chromium, fake CLI) live in `screenshots/`:

| File | Screen / state |
|------|----------------|
| `overview-empty.png` | Overview, no lanes yet |
| `overview.png` | Overview with a lane and status strip |
| `overview-models.png` | Overview with a reordered model queue |
| `models-initial.png` | Models page after first seed |
| `models.png` | Models page with a reordered queue |
| `models-cooling.png` | Models page, all enabled models cooling |
| `lane-empty.png` | Lane, fresh (Add task tab, output focused) |
| `lane-preset.png` | Lane, plan chip + preset prompt filled |
| `lane-running.png` | Lane, running (model, ages, live chips) |
| `lane-queue.png` | Lane, Tasks tab (running + done tasks) |
| `lane-stopped.png` | Lane, stopped |
| `lane-done.png` | Lane, done (model, output) |
| `lane-settings.png` | Lane, Settings tab (model preference, session, limits) |
| `lane-events.png` | Lane, Log tab (raw lane events) |
| `lane-collapsed.png` | Lane, dock sidebar collapsed (output only) |
| `lane-blocked.png` | Lane, queued with no model enabled |
| `lane-resumed.png` | Lane, held task resumed after enabling a model |
| `lane-failed.png` | Lane, failed with cooldown + next action |
| `mobile-overview.png` | Mobile overview |
| `mobile-models.png` | Mobile Models page |
| `mobile-lane.png` | Mobile lane (stacked output + tabs) |
| `activity.png` | Activity |
