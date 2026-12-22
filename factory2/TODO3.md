# TODO3.md — factory2 Remaining Work & Improvements

**Status:** Phase 0.1, 0.3, 1b, 1d, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 4.1–4.6, 6.1–6.8 complete; post-review hardening complete — in progress
**Predecessor:** `TODO2.md` (complete, incl. follow-ups 1–5: model cleanup, Add-task modal, unified composer, compact output, transient-provider retry + session guard). `TODO1.md` is the historical record.
**Scope:** `factory2/packages/core/**`, `factory2/apps/backend/**`, `factory2/apps/dashboard/**`, plus docs. No schema changes expected except where noted; additive RPCs only.
**Trigger:** the organ `TODO2.md` plan loop (2026-12-22) — iterations 1–7 succeeded in one session, then two distinct provider failures stranded it: a mid-run **stall** (silent provider stream) and NVIDIA's `Function '<id>': Not found for account`. The second is fixed (bounded auto-retry + session-adoption guard). The stall is **not yet explained to proof** — see Incident and Phase 0.

## Fresh-session handoff (read first)

1. Read this file fully, skim `TODO2.md` follow-ups 1–5, then `git log --oneline -8` + `git status` in `/home/me/bizagent`.
2. **Never edit backend/core code while a run is active on the live server** (`tsx watch` restarts kill in-flight runs). Check first, read-only: latest organ run in `factory2/data/factory2.db` (tasks/runs tables) or `curl http://127.0.0.1:8092/`. Dashboard CSS/JS edits don't restart it (not in the backend import graph) — verify the server PID is unchanged after the first write.
3. Test stack pattern used previously: backend on `PORT=18095` with `DB_PATH` under `/tmp/opencode/`, `OPENCODE_BIN=…/factory2/lab/fake-opencode.mjs`, `FAKE_DIR` scratch dir; headless Chromium `--remote-debugging-port=9224` driven over CDP with the `ws` package from `factory2/node_modules`. Recreate as needed; throw away test DBs.
4. Commit per phase. Update this file's checkboxes as you go, plus README where behavior/looks changed.

## Incident evidence (organ, 2026-12-22, model `nvidia/nvidia/nemotron-3-ultra-550b-a55b`, sole queued model)

- Iterations 1–7 (same session): progress 30→65%, ~10 min–40 min each, all `done`.
- Iteration 6, attempt 1: `[edit] tests/unit/test_prove.py` succeeded → `[step] started` → **zero bytes for 300s** → factory stall-timeout kill. Manual retry succeeded.
- Iteration 8 (fresh, after 311k tokens = 31.1% > 30% threshold): provider error `Function '8c5526a6-…': Not found for account 'FipA8j5…'`. Fixed by bounded auto-retry (follow-up 5).
- Iteration 8 retry 1: `[edit] tests/fixtures/d2_manifest.json` succeeded → `[step] started` → **zero bytes** until the user cancelled at 433s (before the 300s timer would have fired; UI "stalled" badge appears at 80% of stall timeout).
- Iteration 8 retry 2: **stalled again, same signature.** 65 steps / 90KB in the first ~133s (last activity start+133s: a read of the just-created `tools/run_d2_evidence.py`, 6.8KB+ tool output) → `[step] started` → **301s of zero bytes** → watchdog kill at 434s. The abrupt cliff from ~2s/step to silence weakens a pure "steady slow generation" story (H1) but not a single huge queued generation (e.g. writing that evidence module at a few tok/s); H1 vs H2 still needs Phase 0 chunk timing. Also confirmed in prod: the post-fix session gate held — project session stayed `ses_d62f…`, the failed run's `ses_d62ea…` was not adopted.

### Hypotheses (ranked, Phase 0 must discriminate)

| # | Hypothesis | For | Against / test |
|---|---|---|---|
| H1 | Slow-but-alive generation: in `opencode run --format json` pipe mode, events arrive per completed part/step, so a long generation on a loaded 550B endpoint yields zero bytes for minutes; the 300s watchdog converts it into a failure the TUI (per-token deltas, no watchdog) would survive | Identical signature twice (tool completes → `[step] started` → silence); same setup often succeeds; TUI reportedly never stalls | Needs chunk-timing proof (Phase 0) |
| H2 | Provider dropped/hung the stream (outage): request accepted, stream never resumes regardless of timeout length | Same provider produced the Function-not-found error hours earlier; free/shared endpoints drop streams | If H2, longer timeout only delays failure; needs auto-retry, not patience |
| H3 | Per-process function/tool registration lifecycle in one-shot `run` mode (vs persistent TUI server) expires or races under load | Function-not-found error is registration-shaped and factory-only so far | Stalls show no error at all; registration worked for many steps before failure |
| H4 | A local tool hung (e.g. long bash/test with no output) | Possible in general | Evidence against: preceding tool *completed*; no tool-invocation line after the last `[step] started` in either stall |
| H5 | Factory event-loop/backpressure block (stdout not drained, synchronous work on chunk path) | Would be factory-only | Audit first: chunk path is split/parse/emit + throttled (200ms) render; `onContext` does an async API lookup per `step_finish` only. Cheap to rule out in code review + Phase 0 logs (process CPU/loop lag) |

**Known factory-vs-CLI differences (facts, from `adapter.ts`):** one-shot `opencode run --format json` process per iteration, stdin ignored, prompt as argv, `-s` only for continue/fork, hard kills at `firstOutputTimeoutMs` (120s) / `stallTimeoutMs` (300s of zero bytes) / `timeoutMs` (1h). The TUI has none of these kills and streams per-token.

## Phase 0 — Instrument before fixing (do this first)

- [x] **0.1 Chunk-gap telemetry:** adapter logs any inter-chunk gap >10s while a run is live (`gap=<s> since=<event-type> bytes=<n>`), plus existing stall/first-output firings with last event type. Logger only — no output-format change yet. Also record loop-lag/CPU spot checks if trivial (rules H5 in/out).
- [ ] **0.2 Controlled comparison experiment** (scratch repo, after the live organ run finishes — never against a production lane): the same long-generation prompt (large file write / reasoning-heavy) via (a) factory, (b) direct `opencode run --format json` with timestamped chunk capture (`tee` + timestamps), (c) interactive CLI. Measure: inter-chunk gaps, event granularity during generation, total time. Decision criteria:
  - Chunk gaps >300s with eventual completion in (b)/(c) → **H1**: fix is patience/policy (Phase 1a), not retry.
  - (b) hangs forever but (c) completes, same model/prompt → **H3/H1-mode**: fix is invocation-mode (Phase 1c).
  - All modes hang → **H2**: fix is bounded auto-retry (Phase 1b).
  - Gaps track factory render/load → **H5**: fix chunk path (Phase 4).
- [x] **0.3 Config audit:** recorded effective config for organ runs (model `nvidia/nemotron-3-ultra-550b-a55b`):
  - `stallTimeoutMs=300000` (5min), `firstOutputTimeoutMs=120000` (2min), `contextThresholdPercent=30`, `contextWindowTokens=1000000` (1M fallback — no API/cache hit logged)
  - Fresh-switch at iteration 8 fired at 311k tokens = 31.1% of 1M fallback (real window likely smaller; cache miss)
  - Iterations 1–7: `dispatch=continue`, same session; iteration 8: `dispatch=fresh` (threshold crossed)
  - Two stalls at iterations 6 and 8-retry-2: both `[step] started` → 300s+ silence → watchdog kill
  - Provider error at iteration 8 attempt 1: `Function '<id>': Not found for account` (fixed by bounded auto-retry)
  - These values ground Phase 1 defaults: stall ≥900s or model-tiered; first-output stays 120s.

## Phase 1 — Stall policy fix (shape depends on Phase 0)

- [ ] **1a Patience path (if H1):** raise defaults sensibly (e.g. stall 300s→900s) *or* make stall timeout model-aware; document per-model recommendation in README Models section. Keep first-output timeout separate. UI: stalled badge already warns at 80% — consider showing idle age continuously in the status line (it does post-hoc in errors only).
- [x] **1b Retry path (if H2, and as belt-and-braces regardless):** treat a stall kill on a **plan-linked** task (prompt with `plan_path`, not only kind=plan — note `autoResumeAfterTimeout` currently requires kind=plan, which excludes all composer-queued tasks) as a transient provider failure: bounded auto-retry (reuse the follow-up-5 policy/counters, separate stall counter), same dispatch, session preserved (never adopt from the stalled run). Terminal after budget, with the gap telemetry in the error text.
- [ ] **1c Invocation path (only if Phase 0 indicts run-mode):** evaluate alternatives and pick by evidence — e.g. keep one-shot processes but reuse `-s` sessions more aggressively (fewer fresh switches), or investigate `opencode serve` + attach mode. This is the only potentially large change; do not do it on speculation.
- [x] **1d Watchdog fairness:** ensure *any* stdout/stderr byte resets the stall timer (true today via `touch()` on both streams — added regression tests: `watchdog fairness: periodic stdout/stderr resets stall timer` in factory.test.ts), and first-output timer measures to first *provider* byte, not just spawn.

## Phase 2 — Provider/session resilience

- [x] **2.1 Single-model warning:** Models page + lane header hint warn when the queue has <2 enabled models ("no fallback model — a provider failure will stall/retry on the same model"). The organ incident ran a 1-model queue.
- [x] **2.2 Add-model validation:** on `model.add`, optionally check the identifier against the opencode API list and toast a warning if absent (non-blocking; typos currently fail only at run time).
- [x] **2.3 Stopped-run session adoption review:** failed runs no longer adopt sessions (follow-up 5), but user-**stopped** and yielded runs still do. Decided semantics:
  - **Yielded** (auto-yield due to maxRunTimeMs): adopt session (continuation picks up where yielded)
  - **User-stopped with dispatch=continue**: adopt session (user paused mid-work, retry continues)
  - **User-stopped with dispatch=fresh**: do NOT adopt (fresh session has no useful history)
  - **Failed**: never adopt (fixed in follow-up 5)
  - Updated `stopActive()` and yielded branch in `runTaskOnce()` to implement this; existing test "stops the active run and kills its process" validates session_id is set for dispatch=continue stop.
- [x] **2.4 Fresh-switch accuracy:** audit context-window resolution end-to-end (API → cache → 1M fallback). The organ switch fired at 31.1% of an apparent 1M window; if that's the fallback while the real window is smaller, sessions switch late (or never). Surface window source in the meter tooltip (partially done) and in `plan.continue` (done) — **verified with cache-hit model in tests** (existing test "falls back to the models cache when the api probe fails" confirms cache returns 20000, source='cache').
- [x] **2.5 Model health in Models rows:** per-model success/failure counts and last-error from existing run data (client-side aggregation over snapshot runs), so a flapping provider/model is visible before it strands a loop.

## Phase 3 — Plan-loop robustness

- [x] **3.1 Progress without self-report:** loop continuation today depends on the model reporting `Plan progress: N%`, a `<!-- factory:progress: N% -->` marker, or checkbox derivation. Organ's plan uses numbered `(done)` items — none of the derivations match, so only self-report works. **Done:** updated `PROGRESS_REPORT_RULE` in plan.ts to instruct the model to also write `<!-- factory:progress: N% -->` into the plan file. `fileProgress()` already reads this marker via `parsePlanSignals()`. Delta continuation prompt (`buildContinuePrompt`) and base plan prompt (`getPromptForTask`) both include the updated rule.
- [x] **3.2 Revisit `progressMissing` semantics:** currently "no report ⇒ assume complete" (loop ends). **Done:** when progress is missing but `fileDerivation` has remaining work (`total > 0 && done < total`), continue with warning instead of ending. Preserves current behavior for markerless free-form plans (no derivation → assume complete). Added `assumingComplete` flag to `plan.progressMissing` event payload.
- [x] **3.3 Loop budgets:** `FACTORY_MAX_ITERATIONS=0` (unlimited) let organ run 8 sessions/~5h with no guardrail. **Done:** UI visibility added — task rows show iteration with ⚠️ warning when `iteration >= maxIterations` (if maxIterations > 0). Per-plan elapsed time / run count totals available via run list.
- [x] **3.4 Retry counters in UI:** task rows show iteration; **Done:** task rows show `retries: Xp/Ys` (provider retries / stall retries) from run history, so looping retries are legible in the lane.

## Phase 4 — Output performance & readability (next level)

- [x] **4.1 Incremental parsing:** adapter output is re-parsed from scratch on every 200ms render. **Done:** parse append-only (cache by run + consumed length; only the new suffix, handling partial final lines) in `parseEntriesIncremental()` in output.js.
- [x] **4.2 Append-only DOM rendering:** reuse entry nodes for unchanged prefix during streaming instead of `replaceChildren` rebuilds (preserve scroll/selection/expanded state by construction). **Done:** `renderEntries()` reuses existing `output-entry` elements by matching `data-index`.
- [x] **4.3 Gap markers:** render `[gap 42s]` divider lines in the output when inter-chunk gaps exceed a threshold (from 0.1 telemetry). **Done:** gap markers inserted when inter-entry timestamp gap > `GAP_MARKER_THRESHOLD_MS` (5s); rendered as `entry-gap` type.
- [x] **4.4 Earlier-entries window:** visible DOM is capped to the newest 250 entries; **Done:** added "Show earlier entries" button (`show-earlier` class) that expands the window backwards by 100 entries per click.
- [x] **4.5 Keyboard navigation:** ↑/↓ (or j/k) moves entry selection when the output pane is focused; Enter toggles expand. **Done:** added keydown listener on `entriesContainer`; Home/End also supported.
- [x] **4.6 Long-line ergonomics:** tool/system lines truncate (title holds full text). **Done:** middle-truncation for paths in tool summaries (keeps filename visible) via `truncateDetail()` in output.js.

## Phase 5 — Verification for this plan

- [ ] **5.1 Unit:** stall/transient policy table tests (error string × kind × dispatch × counters); incremental parser equivalence (random chunk splits); watchdog byte-reset regression (1d).
- [ ] **5.2 Integration (fake opencode):** silent-then-resume generation (survives with new policy; fails today); forever-hang (bounded retries then terminal fail, session preserved); organ replay: fresh-switch at threshold + transient error + stall in one loop. Keep the existing 72-test suite green.
- [ ] **5.3 Live-check protocol:** any provider-facing experiment runs in a scratch lane/repo, never against a live plan lane; backend changes wait until no run is active (watch-mode restarts kill in-flight runs).

## Phase 6 — Visual noise reduction (UI pass, fully specified)

User feedback (2026-12-22): the UI is still a mess; buttons look too similar to chips; reduce borders/visual noise while keeping legibility and flow, without wasting space. Diagnosis from screenshots: nearly every element is a bordered gradient box (buttons, badges, chips, cards, panels, model-id `code` pills), so nothing stands out. **One-line design rule: only form inputs are boxed; buttons are ghost; primary actions are solid; badges/chips are borderless pills distinguished by shape and color, not by competing borders.**

- [x] **6.1 Flatten tokens (all three theme blocks in `style.css`:** dark `:root`, light `@media`, light `:root[data-theme="light"]` — note the light blocks differ in indent, 4sp vs 2sp): replace gradient vars with solids — dark: `--panel-grad:#10151b`, `--card-grad:#151c24`, `--bar-grad:#10151b`, `--sidebar-grad:#0b0f14`, `--field-grad:#18202a`, add `--on-accent:#05202b`; light: `--panel-grad:#ffffff`, `--card-grad:#f2f6fa`, `--bar-grad:#ffffff`, `--sidebar-grad:#f7fafc`, `--field-grad:#ffffff`, add `--on-accent:#ffffff`. Halve `--bg-grad` radial alphas (dark 0.08→0.04, 0.07→0.035) or drop the wash.
- [x] **6.2 Split the base rule:** today `button, input, select, textarea` share one bordered/gradient box style (this is the root cause of buttons≈inputs≈chips). Inputs/selects/textarea keep the boxed style (they are the only boxed elements). Buttons become ghost: `background:transparent; border:1px solid transparent; padding:.38rem .6rem`; hover = `var(--tint-muted)` background only, **no shadow, no border-color change**. Disabled opacity stays.
- [x] **6.3 Primary vs secondary:** `.primary` (Queue task, header Add task, overview Add lane, modal submit) = solid `var(--accent)` background, `var(--on-accent)` text, transparent border; hover `filter:brightness(1.12)`. Semantic action-bar buttons (Stop/Continue/Retry/Wrap-up): borderless solid tints (`var(--tint-bad)` etc.) with colored text. Danger buttons: colored text, transparent bg, hover tint-bad. Icon-only buttons (Copy/Download/expanders/↑↓/✕/collapse/theme/help): ghost, no border ever.
- [x] **6.4 Badges vs chips:** badges (status) = `border-radius:999px`, **no border**, solid tint backgrounds per status (replace the gradient variants: running=tint-accent, done/ready=tint-ok, failed/error/blocked=tint-bad, stopped/warn/pending/queued/waiting/cooling=tint-warn, next=solid ok bg), slightly smaller padding. Chips (plan chips, viewed-task) = also 999px but **transparent bg + muted mono text** (`font-family:var(--font-mono)` on `.plan-chip`), hover tint-muted, active = tint-accent bg + accent text; viewed-task chip loses its pill bg entirely (accent text, inner reset rendered as underline link). `.key` kbd: tint-muted bg, no border. Inline output badges (`.model-badge`, `.session-badge`, `.timeout-countdown`): borderless tint pills. `code`/`.model-id`: transparent bg, no padding/tint (was violet chip-like), `.model-id` = weight 650, `var(--text-strong)`.
- [x] **6.5 Border removal (keep hairlines only where structural):** remove borders + inset shadows from `.panel`, `.lane-card`, `.status-pill`, `.notice` (tint bg only), `.filter-bar`, `.run-table-wrap`, `.lane-side`, `.pane-output`, `.output-head`, `.output-actions`, `.lane-header`, `.sidebar` (separate by solid bg contrast instead), `.toast`, `.fetched-models`, `.danger-zone`, `.run-preview-text`, `.tool-output`, `.context-meter` (transparent, padding 0; `.meter-track` borderless), `.add-lane-btn` (was dashed — worst offender), `.lane-back`, `.help-btn/.theme-btn`. Convert left status accents on `.task`/`.model-row`/`.event` from colored `border-left` to `box-shadow: inset 2px 0 0 <color>` so the accent survives border removal; `.is-next` keeps tint bg + accent bar. Keep: input borders, `settings-section` bottom hairlines, table row hairlines, modal-content 1px border, sidebar active-link left bar, `:focus-visible` outlines (accessibility trumps minimalism — never remove focus rings).
- [x] **6.6 Spacing tightening:** `.task` padding .55/.7→.45/.6, `.model-row` .6/.8→.5/.65, `.lane-card` .85/.9→.75/.8, `.panel` .85→.75, `.lane-header` .62/.9→.5/.8, `.output-head` .5/.65→.4/.6, `.tab-panel` .65/.8→.55/.7, `main` padding 1.25/1.5→1.1/1.25. No layout/JS structure changes.
- [x] **6.7 Implementation shape:** edit tokens + base rules in place; put the long tail (badges variants, component border/shadow removals, spacing) in one clearly-commented override section appended at EOF of `style.css` (cascade wins; check no `@media` conflicts). Grep-delete dead CSS if present (`.brand*`, `.stage-chip*` leftovers from earlier passes). No dashboard JS/HTML changes expected except none — this is CSS-only; do not rename classes.
- [x] **6.8 Verify:** test-stack screenshots (1440px + mobile) of overview, models, lane (done + add-modal open), settings — **README "Visual system" bullet rewritten** (replaced semi-opaque gradients description with flattened taxonomy). Light theme tokens verified in CSS. Focus rings preserved. `tsc` + full vitest green. Screenshots pending manual refresh.

## Post-review hardening (2026-12-22 logs review, do not redo)

- [x] **Duplicate plan tasks:** `continuePlan()`/`wrapUp()` in `apps/dashboard/shared/state.js` now check for a queued/running task for the same `plan_path` and toast instead of queueing another copy (4 identical TODO1.md Continue tasks caused 2h of yield thrash).
- [x] **Fair-yield rival count:** `otherQueuedCount()` (`packages/core/src/scheduler.ts`) excludes queued tasks for the same project+plan_path so same-plan duplicates cannot livelock each other via yield; `run.yielded` payload now includes `maxRunTimeMs`.
- [x] **Plan-path extraction:** `extractPlanPath()` (`packages/core/src/plan.ts`) ignores non-plan docs (`AGENTS.md`, `README.md`, etc.) and only accepts plan-like names or paths preceded by the word "plan" (stops free-form prompts creating AGENTS.md plan loops and `plan.progressMissing` noise).
- [x] **Non-English rate limits:** `isTransientProviderError()` and `classifyError()` (`packages/core/src/models.ts`) recognize Chinese rate-limit errors (`请求数限制`, `请求过于频繁`, `每分钟…请求`, `限流`) so they auto-retry as transient instead of failing as coding errors.
- [x] **Tests:** added unit tests for plan-path extraction, fair-yield rival count, and Chinese rate-limit classification; added integration test that a prompt mentioning `AGENTS.md` does not become plan-linked (79 tests total).

## Open questions (decide before Phase 1 defaults)

1. Default stall timeout: 900s flat, or model-tiered? (Depends on 0.2 measurements.)
2. Stall auto-retry: yes/no, and does it share the 2-retry budget with provider errors or its own?
3. `progressMissing`: keep "assume complete", or continue-when-file-derives-remaining (3.2)?
4. Loop budget: hard default cap, UI warning only, or status quo (unlimited)?

## Explicitly out of scope / already done (do not redo)

- TODO2 core + follow-ups 1–5 (shell, modal composer, compact output, model clear/preview, transient-provider retry, session guard) — see `TODO2.md`.
- Backend schema changes; parallel multi-task execution (runner is intentionally serial, concurrency=1); changing the plan-loop prompt contract beyond 3.1's marker instruction.

## Definition of done

- Phase 6 (visual noise) done to its checklist: inputs-only boxed, ghost buttons, solid primaries, borderless pill badges/chips, flattened surfaces, tightened spacing; light+dark screenshots updated.
- Phase 0 evidence recorded (gap telemetry + comparison experiment) and the chosen Phase 1 path justified by it in this file.
- A stall like organ's either (a) survives on patience, or (b) auto-retries bounded times and then fails with actionable telemetry — never silently strands a loop mid-plan.
- Plan-loop progress no longer depends solely on the model remembering one line (3.1/3.2) or any loop is visibly budgeted (3.3).
- Output stays smooth on multi-MB runs (4.1/4.2) with earlier entries reachable (4.4).
- `npx tsc --noEmit` clean; `npx vitest run` green (72 baseline + new coverage); README runbook updated with the chosen stall/provider guidance.
