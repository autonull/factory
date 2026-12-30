# OC_TODO8.md — OpenCode handoff: cut over to Autofactory

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-30.

> **Why this file is separate from `TODO8.md`:** `OC_TODO8.md` is the briefing
> and context for a fresh OpenCode session (including the deferred roadmap).
> It is **not** a factory plan; `plan.ts findTodoPlans` matches `TODO*.md`, so
> the `OC_` prefix keeps it out of the factory loop. `TODO8.md` is the short,
> executable checkbox plan in this repo that autofactory's `continue-plan-loop`
> consumes. Create/update `TODO8.md`, run it, and tick slices as they are
> verified.

---

## 1. Mission

Autofactory v1 is complete and self-hosting. Your job is to **finish the
cutover from factory2 to autofactory** and then complete the deferred work in
priority order (starting with `TODO8`).

- Use **autofactory**, not factory2, for all new development.
- Use only model `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.
- Keep plans short; ship small verified slices.

---

## 2. Current state (facts)

- Repo: `/home/me/bizagent/autofactory` (git branch `main`; see `git log -1`).
- Tests: `pnpm verify` = `tsc --noEmit && vitest run` → currently **28 files,
  169 tests**, all green.
- Completed plans in this directory: `TODO5.md` (14/14), `TODO6.md` (4/4),
  `TODO7.md` (3/3), all checkboxes ticked.
- Self-host was proven: runtime data holds project `autofactory`, objective
  `complete-todo7` = **achieved** (report at
  `data/projects/autofactory/objectives/complete-todo7/report.md`, model
  nemotron, session persisted).
- Runtime data (`autofactory/data/`, gitignored):
  - `models.json` contains nemotron; `data/projects/autofactory/...`.
- Tools:
  - CLI: `cd autofactory && pnpm factory ...` (`init`, `objective`, `run`,
    `status`, `list`, `serve [--port 8093]`).
  - UI: `pnpm factory serve --port 8093` → `http://127.0.0.1:8093`
    (`/dashboard`, `/health`, `/projects`, WS `/ws`).
- Legacy state still in place (to cut over in TODO8):
  - **factory2 server still runs on port 8092** (`http://localhost:8092`);
    `factory2/` and `factory-archive/` are reference only.
  - Root `/home/me/bizagent/package.json` still points `factory*` scripts at
    `factory2`.
- Model policy: only `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.
  `data/models.json` has it enabled; `AUTOFACTORY_MODEL` env can override.
  In factory2's model queue, other models were disabled; in autofactory only
  this profile exists. Do not switch providers/models.

### Architecture map (concise)

All core in `packages/core/src/` (flat modules):

| Module | Role |
|---|---|
| `types.ts` | zod schemas/constructors: Project, Objective (`planPath`, `sessionId`, `sessionDispatch`, acceptance, budget, autonomy), FlowRun/StepRun, Policy/Grant/Dial/ControlModel, Observation, Decision, Usage, ModelProfile |
| `store.ts` | atomic JSON + JSONL logs, per-objective logs, `onEvent` hook, layout |
| `events.ts` | in-process bus wired to `store.onEvent` (feeds WS) |
| `flow.ts` | flow engine handlers: `probe`, `cmd`, `gate`, `emit`, `lm`; policy snapshot/`authorize()` enforcement; budget check |
| `flows.ts` | built-in `verify` flow; `tscCommand` |
| `plan.ts` | TODO checkbox parsing/progress; `findTodoPlans` (`TODO*.md`) |
| `probes.ts` | probe registry; auto-detect package.json scripts (`pnpm run <name>`), `plan.progress` |
| `prompts.ts` | `continue-plan` + `continue-plan-delta` templates |
| `opencode.ts` | `opencode run --format json` adapter: stream, session, tokens, timeout, error classification (`context` etc.) |
| `models.ts` | `loadModels`/`saveModels`/`seedModels`, resolve, cooldown router |
| `planloop.ts` | `continuePlanLoop`: LM → plan.progress loop; delta prompts, guard, timeout/context retry, session dispatch, usage/observations/report |
| `guards.ts` | self-grading guard (no unchecking/removing plan items, no deleting/shrinking tests) |
| `evaluation.ts` | acceptance evaluation from observations (`pass` op-aware) |
| `reports.ts` | writes `report.md` |
| `runner.ts` | FIFO runner, cancellation via AbortController, heal, waitForStop |
| `server.ts` | Fastify HTTP/WS RPC + dashboard; starts Runner; model RPCs; project.info (git/todo/plan progress) |
| `dashboard.html` | single-file vanilla UI: Projects/Add project/New objective/live output/Retry/Stop/Remove/Models/Activity |

CLI: `apps/backend/src/main.ts`. Tests: `tests/` (`ui.test.ts`,
`server.test.ts`, `runner.test.ts`, `planloop.test.ts`, `d1/d2/d3/m5/m6`...).
Runtime layout: `data/` (ignored). See `autofactory/README.md`.

### Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify                       # the acceptance gate
pnpm factory serve --port 8093    # UI + WS RPC + runner
pnpm factory status autofactory <oid> --json
pnpm factory list
```

Queue a plan objective and run it with autofactory itself (recommended):

```bash
cd /home/me/bizagent/autofactory
pnpm factory objective autofactory todo8 "TODO8 cutover" --plan TODO8.md --probe verify
AUTOFACTORY_MODEL=nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b \
  pnpm factory run autofactory todo8
```

Or use the dashboard's **New objective** form (plan path `TODO8.md`, probe
`verify`). Do not reuse an existing objective id; `task.add` over RPC rejects
duplicates and writes ticked state where the factory loop reads it.

---

## 3. Ground rules

- Read `autofactory/AGENTS.md` first. Follow it, including:
  - one slice per commit; do not start the next until `pnpm verify` is green;
  - add/update tests for every change; **never weaken/delete tests or edit
    acceptance to make it pass**;
  - flat modules; zod v4 defaults in constructors (no `.default()` on schemas);
  - commit messages via a file + `git commit -F` when backticks appear;
  - stay inside `autofactory/` except the explicit root cutover files in TODO8;
  - no push, no external communication.
- Plans must stay small: `TODO8.md` ≤ ~120 lines, checkboxes that each take one
  verified commit. Avoid giant TODO4-style design docs; the code and tests are
  the spec.
- Every UI/API change gets: server test + `pnpm verify` + a short manual smoke
  (`pnpm factory serve`; curl/WS or browser).
- Commit after each slice; leave the tree clean; tick the checkbox in
  `TODO8.md` in the same commit.
- If something is ambiguous, choose the smallest change consistent with this
  document and note the decision in the commit body.

---

## 4. TODO8 scope — cutover + legacy parity close-out

Gaps remaining before declaring factory2 retired:

### A1 — Free-form prompt objectives + builtin prompt flow
- Add `prompt?: string` to `ObjectiveSchema`/`Objective` (`types.ts`) and
  constructors.
- Add a built-in prompt flow (or dynamic FlowDef) that runs the existing `lm`
  step with `config.prompt` (the handler already supports `config.prompt`,
  sessions, provenance, streaming). For example `flows.ts`
  `builtinPromptFlow(prompt)` = one `lm` step; optionally an `emit`/report.
- Runner (`runner.ts`) and CLI `run` (`main.ts`) select this flow when
  `objective.prompt` is set (otherwise `planPath` → continue-plan-loop, else
  verify). Set objective status `achieved` when the lm step completes, `failed`
  on error.
- CLI: `pnpm factory objective <pid> <oid> "<title>" --prompt "..."`
  (and `--preset <id>` if presets wired). Reject/specify precedence between
  `--plan` and `--prompt`.
- Server `task.add` accepts `prompt`; UI New objective gets a prompt textarea
  (and/or preset select). Persist prompt on objective.
- Tests: runner/CLI with fake opencode (`tests/fixtures/fake-opencode.mjs`);
  server RPC creates prompt objective; dashboard marker.

### A2 — Prompt presets (port from factory2)
- Source of exact templates: `factory2/packages/core/src/presets.ts`
  (`continue-plan`, `continue-plan-agents`, `refactor`, `cleanup`, `profile`,
  `revise-plan`, `ui-ux`). Port/adapt them to autofactory's `AGENTS.md`/plan
  conventions.
- Expose presets (`PROMPT_PRESETS` in `prompts.ts` or module) via a server RPC
  `prompt.presets` and CLI `--preset <id>` / UI select; `{{plan}}` substitution
  for plan presets. Keep the existing `continue-plan`/delta loop behavior.
- Tests: presets list shape; render substitutes `{{plan}}`; UI marker.

### A3 — Model discovery and edit (Models page completeness)
- `models.json` entries already support quality/priority/enabled/price/context.
  Add server RPCs:
  - `model.fetch` — list available model ids from the real `opencode` CLI
    (`opencode models` prints `provider/model` lines; filter by optional
    `provider`). Stub the binary via PATH in tests. (factory2 used
    `opencode api GET /api/model?providerID=...`; either works.)
  - `model.update` (quality/priority/provider/price/contextWindow) and
    `model.reorder` (ordered ids → priority). Persist via `saveModels`-style
    write; validate with `ModelProfileSchema`.
- UI Models view: fetch/select an id to add, edit quality/priority, show
  cooldown; keep add/enable/remove.
- Tests: temp models.json edit/reorder; fetch parsing with a stub binary;
  dashboard markers.

### A4 — Context-threshold auto-fresh (optional if cheap)
- factory2 had `contextThresholdPercent` + `contextWindowTokens` to switch to
  fresh/delta; autofactory has delta prompts + context-error recovery already.
  Add only if simple: read tokens from adapter result/model contextWindow; when
  exceeded, next iteration uses fresh session (plan state is on disk). Else
  defer to TODO9+ and say so.

### A5 — Cutover
- Root `/home/me/bizagent/package.json`: repoint `factory*` scripts to
  autofactory, e.g.:
  - `"factory": "pnpm --dir autofactory factory"`
  - `"factory:dev": "pnpm --dir autofactory factory:dev"` (add script)
  - `"factory:test": "pnpm --dir autofactory test"`
  - `"factory:test:unit": "pnpm --dir autofactory test"`
  - `"factory:test:integration": "pnpm --dir autofactory test"`
  - `"factory:typecheck": "pnpm --dir autofactory typecheck"`
  - add `"factory:serve": "pnpm --dir autofactory factory serve"`
  - add `"factory:verify": "pnpm --dir autofactory verify"`
  (check actual root scripts before editing; keep unrelated ones such as
  `verify`/`report` for the grant workspace intact).
- Update `autofactory/README.md`/`AGENTS.md` with the cutover note
  (factory2 is reference only).
- Stop the legacy factory2 server on 8092 once no tasks are queued/running;
  leave `factory2/` and `factory-archive/` on disk as reference (do not delete
  until TODO8 is verified).
- Optionally add a short reference note in `factory2/README.md` that
  autofactory is the active tool.

### A6 — Verification & handoff
- `pnpm verify`; UI smoke via `pnpm factory serve` (health, dashboard, WS RPC:
  project.info/run.list/observation.list/report.read/model.list); self-host run
  of TODO8 (objective + `continue-plan-loop` or checklists) ends `achieved`.
- Update `README.md` and this handoff/generate the next
  `OC_TODO9.md` from the roadmap below.

**Draft `TODO8.md` checkbox list** (create in `autofactory/`, keep the checkbox
grammar exactly `- [ ] text` with a space after `]`):

```markdown
- [ ] A1 Prompt objectives + builtin prompt flow (types, flows, runner, CLI, server, UI, tests)
- [ ] A2 Port prompt presets (prompt.presets RPC, --preset, UI; tests)
- [ ] A3 Model discovery/edit RPCs + Models UI (model.fetch/update/reorder; tests)
- [ ] A5 Cutover: root scripts -> autofactory, docs, stop factory2 (reference only)
- [ ] A6 Verification: pnpm verify + UI smoke + self-host TODO8 achieved; update README
```

---

## 5. Deferred roadmap (after TODO8 is green)

Create `OC_TODO9.md` + `TODO9.md` etc., using the same short-plan loop. Order
by value; do not batch phases into one giant plan.

### TODO9 — Autonomy that bites (P1)
- `policy.ts` already has grants, L0–L5 presets, dials,
  `compileControlModel`, `resolvePolicy`, `authorize`; `flow.ts` snapshots
  `compileControlModel(autonomy)` into `FlowRun.policy`, enforces `cmd.exec`
  allowlist and `lm` post-run `repo.write` diff scope. Dials are not yet wired.
- Implement runtime effects:
  - `thrift` routing modes in `models.ts`/planloop: `priority` (current),
    `frugal` (cheapest above a manual quality floor), `balanced` (quality per
    cost), `quality` (highest quality within budget). Use `ModelProfile`
    quality/price; filter by enabled/budget/context.
  - `rigor` → required probes before completion (`typecheck` / `test` / `lint`);
    `oversight` → gate set; `exploration`/etc. can stay as accepted config
    until used.
  - UI: preset selector (`interactive/balanced/flow/overnight`), show effective
    grants/dials; objective override.
- Acceptance: tests per routing mode + dial effect; UI selector persists on
  objective/project; `pnpm verify`.

### TODO10 — Gates, proposals, per-project Inbox (P2)
- `human`/async gate step (flow.ts + runner): pause flow (`awaiting`) and let
  the runner continue other objectives; record pending item; resume via RPC/UI.
- Proposal store (`Proposal` schema exists): pending/accepted/rejected; UI
  Inbox per project; accept/reject RPC; actor/reason audit; rejections become
  feedback.
- Contract locks/ceilings: reject agent writes that weaken acceptance/budget/
  grants/ceilings; project `maxAutonomy`/`push: false`.
- Acceptance: gate pause/resume tests; proposal lifecycle tests; inbox scoped
  per project; no auto-decide/expire.

### TODO11 — Artifacts, reports, feedback (P3)
- Artifact metadata registry (`Artifact` schema exists, `artifacts.jsonl` logs);
  durable repo paths from project config; scratch vs durable; keep/discard
  curation; video never committed; retention.
- Screenshot probe (optional Playwright) and report packet improvements
  (probe before/after, diffstat, budget/usage, artifacts); report rendering in
  UI.
- Feedback (`Feedback` schema exists): review card/verdicts, implicit signals,
  feedback → prompt context ingredient.

### TODO12 — Trajectory / supervise (P4)
- Trajectory summary builder; no-progress/repeat-failure detectors; bounded
  retry/replan/backtrack/degrade rules; `supervise` flow (deterministic
  baseline, optional contracted LM replan).
- Branch/worktree experiments last (isolation, compare by probes, keep/discard
  decision evidence). Keep single-threaded and bounded.

### TODO13 — Hardening & archive (P5)
- Preflight (git/opencode/disk/writable data dir/artifact path guards), log/run
  retention, cleanup, docs. Archive factory2/factory-archive as reference;
  autofactory is the single active tool.

Reference for full vision (not a mandate to build all at once):
`factory2/TODO4.md` (metamodel, autonomy/dials, gates/proposals, artifacts,
trajectory) and `factory2/TODO5.md` (`autofactory/TODO5.md`) for what v1
already covers.

---

## 6. Definition of done for this handoff

- `TODO8.md` (and any later plans) all checked; `pnpm verify` green; working
  tree clean.
- UI smoke passes: Projects/Add project/New objective/prompt presets/Models
  fetch+edit/Activity/live output; `pnpm factory serve` works.
- Root scripts point at autofactory; factory2 server stopped and documented as
  reference-only; `autofactory/README.md` up to date; self-host objective for
  TODO8 reached `achieved`.
- Update this file (or write `OC_TODO9.md`) with what remains from §5 before
  ending the session.
