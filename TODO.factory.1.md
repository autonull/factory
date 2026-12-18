<!-- factory:schema: 2 -->
<!-- factory:progress: 0% -->

# Factory2 — Continuation Plan

**Base:** commit `6dfac3f` — `factory2` green (19/19 integration tests, typecheck clean).
**Audience:** fresh OpenCode session working in `/home/me/bizagent`.
**Goal:** finish the factory refactor result and land the worthwhile improvements, one small verified step at a time.

---

## 1. Where things stand

Done in prior sessions — **do not redo**:

- `7ecf836` Deleted `factory/` (v1): 195 files, ~34.7k lines removed.
- `7ecf836` Archived 55 useful modules (4,716 lines) in `factory-archive/` + `README.md`.
- `7ecf836` Root `package.json` scripts point at `factory2` (`factory`, `factory:dev`, `factory:test`, `factory:typecheck`, `factory:lab:new`, `factory:lab:accept`, `factory:vendor`).
- `081657d` Fake OpenCode answers `opencode api GET /api/model?...` for context-window lookup; the probe does not enter `FAKE_LOG`.
- `6dfac3f` Recorded a failed bulk port in `factory-archive/README.md` ("Adoption Attempt Log") and reverted to green.
- Removed 14 outdated v1 `TODO.factory.*.md` plans.

Current `factory2` layout (~5.7k lines total):

| Path | Lines | Role |
|------|------:|------|
| `packages/core/src/store.ts` | 383 | SQLite schema, events, models, snapshot |
| `packages/core/src/runner.ts` | 614 | queue, prompt, model choice, plan loop, continuation |
| `packages/core/src/adapter.ts` | 243 | `opencode run` child, JSON stream, watchdog |
| `packages/core/src/models.ts` | 34 | context-window probe (`api GET /api/model`) |
| `packages/core/src/plan.ts` | 39 | `extractPlanPath`, `reportedProgress`, `fileProgress` |
| `packages/core/src/git.ts` | 49 | TODO sequence files, branch, repo validation |
| `packages/core/src/presets.ts` | 108 | manual-workflow prompt presets |
| `packages/core/src/config.ts` | 70 | env config |
| `packages/core/src/events.ts` | 25 | in-process event bus (`eventemitter3`) |
| `apps/backend/src/handlers.ts` | 193 | WS method handlers |
| `apps/backend/src/main.ts` | 96 | Fastify + WS + static |
| `apps/dashboard/app.js` | 1907 | vanilla UI (GoldenLayout) |
| `tests/factory.test.ts` | ~640 | stateful integration suite (19 tests) |

### Baseline check (run first)

```bash
cd /home/me/bizagent/factory2
npm run typecheck          # expect clean
npx vitest run              # expect 19/19, ~15 s
cd /home/me/bizagent && node bin/verify.js   # 0 errors, 6 orphan warnings expected
```

---

## 2. Guardrails

Read `factory2/README.md`, `factory-archive/README.md` (Adoption Attempt Log) and this file first.

- After **every** work package: `npm run typecheck` clean and `npx vitest run` **19/19**. Add new unit tests separately.
- **One archived module per commit.** The bulk port failed 14/19 tests; do not repeat it.
- Prompt tasks: the last argument sent to `opencode run` must be **exactly** `task.prompt` (test `queues a prompt task...`).
- Continue loop: the continuation prompt must stay **exactly** `continue` (`continues a plan ... "continue"` filters args for it). Never append delta text to it.
- Keep `getPromptForTask` as the prompt source unless a template change explicitly preserves both points above.
- Do not add DB columns / config / tables / stores unless tests or dashboard read them. Schema growth was part of the failed attempt.
- Any fake OpenCode change goes in **all three** copies: `tests/factory.test.ts` (`FAKE`), `test-manual.mjs`, `lab/fake-opencode.mjs`.
- `opencode api GET /api/model?...` must stay out of `FAKE_LOG`; `argsLog(...)` must only contain `run` invocations.
- The UI already had a full audit pass (`4e441f4`); avoid cosmetic churn.
- Commit per package: `factory2: P<n> — <scope>`.

---

## 3. Work packages

### P0 — Guardrails: fast unit tests + test isolation

Start here: a fast regression net makes every later port safe.

- [ ] **P0.1 `tests/unit.test.ts`** — pure tests, no server, no spawn, < 2 s:
  - `createDb(tempPath)` then exercise `store.ts`: `seedModelQueue` (empty DB → priority 0..n, dedupes, ignores blanks; non-empty DB → no-op), `addModelRow` / `removeModelRow` (clears matching `projects.model`), `setModelEnabled`, `reorderModels` (validates full list, updates priorities), `setModelCooldown` / `clearModelCooldown`, `recordEvent` / `listEvents` (newest first, level/project filters, retention prune), `snapshot` shape.
  - `git.ts`: `sequenceNumberOf` (`TODO.md`=1, `TODO2.md`=2, `TODO10.md`=10, `TODO-foo.md`=null), `todoFilesOf` ordering.
  - `plan.ts`: `extractPlanPath`, `reportedProgress` (last match, clamp), `fileProgress` (marker, traversal reject).
  - `presets.ts`: ids (`continue-plan`, `refactor`, `ui-ux`), `needsPlan`, `{{plan}}` present, `continue-plan` contains `git commit` and `Plan progress: <N>%`.
- [ ] **P0.2 Scripts** — add `test:unit` (`vitest run tests/unit.test.ts`) and `test:integration` (`vitest run tests/factory.test.ts`) to `factory2/package.json`; expose `factory:test:unit` / `factory:test:integration` in root `package.json`.
- [ ] **P0.3 Test isolation** — move `project.add` into `beforeAll` (after `connect()`) and assign `projectId`; drop the `project.add` from the first test (it keeps using `projectId`). Verify `npx vitest run tests/factory.test.ts -t "holds the queue"` passes standalone instead of `project not found`.
- [ ] **P0.4 Probe regression** — assert in the first test (or a new unit/integration check) that every `argsLog(logFile)` line starts with `run` and none is `api`. Keep the fake's api handler unlogged.
- [ ] **P0.5 Docs** — note in `factory2/README.md` the test commands and that the integration file is stateful/sequential.

**Acceptance:** `npm run typecheck` clean; `npx vitest run` 19/19; `npx vitest run tests/unit.test.ts` passes < 2 s; single `-t` test runs work.

---

### P1 — `plan.ts`: plan-file work derivation

Source: `factory-archive/workitems/parse.ts` (pure, self-contained — port first).

- [ ] **P1.1** Port pure parsing into `packages/core/src/plan.ts`:
  `contentLines` (skip fenced blocks + blockquotes), `parseWorkItems` (`- [ ]`/`- [x]` + `#` section), `progressMarkerOf` (`<!-- factory:progress: 42% -->` or bare, clamp 0–100, last wins), `feedbackMarkerOf`, `parsePlanSignals` (`progress`, `feedback`, `schemaVersion`), `isPlanSignalLine`, `deriveWork` + `WorkItem` / `WorkDerivation`, `COMPLETE_MARKER`, `SCHEMA_VERSION_MARKER`.
  Rules: complete = status marker OR progress ≥ 100 OR all boxes checked (when no signal); `percent` = signal ?? checked-box ratio.
- [ ] **P1.2** Add `listSequencePlanFiles(repoPath)` and `nextSequencePlanFile(files)` to `plan.ts`, reusing `todoFilesOf` / `sequenceNumberOf` from `git.ts` (no duplicate regexes). Keep `extractPlanPath`, `reportedProgress`, `fileProgress` unchanged (presets + tests depend on `Plan progress: <N>%`).
- [ ] **P1.3** Unit tests: sections, done flags, markers inside code fences/quotes ignored, last progress wins, clamp, completion cases, next plan file (`TODO.md` → `TODO2.md` → `TODO10.md` → `TODO11.md`).
- [ ] **P1.4** Wire additively in `runner.ts` `maybeContinue`:
  - When `reportedProgress` and `fileProgress` are both null (`plan.progressMissing`), include derived stats in the payload (`checked`, `total`, `nextItem`) — keep event type/level and the "assume complete" behavior.
  - On `run.done` / `run.failed`, add `planProgress` (derived percent) when the plan file is readable.
- Commit: `factory2: P1 — plan work derivation`.

**Acceptance:** existing 19/19 unchanged; P1 unit tests pass.

---

### P2 — `models.ts`: error classification + context-overflow fresh retry

Source: `factory-archive/models/classify.ts`.

- [ ] **P2.1** Add `isContextOverflowError(message)` and `classifyError(message)` (`auth | rate_limit | model_unavailable | network | provider_outage | coding`) to `models.ts`. Unit tests for representative messages.
- [ ] **P2.2** In `runner.ts` failure path: if the attempt failed with a context-overflow error and `dispatch` is `continue`/`fork` and the plan loop allows another iteration, schedule a continuation with `dispatch: 'fresh'` and `prompt: sourcePrompt` instead of failing/cooldown. Never trigger on plain failures (tests use `simulated failure`).
- [ ] **P2.3** Optional integration check: make the fake return an overflow error for a prompt containing `contextoverflow`, then assert a fresh retry runs. Otherwise unit-test only.
- Commit: `factory2: P2 — context overflow classification`.

**Acceptance:** 19/19 green; unit tests pass.

---

### P3 — `git.ts`: safe git context helpers

Source: `factory-archive/git/ops.ts` (selected subset).

- [ ] **P3.1** Add `headSha`, `recentLog`, `logSinceSha`, `statusPorcelain`, `changedFiles`, `isRepoRoot` to `git.ts`. Keep existing `branchOf`, `sequenceNumberOf`, `todoFilesOf`, `validateRepoPath`. Probes return `null` / `''` / `[]` on failure/timeout (never throw from status helpers); timeouts 3–5 s.
- [ ] **P3.2** Extend `project.info` with `dirty: boolean` and `head: string | null` (`todoFiles`, `branch` unchanged).
- [ ] **P3.3** Unit/integration tests: temp `git init` repo, one commit → `branch`=`main`, `head` set, `dirty` false; add an untracked file → `dirty` true, `changedFiles` includes it.
- Commit: `factory2: P3 — git context helpers`.

**Acceptance:** 19/19 green; new tests pass.

---

### P4 — Output bounds: keep head + tail

Source: `factory-archive/files/files.ts` (`headBytes`, `tailBytes`), `events/coalesce.ts` (policy only).

- [ ] **P4.1** Add UTF-8-safe `headBytes` / `tailBytes` (never split a code point) in a small `packages/core/src/bytes.ts`; unit tests (multi-byte chars at the cut).
- [ ] **P4.2** In `runner.ts` `appendOutput` and run-end `output` storage, cap with head + `\n[output truncated]\n` + tail (instead of `slice(-maxOutput)`, which drops the start). Keep `maxOutput` config (512 KB).
- [ ] **P4.3** Optional: coalesce WS `output` pushes per run (~150 ms) while keeping `run.get` returning the stored output. Skip if it complicates the UI; tests read `run.get` after completion.
- Commit: `factory2: P4 — bounded output keeps head and tail`.

**Acceptance:** 19/19 green; unit tests pass; `run.get` still contains the fake text markers.

---

### P5 — Recovery safety: do not kill recycled pids

Source: `factory-archive/system/recovery.ts` + `system/process.ts` (selected).

- [ ] **P5.1** Add `pidAlive(pid)`, `processGroupAlive(pid)`, `procCmdline(pid)`, `processLooksLikeAgent(pid, marker)` (Linux `/proc`, guarded; best-effort elsewhere) in a small `system.ts` (or `process.ts`).
- [ ] **P5.2** In `healOnStartup`: before killing a recorded pid/group, check the command line still matches `basename(OPENCODE_BIN)` (or contains `opencode`). If not, leave it alone, still mark the run failed (`interrupted by restart`), and emit `run.recoverySkipped` (level warn). This prevents killing unrelated process groups after pid reuse.
- [ ] **P5.3** Guarded unit test (skip on non-Linux or without `/proc`).
- Commit: `factory2: P5 — verify orphan process identity before kill`.

**Acceptance:** 19/19 green; kill behaviour for matching agent pids unchanged.

---

### P6 — Startup preflight (light, non-blocking) — optional

Source: `factory-archive/system/preflight.ts` (subset).

- [ ] **P6.1** Add `packages/core/src/preflight.ts`: `git --version`, `opencode --version` (`config.opencodeBin`), disk free (`statfsSync`), enabled-model count. Return `{ ok, checks: [{ name, ok, critical, detail }] }`. Never pause the queue.
- [ ] **P6.2** Run at startup in `apps/backend/src/main.ts`; emit a `system.preflight` event (info when ok, warn on failures) and log the summary.
- [ ] **P6.3** Test: `system.preflight` event exists after startup; tasks still run.
- Commit: `factory2: P6 — startup preflight`.

**Acceptance:** 19/19 green; startup time unchanged; preflight failure does not block tasks.

---

### P7 — Docs and leftovers

- [ ] **P7.1 `factory2/README.md`**
  - Replace the stale line "The heavier `factory/` orchestration is kept as a reference" with `factory-archive/`.
  - Add a short architecture map (store → runner → adapter → handlers → dashboard).
  - List commands: `npm run typecheck`, `npm test`, `npm run test:unit`, `npm run test:integration`, `node test-manual.mjs`, `npm run lab:new`, `npm run lab:accept`, `npm run vendor`.
  - Note the `opencode api GET /api/model` context-window probe.
- [ ] **P7.2 Retire the v1 spec** — add a status header to root `TODO.factory.md` ("Archived v1 specification. The implementation is `factory2/`; archived modules are in `factory-archive/`.") or move it to `factory-archive/spec-v1.md`. Verify no references first.
- [ ] **P7.3 Dead-code audit** — `packages/core/src/index.ts` barrel is unused (all imports use direct file paths); `<core>/package.json` `main`/`exports` point at a non-built `dist/`. Either remove the barrel + stale fields or make `dist` a real build. Check exports used only by tests.
- [ ] **P7.4 Final verification**

```bash
cd /home/me/bizagent/factory2 && npm run typecheck && npx vitest run
cd /home/me/bizagent && node bin/verify.js
```

- [ ] **P7.5 Update this file** — tick boxes, update `<!-- factory:progress: N% -->`, commit the plan.

---

## 4. Out of scope (intentionally dropped in v2)

- Provider registry/catalog discovery, provider health, concurrency slots
- Interventions, backups, portfolio sync, review/verification gates, maintenance jobs
- Session branches / context gauge in prompts (dashboard may still show limits)
- Drizzle migrations (additive `ensureColumns` only)

Do not resurrect these without a concrete need and a passing test.

---

## 5. Suggested order

1. P0 → commit (fast unit tests + isolation)
2. P1 → commit
3. P2 → commit
4. P3 → commit
5. P4 → commit
6. P5 → commit
7. P6 → commit (optional)
8. P7 → commit

After each package: `npm run typecheck && npx vitest run` must pass 19/19 plus new tests. If a port breaks a test, revert it and split the change smaller.

---

## 6. Fresh-session protocol

1. Read `factory2/README.md`, `factory-archive/README.md` (Adoption Attempt Log) and this file.
2. Run the baseline check; confirm 19/19.
3. Pick the first unchecked item; implement; run its acceptance; commit.
4. Tick the box in this file, bump the progress marker, and commit the plan update.
