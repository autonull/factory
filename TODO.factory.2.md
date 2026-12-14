# Software Factory — Plan v4: Terminal-Tab UX Redesign

**Status:** Complete except the operator pilot. Superseded as the active plan by `TODO.factory.3.md` — remaining work, deferred items, and the UI backlog live there. The §6/§7 checkboxes below are stale (never ticked); the Implementation progress sections are authoritative.
**Continue in a fresh session from this file.** Read `TODO.factory.1.md` progress sections for shipped history.
**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26, WS-only control plane).

---

## 1. Why this plan exists

The operator does **not** think in projects/settings. Their actual workflow:

- Several terminal tabs open at once, each running an `opencode` session in a different repo.
- In each tab they repeatedly paste the same prompts (Google Doc
  `1zZeeoybHOJDBLhQQUb86Bo6PbWCxfakIBb-GqGvcDFk`, distilled into built-in prompt jobs):
  implement plan / update plan + commit / refactor-cleanup / profile hot paths /
  complete architecture / UI-UX audit.
- They watch output, interrupt, paste the next prompt, repeat.

**Design goal: the dashboard should emulate those terminal tabs.** One lane per
repo, prompt-first interaction, live output visible immediately. Settings are
secondary and must never dominate the screen.

Operator verdict on the current UI (2026-12-13): *"The Jobs and Workflow tabs
in the project view are a fucking mess and totally unusable"* and *"The entire
workflow and the UI as a whole needs designed better, more intuitively …
You could start by emulating that [several opencode instances]."*

## 2. Hard constraints (operator directives — do not violate)

1. **Do not touch the operator's existing repositories.** No edits, no branch
   creation, **no `factory` branch** (there is no branch requirement at all;
   agents run on the currently checked-out branch, like a terminal tab).
   Committed `65b4e1b` removed the default-branch guard.
2. **No soak runs** until the operator explicitly says so. (`pnpm factory:soak`
   exists; do not run it.)
3. **Backups and search are non-essential.** Do not spend redesign effort there.
4. **Symlinked repos are supported** (`repos/computronium -> /home/me/computronium`).
   Paths are canonicalized with `realpath` (`git/ops.ts: canonicalPath`);
   registration dedupes by canonical path. Committed `fe4a28f`.
5. **Dashboard is accessed over plain HTTP on a LAN IP** (non-secure context):
   `crypto.randomUUID()` throws there. Never use secure-context-only browser APIs.
6. **Validate on toy data only** until the operator pilots one real project:
   `pnpm factory:toy` (fake agent) and optionally
   `TOY_MODEL='nvidia/nvidia/nemotron-3-ultra-550b-a55b' TOY_TIMEOUT_MS=600000 pnpm factory:toy`.
   Both passed 2026-12-13. Toy infra: `factory/scripts/toy-opencode.mjs`,
   `factory/scripts/toy-smoke.ts` (temp repo + temp DB,
   `DISABLE_PORTFOLIO_SYNC=true`). Real projects must not be registered by toy runs.

## 3. Shipped state (do not rebuild)

Backend complete A–E plus, in order:

| Commit | What |
|---|---|
| `b6ece2e` | Egress allowlist proxy + soak invariants |
| `500f273` | Activity cursor paging + scheduled backups |
| `4e55dbc` | Provider health probes |
| `dad2be7` | Graceful shutdown drains executions |
| `3ea269f` | Per-execution log cap |
| `0e491b2` | Workflow revision: unified queue order, prompt jobs, workflow prompt editor |
| `5b66e11` | Dashboard trust surface (verification badges, branch/dirty/last commit), toy validation, git-shim ESM fix |
| `fe4a28f` | Symlinked repo paths |
| `65b4e1b` | Default-branch guard removed |

Tests at last full run: **62 passing** (`pnpm factory:test`), `tsc` clean,
dashboard builds. Core loop proven with scripted adapters, toy agent, and a
real model (Nemotron) on a disposable repo.

Key backend pieces to reuse (paths relative to `factory/`):

- Orchestration: `apps/backend/src/orchestration/{transitions,handlers,completion}.ts`
  — states `idle→selecting→preparing→executing→checking→(reviewing)→(verifying)→committing→advancing`.
  Work selection = single queue in `queuePosition` order across kinds (`selectNextWork`).
- Tasks: `apps/backend/src/tasks/service.ts` — create/createMany (TODO files),
  reorder (all kinds), retry (**resets continuation/failure/review counters**),
  skip, delete.
- Prompt jobs = `maintenance_jobs` table (`apps/backend/src/maintenance/service.ts`):
  `createMaintenance/updateMaintenance/deleteMaintenance/runMaintenance/seedPromptJobs/listMaintenance`.
  Job meta: `requireCommit` (default true), `modelId` (preferred model, falls back
  to global queue order in `models/selector.ts: select(project, preferredModelId)`).
  `runMaintenance(id, {planPath, repeat≤20})` queues tasks immediately.
  `seedPromptJobs(projectId)` idempotently creates the 5 built-ins from
  `apps/backend/src/prompts/seeds.ts`.
- Prompts: `apps/backend/src/prompts/build.ts` — `BUILT_IN` (continue), `REVIEW`,
  `MAINTENANCE` wrapper; per-project overrides `config.continuationPrompt/reviewPrompt/maintenancePrompt`
  (empty = built-in); variables incl. `task.plan` (plan file for the run),
  `git.branch`, `git.status`, `git.recent`; `promptVars()`, `findUnknownVariables()`,
  `previewPrompt()` exposed as WS `prompt.preview`; `prompt.defaults` returns built-ins.
- Completion: TODO tasks complete via `<!-- factory:status: complete -->` marker or
  all checkboxes checked (`orchestration/completion.ts`); maintenance/prompt tasks
  complete after one execution. Loop = `maxContinuations`.
- Commits: `git/associate.ts` — clean no-op runs pass without a commit;
  `requireCommit:false` jobs warn instead of blocking; policies
  `opencode_managed|factory_managed|human_approval` in project config.
- WS methods: `apps/backend/src/ws/methods.ts` (`callMethod` in tests).
  Aliases `promptJob.*` == `maintenance.*`. Snapshot includes `maintenanceJobs`.
- Dashboard: `apps/dashboard/src/{App.tsx,realtime.ts,store.ts,styles.css}`,
  React + Zustand, **no HTTP client** — everything via `realtime.call()`.

## 4. Uncommitted work in progress (2026-12-13, evening session)

Working tree at handoff: **one modified file** — `factory/apps/dashboard/src/realtime.ts`:

- Crypto fix **done but uncommitted**: replaced `crypto.randomUUID()` (throws in
  non-secure LAN contexts — the operator's "error about crypto random") with a
  counter+timestamp+Math.random id (`requestCounter`). Commit this first thing.

One **un-spliced draft** exists at `/tmp/opencode/new-components.tsx` (may not
survive; treat as reference only, rebuild if missing). It contains a card-based
rewrite of `PromptJobs` (job cards, shared run bar, `JobEditor` form component
used for create+edit, preview panel) and a sectioned `Settings`/Workflow form
(Prompts / Stages / Limits panels, sticky save bar, `<details>` variables).
It was **not** integrated and is superseded by the lane design in §5 —
harvest the `JobEditor` component idea and CSS classes, discard the tab layout.

## 5. Target design — emulate terminal tabs

### 5.1 Information architecture

Nav (sidebar): **Overview · Prompts · Activity · Models** + project tab list.
Projects in the sidebar are the operator's tabs: each gets a live state dot
(running / blocked / idle / paused), click = switch lane instantly.

- **Overview = all lanes at a glance.** One card per project: name, state +
  verification badges, current work (job/task label + model), next queued item,
  branch + dirty/clean, last commit (short SHA + subject), queue counts.
  Cards are links to the lane. No tables of raw ids.
- **Lane page (`#/projects/:id`) = one terminal tab.** Single scrolling page,
  no sub-tabs. Anatomy top→bottom:
  1. **Header:** name, badges (state, branch, dirty/clean, verification, last
     commit), controls: Pause/Resume lane, Stop current execution.
     Global pause stays in sidebar footer.
  2. **Interventions** (only when present) — resolve/dismiss inline.
  3. **Composer — "Send a prompt"** (the core interaction, §5.2).
  4. **Terminal:** live output panel (existing `OutputPanel`) titled with the
     current/last execution's work name + model; execution picker = compact
     recent-executions list beside/above it (click to view that output).
  5. **Queue ("Up next in this tab"):** unified ordered list (plan tasks +
     prompt-job runs): position, label, kind, status, attempts, last progress;
     actions ↑/↓ (pending), Retry (blocked/failed), Skip, Remove.
     Completed items collapsed into a short history list.
     Plan-file quick-add stays here (detected TODO candidates + Add all),
     demoted to a small row — it is not the main interaction anymore.
  6. **Secondary grid:** Commits (parsed SHA/subject table) and Verification
     (latest run, suite table, Run now) side by side.
  7. **Settings:** collapsed `<details>` "Workflow settings" containing the
     stage/prompt editor (harvest from the draft in §4). Closed by default.
- **Prompts page (`#/prompts`) = prompt library.** Project picker at top
  (jobs are stored per project today), job cards with Run/Edit/Pause/Delete,
  create/edit via one editor form, "Add built-in jobs" when empty, preview.
  This replaces the old Jobs tab.

### 5.2 Composer (emulates pasting into opencode)

Mode selector with three modes, one primary **Run** button (queues after
current work — say so in helper text):

1. **Continue plan** — select queued/detected plan file (or free path) →
   queues a TODO task (existing `task.create`).
2. **Prompt job** — select a saved job for this project + optional plan file +
   repeat ×N → existing `promptJob.run`.
3. **Custom prompt** — textarea (paste like a terminal), optional plan file,
   "require a commit when files change" checkbox (default on) → **new**
   backend method (§5.3).

### 5.3 Backend addition: ad-hoc prompt tasks

Small, mirrors `runMaintenance` without a job row:

- `tasks/service.ts`: `createPromptTask(projectId, {prompt, planPath?, requireCommit?, name?})`
  → inserts `kind:'maintenance'`, `maintenanceJobId:null`,
  `path = planPath || name || 'One-off prompt'`,
  `meta = {promptJobName: name ?? 'One-off prompt', promptOverride: prompt, requireCommit}`.
- `prompts/build.ts`: `maintenance.prompt` var = `task.meta.promptOverride ?? job.prompt`;
  `task.plan` logic already handles plan paths for maintenance tasks.
- `git/associate.ts`: `requireCommit(task)` returns `false` when
  `task.meta.requireCommit === false` (check meta before job lookup).
- `shared/types.ts`: `TaskMeta += {promptOverride?: string; requireCommit?: boolean}`.
- WS: `'task.createPrompt'`.
- Test: createPromptTask queues, executes with scripted adapter, prompt text
  reaches the adapter, completes, commits associate as usual.

No schema migration needed (meta is JSON). No new tables.

### 5.4 Routing/layout notes

- `App.tsx` routing is hash-based (`useHashRoute`, `/:projectId` match).
  Lane = single page, so sub-tab deep links are **not** needed; keep
  `#/projects/:id` and drop any `/queue|/jobs|…` suffix handling.
- Sidebar project links: active state via `route.startsWith('/projects/'+id)`.
- Add CSS for: lane cards grid (overview), `.composer`, `.queue-list` rows,
  `.terminal` panel reuse of `.output`, `.field-grid`, `.save-bar` (sticky),
  `.primary` button, `<details>` settings. Keep plain CSS (no Tailwind).
- Harvest from draft (§4) if present: `JobEditor` component, sectioned
  Settings form, `EMPTY_JOB`, run-bar labelling.

## 6. Implementation steps (in order)

> Superseded — all steps completed. See the Implementation progress sections below and `TODO.factory.3.md`.

1. [ ] Commit the `realtime.ts` crypto fix alone.
2. [ ] Backend §5.3 (ad-hoc prompt tasks) + test. `pnpm exec tsc --noEmit`.
3. [ ] Dashboard CSS additions (§5.4). Keep classes semantic, reuse `.panel/.stack/.row/.badge`.
4. [ ] Sidebar: add **Prompts** nav item; project links get state dot
       (state → dot class) and active via `startsWith`.
5. [ ] Overview: replace `ProjectRows` table with lane cards (§5.1):
       badges, current work from `currentExecutionId` + task lookup, next
       pending task label, branch/dirty/last-commit via existing
       `project.git` request per card, verification badge from snapshot.
6. [ ] Prompts page: route `#/prompts`; project picker (`<select>` of projects);
       job cards + `JobEditor` (create/edit), Run (with shared plan/repeat bar),
       Preview, Pause/Enable, Delete, seed built-ins. Data: snapshot
       `maintenanceJobs` filtered by selected project; models from snapshot.
7. [ ] Lane page rewrite (`ProjectPage`): header, interventions, composer
       (§5.2, three modes), terminal + execution picker, queue list,
       commits+verification grid, collapsed workflow settings (`<details>`).
       Delete the tab state machine and old `Queue` component usage
       (fold its candidate/add logic into the queue panel).
8. [ ] Workflow settings content: reuse sectioned form (Prompts / Stages /
       Limits, sticky Save). Per-prompt Load built-in / Clear / Preview;
       variables inside `<details>`.
9. [ ] Remove now-dead code (old tab components, unused CSS). Surgical only —
       do not refactor backend while redesigning UI.
10. [ ] Verify (§7), update this plan's checkboxes as you go, update
        `factory/README.md` dashboard description, commit per step or per
        coherent chunk. **Never run soak. Never touch real repos.**

## 7. Validation checklist

> Superseded — all validated (tsc, builds, 66 tests, fake + real-model toy, screenshots). See progress sections.

- [ ] `pnpm exec tsc --noEmit` clean.
- [ ] `pnpm dashboard:build` succeeds.
- [ ] `pnpm factory:test` — 62+ passing incl. new ad-hoc prompt test.
  (Batch test runs; the operator's prompts say minimise redundant executions.)
- [ ] `pnpm factory:toy` passes (fake agent). Optional real-model pass with
      `TOY_MODEL='nvidia/nvidia/nemotron-3-ultra-550b-a55b'` + `TOY_TIMEOUT_MS=600000`.
      Prefer extending the toy flow if composer paths need coverage: register →
      `task.createPrompt` → completes + commits.
- [ ] **Screenshot review** (operator's UI prompt demands it): start a seeded
      temp instance (`DISABLE_PORTFOLIO_SYNC=true`, temp DB/port, toy repo via
      `project.register`, seed jobs, queue tasks, set custom stage prompts),
      then headless Chromium (`/usr/bin/chromium`) screenshots of Overview,
      one Lane, Prompts page at desktop width. Read the PNGs, fix layout
      disasters (overflow, cramped buttons, walls of controls), re-shoot.
- [ ] Insecure-context check: dashboard served via LAN IP must show no
      `crypto` errors (covered by the §4 fix; sanity-check console via
      headless `--dump-dom`/screenshot flow is not enough — at minimum confirm
      no `randomUUID` references remain: `grep -rn randomUUID factory/apps/dashboard/src` → none).

## 8. Pilot criteria (operator decides when code is proven)

Dashboard is ready for one real-project pilot when: a fresh operator can, from
the Lane page alone, (a) see what the tab is doing now, (b) paste/run a prompt
in under three clicks, (c) see what runs next, (d) stop it, (e) see the commit
and verification result — without opening Settings. Pilot = smallest repo,
clean tree, current branch, one queued plan file, operator watching.

## 9. Explicitly deferred (non-essential)

Multi-hour soak (operator-gated), off-machine backups, restore command,
indexed event search, delta snapshot patches, Tailwind, cron schedules for
prompt jobs, per-project model overrides, multi-tab split view side-by-side
(lanes are switchable; simultaneous multi-lane view is a later step if wanted).

---

## Implementation progress (2026-12-13, fresh session)

Architecture revised first (see §5 notes): one composer box instead of three
mode forms; two-column lane (terminal+queue left, composer+status right);
Overview cards from snapshot only (git detail stays on the lane).

- [x] Crypto fix committed (`8c8fe10`).
- [x] Backend: `task.createPrompt` — ad-hoc prompt tasks with snapshot text,
      plan file, repeat, require-commit; `maintenance.prompt` now substitutes
      variables inside job text (two-pass render — real bug found by test).
      Behaviour-level test only (no brittle exact-string assertions, per operator).
- [x] Lane page: header badges, composer (Continue plan / Prompt job / Custom,
      one textarea), live terminal with execution picker, unified queue,
      "This tab" status rail (branch/dirty/last commit/tests), commits +
      verification grid, workflow settings in collapsed `<details>`.
- [x] Prompts library page (`#/prompts`): per-project job cards, editor,
      preview, seed built-ins. Sidebar projects are tabs with state dots.
- [x] Verified: `tsc`, dashboard build, headless-Chromium screenshots of
      Overview/Lane/Prompts (real-time CDP check confirmed branch/last-commit
      panel; virtual-time screenshots can starve the git-status request —
      artifact, not a bug).
- [ ] Operator pilot on one real project (smallest repo, clean tree).
- [ ] `pnpm factory:toy` re-run after UI changes (backend paths unchanged;
      run when convenient — not a soak).

**Tests:** 63 passing.

---

## Iteration 3 — Progressive disclosure lane + populated Prompts page (2026-12-13, operator feedback)

Operator feedback after lane redesign (`b139d84`): *"It's getting better but
still needs a lot of work. I appreciate emulating the terminal feel by showing
the output prominently. Maybe most of the other controls can be progressively
disclosed to keep it simple and clean, without sacrificing capability. The
Prompt page is mostly empty; see my prompts [Google Doc]."*

Continue in a fresh session from this section. Constraints in §2 still apply
(no real repos, no branches, no soak, toy-only validation, loose tests).

### Diagnosis

- **Lane still control-heavy:** at 1600×1100 the first screen shows header
  badges/buttons, interventions table, execution picker, terminal (good),
  queue table with per-row buttons, composer rail, full status rail.
  Terminal is present but everything competes with it.
- **Prompts page looks empty on real projects:** jobs are stored per project;
  the operator's 6 real projects have zero seeded jobs, and the page's picker
  defaults to one empty project. The operator's own prompts (Google Doc,
  7 blocks, unchanged) exist only as seed constants
  (`apps/backend/src/prompts/seeds.ts`, 5 distilled jobs) — invisible in the UI
  until someone clicks "Add built-in jobs" per project.

### Target: terminal-first lane, everything else disclosed

Default lane viewport (1600×1100) must show, top→bottom, **only**:

1. Compact header row: breadcrumb+name (small), state badge, branch, dirty/clean,
   tests badge, last-commit short SHA; right side: Stop (when running),
   Pause/Resume. No large title block.
2. Interventions — **only when present** (unchanged, stays prominent).
3. **Terminal panel, dominant**: header row = work label + model + execution
   picker (compact `<select>`, no separate labelled block); output `<pre>`
   tall (flex-grow, min ~420px).
4. **Composer input bar directly under the terminal** (like a terminal prompt
   line): source segmented control (Continue plan / Prompt job / Custom),
   prompt textarea (2–3 rows), primary **Queue run** button.
   Secondary composer fields (plan file for prompt modes, repeat,
   require-commit) live in a collapsed **Options** `<details>` inside the bar.
   Plan-mode plan-file input stays visible in plan mode (it *is* the prompt).
5. Everything else **collapsed by default**, reachable in ≤2 clicks:
   - Queue → collapsed strip under composer:
     "Up next: `<next label>` · N queued · M done" with expand chevron;
     expanded = existing queue table (reorder/retry/skip/remove, add-plan row).
   - Tab status rail ("This tab" kv list) → merge into header badges +
     a collapsed "Tab details" `<details>` (progress, model, language,
     last error, timestamps). Delete the always-visible rail.
   - Commits + Verification → two collapsed `<details>` panels side by side
     (or stacked), summary line visible when closed
     (last commit subject; tests badge + time + Run now button stays visible
     in the Verification summary row).
   - Workflow settings → already collapsed `<details>`; keep.

Capability audit (confirm none lost): start/pause/resume/stop lane, stop
execution, send plan/job/custom prompts with plan+repeat+require-commit,
queue reorder/retry/skip/remove, add-plan candidates, execution picker,
output live stream, resolve/dismiss interventions, verification run-now +
suite table, commits list, workflow prompt/stage/limit editing, unregister.
Two-column `.lane-grid` is retired; single column, terminal-first.
Mobile: same stack, terminal min-height smaller.

### Target: Prompts page populated from the operator's prompts

Page structure (top→bottom):

1. Header: "Prompt library" + project picker (existing) +
   **"Add all built-ins to <selected project>"** button — always visible,
   not only when the project has zero jobs.
2. **Built-in templates section (always populated):** the 5 distilled
   prompts from the operator's Google Doc (Implement plan; Refactor and
   clean up; Profile hot paths; Complete planned architecture; UI/UX audit
   and polish — texts in `prompts/seeds.ts`). Each template card: name,
   description, Preview (rendered prompt text), **Add to project** button
   (creates the job for the selected project; becomes "Added ✓" disabled
   state when that project already has a job with that name).
   Backend: expose seeds via WS, e.g. `promptJobs.builtins` returning
   `BUILT_IN_PROMPT_JOBS` (name/description/prompt). No DB change.
   Note: the doc's 7 blocks contain two near-duplicate pairs
   (2× Implement-plan, 2× Refactor/cleanup); the 5 distilled seeds are
   intentional — do not add duplicates unless the operator asks.
3. **Jobs for selected project** section below (existing cards/editor):
   empty state now points upward ("Add a built-in above or create your own")
   instead of a blank panel. Keep create/edit/preview/run/pause/delete.

Decision recorded: do **not** auto-seed jobs at registration. Templates +
one-click add keeps projects clean and makes the library visible first.

### Implementation steps (fresh session, in order)

1. [x] Backend: `promptJobs.builtins` WS method + loose behaviour test
       (returns ≥5 templates with non-empty prompts; no exact-text asserts).
2. [x] Prompts page: templates section (§ above) + always-visible
       add-all button; wire Add-to-project to `promptJob.create`
       (schedule `manual`, `requireCommit: true` — match `seedPromptJobs`).
3. [x] Lane progressive disclosure: restructure `ProjectPage` per target
       above (compact header, terminal-first, composer input bar with
       Options `<details>`, collapsed queue/commits/verification/details).
       Reuse existing components/handlers (`OutputPanel`, `Composer` logic,
       `QueuePanel`, `Settings`); move, don't rewrite behaviour.
4. [x] CSS: terminal flex height, composer bar, collapsed strips/summaries;
       retire `.lane-grid`/rail styles. Plain CSS only.
5. [x] Screenshot acceptance (seeded temp instance, real-time CDP wait —
       virtual-time screenshots starve `project.git`):
       lane default view shows header+terminal+composer above fold with
       queue/commits/settings collapsed; Prompts page shows templates
       without any clicking/seed state. Fix layout disasters, re-shoot.
6. [x] `tsc` + dashboard build + targeted tests only (avoid brittle/full
       reruns unless backend touched; one full run before commit is fine).
       Update this plan's checkboxes as you go; commit; never run soak,
       never touch real repos.

### Acceptance criteria

- Operator opens a lane and immediately sees: what is running, its output,
  and where to type the next prompt. Everything else is one click away.
- Operator opens Prompts on a fresh project and immediately sees their own
  five prompts, ready to add/run — page is never "mostly empty".
- No capability from the lane-redesign commit (`b139d84`) is lost.


### Iteration 3 + quick prompts — implementation progress (2026-12-13, fresh session)

- [x] Backend: `promptJobs.builtins` (+ `promptJob.builtins` alias) returns the 5 built-in templates from `prompts/seeds.ts`; no DB change, no auto-seeding at registration.
- [x] Backend quick prompts: `QUICK_PROMPTS` in `prompts/seeds.ts` (`Summarize status`, `requireCommit: false`, read-only prompt using `{{git.branch}}`/`{{git.status}}`/`{{git.recent}}`); WS `prompt.quickList` (+ `quickPrompt.list` alias).
- [x] Backend: `task.createPrompt` accepts `front: true` — pending tasks shift back by `repeat`, new tasks take the vacated front positions in order.
- [x] Prompts page: built-in templates section always populated (name, description, Preview via `prompt.preview`, Add to project → `promptJob.create` manual/requireCommit, “Added ✓” disabled when present); “Add all built-ins to <project>” always visible in the header.
- [x] Lane progressive disclosure: compact header (badges + quick-prompt button + Start/Pause-Resume/Stop), dominant terminal with compact execution picker in its header, composer input bar directly below (plan/repeat/require-commit in collapsed Options for prompt modes), collapsed queue strip (“Up next: …”), collapsed Commits/Verification side by side (Verification Run now stays in the summary row), collapsed Tab details, collapsed Workflow settings. Two-column `.lane-grid`/rail retired. Capability audit: start/pause/resume/stop, stop execution, all three composer modes, queue reorder/retry/skip/remove, add-plan, execution picker, interventions, verification run-now + suites, commits, workflow editing, unregister (in Settings) — none lost.
- [x] Quick prompt UX: `▶ Summarize status` in the lane header; click = `task.createPrompt {front:true, requireCommit:false}` → `system.resume` → `project.start`; terminal auto-switches to a newly running execution; blocked lane surfaces the queue-and-wait note.
- [x] Toy: `toy-opencode.mjs` gained a read-only mode for “do not edit” prompts (prints branch/clean/last commits/TODO files + 3 next steps, writes/commits nothing); `toy-smoke.ts` extended to assert builtins + quick-list exposure and the full button-equivalent path (task completes, output mentions branch + TODO, HEAD unchanged, tree clean). Real-model pass then run: `TOY_MODEL='nvidia/nvidia/nemotron-3-ultra-550b-a55b' TOY_TIMEOUT_MS=600000 pnpm factory:toy` — overall `ok:true`; Nemotron completed the TODO + prompt-job tasks (committed its own slices), finished clean, then the quick-prompt path completed with branch/TODO summary output, HEAD unchanged, tree clean.
- [x] Verified: `tsc --noEmit` clean; `pnpm dashboard:build`; `pnpm factory:test` **66 passing** (2 new prompt-jobs tests: builtins/quick exposure, front ordering); `pnpm factory:toy` (fake agent) passes incl. quick-prompt checks; no `randomUUID` uses remain in dashboard src.
- [x] Screenshots (seeded temp instance, real-time CDP, 1600×1100): Overview, Lane (header + terminal + composer above fold; queue/commits/verification/settings collapsed), Prompts (5 templates visible with zero jobs seeded), and Lane after clicking ▶ Summarize status (terminal auto-switched, summary output visible) — repeated with the real Nemotron model on a fresh temp repo: terminal shows the model inspecting the repo and printing a Repository Status Summary (purpose, branch `factory`, clean, only commit `db7bc84`, TODO table), Commits strip unchanged (no commit by the summary run), TODO-next still queued. No layout disasters; no fixes needed beyond the shipped CSS.
- [x] Pre-test UI polish (2026-12-13): Overview now leads with project lane cards (model identifier on the current-work line) above Preflight/Backups; terminal output strips ANSI escapes in the dashboard store (real-agent output no longer shows `[0m` garbage); live terminal follows output while running; execution picker labels shortened (time-only, `done`) and widened; Stop hides when idle; queue strip affordance reads “expand”; sidebar stats grammar/spacing fixed; mobile: terminal head stacks with full-width picker, sidebar stats no longer collide. Re-screenshotted desktop + mobile (390px) + expanded queue — clean.
- [x] UI/UX enhancement pass (hacker dark, minimalist): shared `stateDot` color-coding (green pulsing run / amber paused / cyan idle / red blocked) with sidebar legend; status badge icons (✓/▶/⚠/✗/⏸/○) + tinted badge backgrounds; nav/composer/control mnemonics (⌂ ⌘ ≋ ⬢, ▸/⌘/✎ modes, ▷/▶/⏸/⏹ lane controls, ⎇/✓/▤/⚙ summaries); hover lifts on lane cards/nav, focus-visible rings, smooth button transitions, styled terminal scrollbar, `prefers-reduced-motion` respected. Manual-workflow bridge: ⌘↵ queues from composer, empty-queue/no-project copy teaches “paste prompts like opencode; factory queues and logs”, control tooltips. Desktop + 390px screenshots re-verified.
- [x] Responsive/proportional + docking pass: `styles.css` has **zero `px`** — all lengths in rem/em/vw/%/clamp/dvh (sidebar `clamp(11rem,17vw,15rem)`, fluid type via clamp, auto-fit grids with `minmax(min(100%,…),1fr)`, breakpoints at 68.75em/62.5em/40em, 2.75rem touch targets on small screens, scrollable tables on phones). Docking considered (dockview/react-grid-layout rejected: new dependencies + drag-grid complexity disproportionate for a single-operator LAN dashboard) — instead a native dock system: lane panels (Terminal, Composer, Queue, Commits & Verification, Tab details, Workflow settings) reorder via ⛶ Layout mode (drag grip ⤢ or ↑↓ buttons, touch-friendly), persisted per-device in `localStorage` (`factory-lane-order`), with Reset layout. Verified by CDP: move Terminal down → order `composer,terminal,…` survives reload; desktop + 390px screenshots clean.
- [x] Terminal-parity enhancement: global keyboard workflow (`/` focuses composer, `Alt+1…9` switches lanes in sidebar order, `?` opens a shortcuts help overlay, `Esc` closes — verified live via CDP Alt+1 navigation); terminal header gains wrap/scroll toggle, live elapsed timer while running and final duration after, and the OpenCode session id in Tab details as a bridge back to a manual terminal session; Overview gains a collapsed “＋ Register a repository” form (path-only `project.register`, re-register updates detected info) so any repo can join its lane without portfolio sync.
- [ ] Operator pilot on one real project (smallest repo, clean tree) — the remaining gate before real use. Suggested first click: ▶ Summarize status.
- [x] Optional real-model toy pass: `TOY_MODEL='nvidia/nvidia/nemotron-3-ultra-550b-a55b' TOY_TIMEOUT_MS=600000 pnpm factory:toy` — passed (`ok:true`), incl. quick-prompt checks.

#### Quick prompts — one-click confidence checks (operator requirement, 2026-12-13) — IMPLEMENTED

Implemented as specified below: backend `QUICK_PROMPTS` registry (`prompts/seeds.ts`, exposed as `prompt.quickList` / `quickPrompt.list`), `task.createPrompt` gained `front: true` (shifts pending work back, repeat order preserved), lane-header `▶ Summarize status` button queues front + `system.resume` + `project.start`, terminal auto-switches to a newly running execution, blocked lanes show the queue-and-wait helper text/tooltip. Fake-agent and real-model (`TOY_MODEL='nvidia/nvidia/nemotron-3-ultra-550b-a55b'`) `pnpm factory:toy` passes both extended and passing (see progress below).

Operator: *"I should be able to click a button to run a prompt like
'Summarize status' in an idle project and see immediate results — without
having to be in a workflow state, etc. This will help show me it's working
properly and will begin to give me confidence in automated work."*

(Note: a prototype was implemented in-session, then reverted at the
operator's direction — plan only. Spec below is the agreed build.)

Design:

- **Lane header quick-action button: "▶ Summarize status"** (primary style),
  visible without opening composer/settings. One click, no mode picking.
- Behaviour on click, in order: queue a front-of-queue one-off prompt task
  (`task.createPrompt` with `front: true`, `requireCommit: false`,
  name `Summarize status`), then `system.resume` + `project.start`.
  The operator should never have to know about paused/system state.
- Prompt text (read-only; lives in dashboard constants or a backend
  quick-prompt registry — decide in session, prefer backend
  `QUICK_PROMPTS` so Prompts page/templates can reuse it):
  summarize project purpose, branch + dirty files, last commits, plan/TODO
  files and what remains, how tests run, obvious blockers; end with
  3 next steps. Explicitly: no edits, no commits.
- Terminal auto-switches to the running execution (selection preference:
  currently-running execution beats a previously viewed one).
- Completion: maintenance-style (one execution = done); clean tree passes
  commit check regardless (read-only).
- Generalise as data, not special-case code: a small quick-prompt list
  (`Summarize status` first; candidates later: `Run tests`, `What changed
  since yesterday`) rendered as header buttons. Each entry:
  `{name, prompt, requireCommit}`.
- Blocked-lane caveat: if the lane is `blocked` (open intervention), the
  button queues but cannot run until resolved — surface that state in the
  button tooltip/helper text rather than silently queueing.

Acceptance (toy only, real model):
`TOY_MODEL='nvidia/nvidia/nemotron-3-ultra-550b-a55b' pnpm factory:toy`
extended (or a sibling smoke) clicks the equivalent API path
(`task.createPrompt` front + resume + start) against an idle toy project
and asserts: execution starts without manual system/project resume steps
in the test script beyond the button's own calls, terminal output contains
a readable status summary (branch/commit/TODO mentions), task completes,
tree stays clean, no commit was required or made by the summary run.
Screenshot: lane with Summarize output visible in the terminal. (Done twice via actual UI button clicks: fake agent, and real Nemotron model — see progress above.)
