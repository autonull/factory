# Factory v2 — OpenCode Session Wrapper

**One job:** queue plan files and prompts for a repo, run `opencode run` on them,
stream the output live, mark done or failed.

The old `factory/` grew to ~15.5K lines / 169 tests. Its core job still failed
in practice. This rewrite keeps the design small and relaxed.

## What it does

1. Register a repo (`repoPath`)
2. Queue a **plan** (`TODO12.md`) or a **prompt** (free text)
3. Run `opencode run --model $FACTORY_MODEL --format json <prompt>` in the repo
4. Stream the model's text output live to the browser
5. Record each attempt as a **run** (`running → done | failed`), with its output,
   session id, pid, error and duration
6. **Session dispatch** per task: `continue` (default), `fresh`, `fork`
7. **Retry** a failed task (same dispatch / session), or **remove** it
8. **Activity**: append-only event log (project → task → run lifecycle)
9. **Project info**: detected `TODO*.md` files (sequence order) + git branch
10. Kill child processes on shutdown; heal stale `running` rows on startup

## Explicitly dropped (relaxed)

| Dropped | Why it's safe to drop |
|---------|-----------------------|
| Provider/model registry, priority, preferences | One model via `FACTORY_MODEL` env |
| Concurrency slots, cooldowns, health | One task at a time, serial |
| Interventions, preflight, recovery, backups | Errors are shown on the run |
| Review / verification / handoff / wrap-up | opencode handles the work |
| Session branches / context gauge / prompt wrapping | `-s <id>` / `--fork` only |
| Git policy / shim / maintenance jobs / portfolio sync | opencode's own git |

## Data model (4 tables)

```sql
projects(id, name, repo_path UNIQUE, session_id, model, created_at)
tasks(id, project_id, kind plan|prompt, path, prompt, dispatch, status, error,
      plan_path, source_prompt, iteration, created_at, updated_at)
runs(id, task_id, project_id, status, session_id, pid, error, output, started_at, ended_at)
events(id, project_id, task_id, run_id, type, level, payload, ts)
```

- `task.status`: `pending | running | done | failed | stopped`
- `task.plan_path` / `source_prompt` / `iteration`: plan loop state
- `task.dispatch`: `continue | fresh | fork`
- `project.session_id`: the lane's current OpenCode session (adopted from runs)
- `run.output`: last 512 KB; the live stream goes over WS (`output` push)
- `events`: newest 2000 kept

## API (WebSocket `/ws`, JSON)

Request `{ id, method, params }` → Response `{ id, result }` or `{ id, error }`

| Method | Params | Result |
|--------|--------|--------|
| `snapshot.get` | — | `{ projects, tasks, runs, model, limits }` |
| `prompt.presets` | — | preset list (`id`, `name`, `needsPlan`, `template`) |
| `project.add` | `{ repoPath, name? }` | project |
| `project.remove` | `{ id }` | `true` |
| `project.info` | `{ id }` | `{ todoFiles, branch }` |
| `project.setModel` | `{ id, model }` | `true` |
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

The heavier `factory/` orchestration is kept as a reference, not the wrapper
path. Use `factory2/` for the manual TUI workflow.

## Session dispatch

| Dispatch | Args | After the run |
|----------|------|---------------|
| `continue` (default) | `-s <project.session_id>` when present | adopt `sessionID` |
| `fresh` | none (new session) | adopt `sessionID` |
| `fork` | `-s <project.session_id> --fork` | adopt the forked `sessionID` |

## Run

```bash
cd /home/me/bizagent/factory2
pnpm install
pnpm run factory          # PORT=8092
# open http://localhost:8092 or http://<lan-ip>:8092 (printed on start)
```

Env: `PORT` (8092), `FACTORY_HOST` (`0.0.0.0` — LAN reachable; use
`127.0.0.1` for local only), `FACTORY_MODEL` (`openscale/deepseek/deepseek-v4.1-flash`),
`FACTORY_FALLBACK_MODELS` (comma-separated), `FACTORY_COOLDOWN_MS` (120000),
`FACTORY_EVENT_LOG` (optional JSONL file for all events),
`FACTORY_AUTO_CONTINUE` (`1`; `0` disables the plan loop),
`FACTORY_CONTEXT_THRESHOLD` (30 — fresh session above this % of context),
`FACTORY_CONTEXT_WINDOW_TOKENS` (1000000 — fallback when the opencode lookup
fails), `FACTORY_CONTINUE_PROMPT` (`continue`),
`FACTORY_CONTINUE_GAP_MS` (1000), `FACTORY_MAX_ITERATIONS` (0 = unlimited),
`OPENCODE_BIN` (`opencode`), `DB_PATH` (`data/factory2.db`),
`FACTORY_TIMEOUT_MS` (1800000), `FACTORY_FIRST_OUTPUT_TIMEOUT_MS` (120000),
`FACTORY_STALL_TIMEOUT_MS` (300000).

`pnpm typecheck` — strict TypeScript check (`tsc --noEmit`).

`pnpm test` — fake-opencode suite (17 tests): plan run + output + session,
failed run error, retry continues session, fresh vs continue dispatch, fork
dispatch, prompt task, project info, event lifecycle, serialized queue,
per-project model + fallback, first-output/stall timeouts, stop, shutdown
kills child, plan auto-continue loop (same session + fresh), presets,
visible tool/thinking output.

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

## Try it on SpaceGraphJS

```bash
cd /home/me/bizagent/factory2 && pnpm run factory
# 1. Register repo: /home/me/opencode_spacegraph/spacegraphjs
# 2. Pick a plan from the TODO chips (e.g. TODO12.md) → Queue plan
# 3. Watch output stream live; status goes pending → running → done
```

## UI

Single page with hash routes:

- `#/` — Overview: lane cards (status, queue/failed/run counts, session)
- `#/p/<id>` — Lane (GoldenLayout dock). Header: name, repo path, status,
  branch, session, model, queue counts, sidebar toggle (`B`). Output pane is
  the focus: status line (started / last output age), live stats
  (running/queued/failed/done/runs), output (model text + one `[tool] detail`
  line per tool call, e.g. `[shell] ls -la`, `[read] path`, `[write] path`,
  its indented output clipped to 2 KB, `[thinking]` blocks if emitted, and
  `[error]` lines), and the action bar under it
  (Stop `Esc`, Continue `C`, Retry `R`, `Ctrl+Enter` queues from the sidebar).
  Collapsible sidebar with tabs `Enqueue` (dispatch, plan chips, plan form,
  preset, prompt, Queue prompt), `Queue` (tasks: status, runs, dispatch,
  Retry, Remove, error + next action), `Advanced` (model override, Clear
  session, timeouts, plan loop settings), `Events` (raw lane events). Panes can be dragged,
  resized or maximised; the layout is saved per lane in `localStorage`.
  Sidebar collapsed (`B` or the header button) leaves only header + full-size
  output.
- `#/activity` — Activity: event list with project + level filters

GoldenLayout is vendored into `apps/dashboard/vendor/` as an ES module bundle
(`golden-layout` 2.6.0, minified). Rebuild it with `pnpm run vendor`; the
package itself is a dependency in `package.json`.

Dark-mode screenshots (headless Chromium, OpenScale deepseek) live in
`screenshots/`:

| File | Screen / state |
|------|----------------|
| `overview-empty.png` | Overview, no lanes yet |
| `overview.png` | Overview with a lane |
| `lane-empty.png` | Lane, fresh (Enqueue tab, output focused) |
| `lane-preset.png` | Lane, plan chip + preset prompt filled |
| `lane-running.png` | Lane, running (Stop enabled, ages, live stats) |
| `lane-collapsed.png` | Lane, sidebar collapsed (header + output only) |
| `lane-advanced.png` | Lane, Advanced tab (model, session, timeouts) |
| `lane-events.png` | Lane, Events tab (raw lane events) |
| `lane-done.png` | Lane, done (output, session) |
| `lane-queue.png` | Lane, Queue tab (tasks) |
| `lane-stopped.png` | Lane, stopped |
| `lane-failed.png` | Lane, Queue tab with failed task (reason + next action) |
| `activity.png` | Activity |
