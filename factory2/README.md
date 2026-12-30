# Factory v2 — OpenCode Session Wrapper

> **Reference only (TODO8 cutover):** the active tool is
> `/home/me/bizagent/autofactory`; root `pnpm factory*` scripts point there.
> This directory is kept for reference and is not the active factory.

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
| `model.addMany` | `{ identifiers[] }` | `{ added[], skipped[] }` (deduped, ≤1000) |
| `model.clearAll` | — | `{ count }` (clears lane preferences too) |
| `model.remove` | `{ id }` | `true` (clears matching lane preferences) |
| `model.setEnabled` | `{ id, enabled }` | model |
| `model.reorder` | `{ ids }` | `true` (full ordered list) |
| `model.retry` | `{ id }` | `true` (clear cooldown now) |
| `project.add` | `{ repoPath, name? }` | project |
| `project.remove` | `{ id }` | `true` |
| `project.info` | `{ id }` | `{ todoFiles, branch, dirty, head, plan }` (`plan` = first TODO's derived progress: `percent`, `checked`, `total`, `next`) |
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
   (or `TODO.md`). Edit the text, then **Queue task**. There is one composer:
   TODO chips and presets both only load editable text into it (plus an
   optional linked plan), and the single Queue button submits it.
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
| `apps/dashboard/app.js` | Dashboard entry point, keyboard shortcuts, WebSocket bootstrap |
| `apps/dashboard/shared/state.js` | State, RPC client, views, modals, theme, event rendering |
| `apps/dashboard/shared/lane.js` | Lane controller, tab registry, lane header |
| `apps/dashboard/shared/{dom,helpers}.js` | DOM builders, focus helpers, pure state/queue helpers |
| `apps/dashboard/panes/` | Output, Add task, Tasks, Plan, Settings, Log panes |
| `apps/dashboard/style.css` | Design tokens, fixed shell layout, responsive rules |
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

Tasks with a linked plan (a TODO chip or plan-linked preset loaded in the
composer, the Continue button, or the backend `task.add` API) keep going until
the plan reports 100%:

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
- Transient provider failures (rate limit, 5xx, provider registry misses like
  NVIDIA's `Function '<id>': Not found for account`) auto-retry the same task
  up to 2 times (cooldown cleared) before failing it; a failed run never
  overwrites the lane's last good session.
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
# 2. Add task → pick a TODO chip (loads its prompt) → Queue task
# 3. Watch output stream live; status goes pending → running → done
```

## UI

Single page with hash routes, served by the Fastify backend (no schema changes; the post-TODO2 model cleanup added the additive `model.addMany` / `model.clearAll` RPCs):

- `#/` — Overview: Add-lane CTA in the header and empty state, system status
  strip (models pill always; queue/running/failed pills only when non-zero),
  and clickable lane cards (status, repo path, model summary, non-zero
  queued/failed plus runs/done counts, a next-action line, plan progress
  when known). Lane status: `running`, `queued`,
  `waiting` (queued, all enabled models cooling), `blocked` (queued, no model
  enabled), `done`, `failed`, `stopped`, `idle`.
- `#/models` — Model queue: top-to-bottom priority with rank, enabled toggle,
  availability badge (`ready`/`cooling`/`disabled`), `next` badge, cooldown
  countdown, `Retry now`, reorder ↑/↓, and Remove with confirmation. Add an
  identifier directly. `Clear all models` (header, confirmed) empties the queue
  and clears lane preferences — the env default still acts as fallback until a
  model is added or a restart reseeds it. `Fetch from opencode API` lives
  behind a `<details>` helper and only previews results: tick the models to
  queue (providers can return 300+), then `Add selected` (`model.addMany`).
  Long queues are filtered/capped to 100 rows with `Show all`. Notes when no
  models exist, none is enabled, or all enabled models are cooling.
- `#lane/<id>` — Lane: output-first. The workspace sidebar auto-collapses
  on entering a lane (restored on leaving unless toggled with `B`/`☰` there),
  and the output stream takes the full body width — there is no permanent
  side column.
  - Header: Overview link, name, repo path, status badge, branch, session,
    plan progress, model selector (`Auto (queue)` or a lane preference),
    clickable `⏳ N queued` / `❌ N failed` / `⏹️ N stopped` pills (open the
    Tasks sheet), and the stalled badge. The model hint only renders
    problems (cooling/disabled/not-in-queue/empty queue/single model);
    healthy states stay silent. Action controls live in the output action
    bar instead of being duplicated in the header.
  - Panels row: `📋 Tasks`, `📄 Plan`, `⚙️ Settings`, `📜 Log` buttons with
    counts and key hints (`T`/`P`/`S`/`L`). Each opens a right-docked sheet
    modal over the output (`role=dialog`, focus-trapped, `Esc`/backdrop/X
    closes, focus returns to the opener); Plan's sheet is wide. The Tasks
    button turns red with its count when anything needs attention. The last
    opened panel persists in `factory2.laneTab`.
  - Output pane, the primary focus — watch the stream, sheets overlay it:
    Row 1: status line + `● live` + live pulse (`🔧 last tool · 📄 current
    file · 💬 Ns ago`, refreshed every second) + context meter (with
    fallback-source handling; meter and sparkline hide until they have data)
    + timeout countdown + sparkline + selected-task chip with
    `View latest`. Row 2: output filter, Following/Paused auto-scroll toggle
    (paused shows `+N new` as entries arrive), expand-all (tools +
    thinking), Copy, a `⋯` overflow menu (Copy run ID, Download, font-size
    slider), and an entry/tool count. Sticky action bar: Stop, Continue,
    Retry, Wrap-up with key hints. Empty states link directly to Add task.
    Entries render as a compact borderless log with a one-emoji gutter per
    kind (📖/✏️/🐚/🔍… per tool, 💭 thinking, 🚨 error, 🕒 model wait,
    🔀 fallback, ▶️/✅/❌/⏹️ run system lines, `·` for plain text) and a
    matching left kind bar; thinking collapses to a preview until expanded,
    system lines wrap instead of truncating, and the newest entry flashes
    while Following. Live streaming renders are throttled (200ms) and the
    visible DOM is capped to the newest 250 entries to keep long runs
    smooth; clicking an older entry pauses Follow.
  - `➕ Add task` is a popup modal (header button or `A`), not a tab, so
    composing never pushes live output aside. It is the one canonical composer:
    TODO chips from `project.info.todoFiles` and a preset dropdown that both
    **load editable text into the single prompt textarea** (the preset select
    resets after loading), session dispatch selector (continue / fresh /
    fork; never silently reset by updates) and the optional Linked plan
    field (set by chips/plan presets; enables the plan-loop auto-continue)
    behind a collapsed `Session & plan loop` disclosure that opens itself
    for plan-linked tasks, and one **Queue task** button. Queueing closes
    the modal back to the output; `Esc`/backdrop/X closes without queueing.
    `Ctrl/Cmd+Enter` submits. There is no separate Queue plan/Queue prompt —
    every task is a prompt task; plan tasks from the `task.add` API/RPC remain
    supported backend-side.
  - `📋 Tasks`: running tasks, queued tasks in true execution order (`#1`
    first, priority ascending; drag reorder), then failed/stopped under
    `Needs attention` (full rows), then done tasks collapsed under
    `History · N done` as compact one-line rows (plan-loop iterations stay
    scannable instead of flooding the pane). Full rows show label/status,
    run count, queue position, plan path and iteration (multi-session plan
    loops), dispatch selector (disabled while running/done), stop/retry/
    remove actions, error + next-action hint, and an expandable run
    preview. Pause/Resume always; Stop all only when tasks are queued;
    paused state is labelled.
  - `📄 Plan`: TODO file picker, Reload, editable content, Save via
    `project.readFile` / `project.writeFile`, and Open in Add task (loads this
    file's prompt into the one composer, linked). Editing lives here; queueing
    lives in the composer — no second queue path. Status/error line included,
    plus a progress summary (`% · done/total · next item`) derived live from
    the loaded editor text.
  - `⚙️ Settings`: model preference summary + hint (the one selector is in the
    lane header), Clear session (confirmed), limits as key/value rows, and a
    guarded Remove lane (`project.remove`, confirmed, returns to Overview).
  - `📜 Log`: lane-scoped events with text + level filters, Clear filters, and
    Export JSON; shares the compact event renderer with Activity (one-line
    payload summary per event, raw JSON behind the row expander, no repeated
    lane name).
  - Selecting a task drives the output pane (its running run, else its latest
    run, else the lane's running run, else the latest lane run) and shows a
    `Viewing … · View latest` reset chip.
  - The layout is fixed (no dock/GoldenLayout): the output is the body and
    panels are sheets over it; on narrow screens the panels row scrolls
    horizontally on one row, sheets go full-screen, and everything sits
    under an in-flow `Factory` top bar (menu + `⌘K`). The sidebar becomes a
    drawer over a scrim that closes on navigation or scrim tap. Sidebar
    state persists in `factory2.sidebarOpen`.
- `#/activity` — Activity: project + level filters, text search, immediate
  population on navigation, live updates on new events, one-line event
  summaries (raw JSON behind the row expander; `info` rows carry no badge),
  and Export JSON of the filtered list.
- `#/runs` — Runs: task/run ID search, status/model/date-range filters, lane
  links, task-ID links that jump into the lane at that task's run, polished
  empty states, and a capped-run note. Overview status pills link here too
  (Models, Running → Activity, Failed → Runs filtered to failed).
- Sidebar: Workspace nav, a labelled Lanes section, Add lane, and a footer
  (Shortcuts `?`, Commands `⌘K`, theme toggle); active links expose
  `aria-current`. In a lane the sidebar starts collapsed (output-first) and
  the previous state is restored when leaving, unless toggled there.
  Long lane lists get a filter box. Persisted keys:
  `factory2.theme`, `factory2.fontSize`, `factory2.sidebarOpen`,
  `factory2.laneTab`. The command palette (`Ctrl/Cmd+K`) also lists every
  lane (`Open lane: …`) alongside view/lane actions; palette rows only show
  keycaps for shortcuts that really exist.

Hotkeys (lane): `Esc` closes the Add task modal, then a panel sheet, then
any other modal, then blurs a field, then stops the active run; `C` continue-plan; `R` retry last failed/stopped; `W` wrap up; `A`
opens the Add task modal + focuses the plan field; `T` Tasks sheet; `P` Plan sheet + focus editor; `S`
Settings sheet; `L` Log sheet; `B` toggle sidebar; `M` Models; `Ctrl/Cmd+Enter` submit the
focused form; `Ctrl/Cmd+K` command palette; `N` new lane; `?` shortcuts modal.
Typing in forms never triggers shortcuts. On other views `M` opens Models;
`Esc` blurs a field. Nav shows the Models keycap (`M`).

**Mnemonics and color coding**

| Key | Emoji | Color | Action |
|-----|-------|-------|--------|
| `Esc` | ⏹️ | red | close modal / blur field / stop active run |
| `C` | ▶️ | green | continue the current plan |
| `R` | 🔄 | amber | retry the last failed/stopped task |
| `W` | 🏁 | green | wrap up: finish, verify, and commit |
| `A` | ➕ | green | open Add task and focus the plan field |
| `T` | 📋 | cyan | open Tasks sheet over the output |
| `P` | 📄 | cyan | open Plan sheet and focus the editor |
| `S` | ⚙️ | violet | open Settings sheet |
| `L` | 📜 | muted | open Log sheet |
| `B` | ↔️ | muted | toggle sidebar (auto-collapsed in lanes; drawer on narrow screens) |
| `M` | 🧠 | violet | open Models |
| `Ctrl+Enter` | ➕ | amber | submit the focused form |
| `Ctrl+K` | ⌘ | muted | open the command palette |
| `N` | ➕ | muted | new lane |
| `?` | ⌨️ | muted | show all shortcuts |

Statuses always show an emoji + text and keep their semantic color: 🏃 running
(cyan), ⏳ queued/pending (amber), 🕒 waiting (amber), 🚫 blocked (red),
✅ done/ready (green), ❌ failed (red), ⏹️ stopped (amber), ⚪ idle
(muted). Icons are `aria-hidden`; labels remain plain text, so color is
never the only signal.

**Visual system**

- Flat surfaces: only form inputs are boxed; buttons are ghost; primary
  actions (Queue task, Add lane, modal submit) are solid accent; badges and
  chips are borderless pills distinguished by shape and color, not borders.
  Status badges = solid tints (cyan running, green ready/done, amber
  queued/waiting/cooling, red failed/stopped); plan chips = transparent +
  mono text.
- Typography: system sans-serif for UI; monospace for output, identifiers,
  paths, limits, events, keycaps. Output log is compact with selectable
  entries, preserved scroll/expand state, incremental parsing, gap markers,
  keyboard navigation (↑/↓/j/k, Home/End, Enter to expand).
- Dark/light themes use shared CSS tokens with reduced-motion support and
  visible focus rings. Gradient washes are halved; structural hairlines only
  on inputs, table rows, modals, and sidebar active links. The light theme
  additionally restores hairlines on cards/panes/sidebar, because flat
  near-white fills otherwise merge into the background.

GoldenLayout was removed in TODO2 (2026-12-21); the dashboard ships no
vendored layout dependency. The post-TODO2 follow-up (same day) moved Add task
into a modal, added model fetch preview + Clear all models, and appended a
model-cleanup note to `TODO2.md`.

Dark-mode screenshots (headless Chromium, fake CLI) live in `screenshots/`:

| File | Screen / state |
|------|----------------|
| `overview-empty.png` | Overview, no lanes yet |
| `overview.png` | Overview with a lane and status strip |
| `models.png` | Models page with the seeded queue |
| `lane-empty.png` | Lane, fresh (empty output, Add task button) |
| `lane-add.png` | Lane, Add task modal open over live output |
| `lane-running.png` | Lane, running full-width (live pulse 🔧/📄/💬, context meter, timeout, emoji entries, action bar) |
| `lane-queue.png` | Lane, Tasks sheet over the full-width output (failed under Needs attention, done history expanded as compact rows) |
| `lane-done.png` | Lane, done (clean header, panel buttons, history collapsed) |
| `lane-failed.png` | Lane, failed run viewed full-width with error + next action |
| `lane-plan.png` | Lane, wide Plan sheet (editor + derived progress summary) over the output |
| `lane-settings.png` | Lane, Settings sheet (model, session, limits key/values, danger zone) |
| `lane-log.png` | Lane, Log sheet (summarized lane events + filters) |
| `activity.png` | Activity (one-line summaries, raw JSON collapsed) |
| `runs.png` | Runs table with filters |
| `lane-light.png` | Lane in the light theme (hairline separation restored) |
| `mobile-overview.png` | Mobile overview (top bar, drawer closed) |
| `mobile-models.png` | Mobile Models page |
| `mobile-lane.png` | Mobile lane (compact header, scrolling panels row, emoji output stream) |
