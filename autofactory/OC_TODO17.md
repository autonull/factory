# OC_TODO17.md — OpenCode handoff: model runtime observability and resilience

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-31.

> `OC_TODO17.md` is briefing/context, not a factory plan. `TODO17.md` is the
> short executable checkbox plan consumed by `continue-plan-loop`. Tick slices
> there as verified.

## 1. Mission

Make autofactory's LM runtime observable and resilient for long-running
self-host loops on large/slow models (notably `nemotron-3-ultra`), based on
lessons from the first two self-host runs and relevant factory2 TODO3 hardening.

## 2. Lessons from the self-host process (evidence)

1. **Token/cost accounting is broken for real opencode JSON.** Reports from
   `todo16` and `todo16b` show `tokens: 0`, `usd: 0` after 9–20 minute runs.
   Real `opencode run --format json` emits `step_finish.part.tokens` as an
   object `{input, output, reasoning, cache:{read,write}}` plus `part.cost`;
   `tokensOf` only handles numeric `part.tokens`. Consequently
   context-threshold fresh-session logic (`tokens >= contextWindow * 30%`) is
   inert for real runs.
2. **No stream watchdog/gap telemetry.** `opencode.ts` has one overall
   `AUTOFACTORY_TIMEOUT_MS` (30 min default) and no first-output/stall timer;
   the factory2 TODO3 incident on this same Ultra model showed 300s+ silent
   stalls and recommends gap telemetry plus a longer model-aware stall policy.
3. **Failed runs can overwrite `objective.sessionId`.** `planloop.ts` persists
   any `result.sessionID` even when the run ended in a provider/unknown error.
   factory2 TODO3 (2.3 / follow-up 5) already learned that failed runs must not
   be adopted as the project session.
4. **No fallback-model warning in autofactory.** factory2 TODO3 (2.1) warns
   when fewer than two enabled models exist; autofactory reports model counts
   in preflight but does not flag the single-model/no-fallback risk.

## 3. Relevant factory2 TODO3 ideas → TODO17 slices

- Phase 0.1 chunk-gap telemetry + Phase 1a/1d stall/first-output watchdog
  fairness → **T2**.
- Phase 1b bounded retry on stall/transient failure → **T2** (reuse timeout
  retry path; never strand a loop).
- Phase 2.1 single-model/no-fallback warning → **T4**.
- Phase 2.3 session adoption guard → **T3**.
- Phase 2.4/3.1 context accounting (token usage feeding the context threshold)
  → **T1** (+ contextWindow profile data is operator-provided; do not invent).
- Factory2 dashboard CSS overhaul, sqlite DB/scheduler/yield logic, multi-task
  concurrency, and prompt marker contract are out of scope for autofactory.

## 4. Current state (facts)

- `pnpm verify` green: 38 files / 296 tests.
- Self-host objectives `todo16` and `todo16b` reached `achieved`; `todo16b`
  ran on Ultra in 4 iterations / ~9 min.
- `packages/core/src/opencode.ts`: `runOpencode`, `textOf`, `tokensOf`,
  `classifyError`; JSON lines parsed from stdout NDJSON.
- `packages/core/src/planloop.ts`: bounded model retries, timeout retry same
  session, context-limit fresh retry, context-threshold decision.
- `packages/core/src/preflight.ts` has a `models` readiness check from S1.
- Dashboard Models/health views live in `packages/core/src/dashboard.html`.
- `data/models.json`: #1 `nvidia/nvidia/nemotron-3-ultra-550b-a55b`,
  #2 `kilo/nvidia/nemotron-3.5-super-vl:free` (priority 0/1, enabled).

## 5. Scope → slices

- **T1 real usage parsing** (`opencode.ts`, usage/report writes, tests):
  handle numeric and object token shapes; sum input/output/reasoning/cache;
  parse `cost` if present and pass through to `Usage.usd` when available.
- **T2 stream watchdogs** (`opencode.ts`, planloop retry policy, tests):
  env vars for first-output/stall timeout with safe defaults (no shorter than
  existing timeout for slow models); reset stall timer on any stdout/stderr
  byte; record `gaps` (gap ms, since event type, bytes) and include on error;
  classify stall/first-output as timeout-like and verify bounded retry.
- **T3 session safety** (`planloop.ts`, tests): only persist new session id on
  successful or timeout/context-recovery paths as appropriate; on
  provider/unknown failure keep the previous session id and record a decision.
- **T4 fallback readiness** (`preflight.ts`, dashboard, tests): warn when <2
  enabled non-cooling models; keep preflight overall ok unless existing checks
  fail; surface detail in health/Models.
- **T5 docs and verification**: README updates (env vars, usage, session
  safety, fallback hint) and OC_TODO17 outcome; clean-shell `pnpm verify`.

## 6. Commands

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory models
unset AUTOFACTORY_MODEL
pnpm factory objective autofactory todo17 "TODO17 runtime resilience" --plan TODO17.md --probe verify --max-iterations 8
pnpm factory run autofactory todo17
```

## 7. Non-goals

- No new frontend framework/dependency; vanilla dashboard only.
- No changes to flow/planloop semantics beyond specified reliability behavior.
- No external communication/pushes; stay inside `autofactory/`.

## 8. Outcome (2026-12-31)

All five slices completed and verified:

- **T1 real usage parsing** (`opencode.ts`, `planloop.ts`, `flow.ts`, tests):
  - `tokensOf()` handles object `{input, output, reasoning, cache:{read,write}}`
  - `costOf()` extracts optional `part.cost` into `OpencodeResult.usd`
  - Usage entries include `usd`; reported in `report.md`
  - 3 new tests for object tokens, cost, and legacy compatibility

- **T2 stream watchdogs** (`opencode.ts`, `planloop.ts`, tests):
  - `AUTOFACTORY_FIRST_OUTPUT_TIMEOUT_MS` (default 300s, ≥ overall timeout)
  - `AUTOFACTORY_STALL_TIMEOUT_MS` (default 300s, ≥ overall timeout, resets on any byte)
  - Gap telemetry `GapTelemetry[]` recorded per inter-chunk delay
  - Watchdog timeouts classified with `raw.watchdog` = `'first-output'` | `'stall'`
  - 6 new tests covering first-output timeout, stall timeout, gaps, reset, overall timeout

- **T3 session safety** (`planloop.ts`, tests):
  - Provider/unknown/not-found/parse/killed errors reject the failed run's session ID
  - Previous session preserved; `Decision` recorded with "rejected session ..."
  - Timeout adopts session for retry; context clears for fresh dispatch
  - 4 new tests for rejection, adoption, and fresh dispatch

- **T4 fallback readiness** (`preflight.ts`, `dashboard.html`, tests):
  - Warning when <2 enabled non-cooling models (`⚠️ only N ... no fallback available`)
  - Preflight passes (`ok: true`); warning in both preflight output and Models UI
  - 3 new tests for 1 model (warn), 2+ models (no warn), cooling (warn)

- **T5 docs and verification**:
  - README updated with new env vars, token accounting, watchdogs, session safety, fallback warning
  - OC_TODO17 outcome documented
  - Clean-shell `pnpm verify` green: 38 files / 311 tests
