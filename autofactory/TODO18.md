# TODO18 — Per-project lanes and model concurrency

Short executable plan; see `OC_TODO18.md` for the briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] L1 per-project runner lanes: independent per-project queues with at most one active objective per project; different projects run concurrently while same-project objectives stay serial; per-lane status/cancel/stop/recovery; keep legacy runner APIs compatible (tests)
- [ ] L2 model concurrency slots: optional model `maxConcurrency` (default 1), shared process-wide slot pool keyed by data root, slot-aware routing/fallback and fair waiting when saturated, release on success/error/abort, decisions/telemetry for saturation waits (tests)
- [ ] L3 dashboard and model visibility: `runner.status` exposes per-project lanes while retaining legacy `current`/`queue`; dashboard shows per-lane active/queued state and Models shows concurrency limits; UI/status tests
- [ ] L4 CLI and docs: include `maxConcurrency` in `models` CLI output (and order/config examples), document project-lane concurrency and model-slot semantics in README/OC_TODO18; final clean-shell `pnpm verify`

Notes:
- Additive changes only; keep RPC names/params stable; no new dependencies.
- Do not weaken tests or edit acceptance criteria to pass.
- Work one slice at a time: tick the checkbox and commit before starting the next.
- Semantics: projects run independently; a project runs one objective at a time;
  effective cross-project parallelism is bounded by available model slots
  (`sum(maxConcurrency)` of enabled, non-cooling models; default 1 each).
- Models are prioritized Ultra (#1) then Super (#2); no `AUTOFACTORY_MODEL` override needed.

## Progress Notes

### L1 ✅ (committed 2d1670b)
**What was done:**
- Replaced single global queue with per-project lanes (`Map<pid, {queue, current}>`)
- Each project runs at most one objective at a time; different projects run concurrently
- Legacy APIs (`getCurrent`, `getQueue`, `enqueue`, `cancel`, `stop`, `waitForStop`, `heal`, `recover`) remain fully compatible
- Added new `getLanes()` method returning per-project lane state
- Modified `start()` loop to schedule any idle lane with work; `stop()` aborts all lanes
- `cancel(pid, oid)` only affects that objective's lane; retries re-enqueue in same lane
- `recover()` restores all lanes from disk

**Changes:**
- `packages/core/src/runner.ts` — core lane implementation
- `tests/fixtures/fake-opencode.mjs` — support multiple `--tick-plan` flags for concurrent testing
- `tests/runner.test.ts` — added 7 new tests covering concurrent projects, serial same-project, lane cancellation, lane recovery, legacy API compatibility

**Decisions:**
- `getCurrent()` returns first lane's current objective for legacy compatibility
- `getQueue()` returns all queued objectives across lanes (order not guaranteed across lanes)
- Map iteration order determines lane processing order; no explicit priority between lanes
- Retry logic unchanged per-lane; uses existing bounded exponential backoff

**Outcome:** Slice achieved. All 318 tests pass, `pnpm verify` green.

**Remaining work:** L2 (model concurrency slots), L3 (dashboard/status visibility), L4 (CLI/docs).
