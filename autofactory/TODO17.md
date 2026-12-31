# TODO17 — Model runtime observability and resilience

Short executable plan; see `OC_TODO17.md` for the briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] T1 real usage parsing: parse opencode `step_finish` token objects (`input`, `output`, `reasoning`, `cache`) and optional cost into usage/report; cover with real-shaped NDJSON tests
- [ ] T2 stream watchdogs: add first-output and stall watchdogs (env-configurable defaults, reset on any stdout/stderr byte), track inter-chunk gaps, classify stall/timeout with gap telemetry, and retry bounded (tests)
- [ ] T3 session safety: do not persist/adopt a session id from provider/unknown failed runs (keep the previous session and record the reason), preserving existing timeout/context behavior; tests
- [ ] T4 fallback readiness warning: report a no-fallback warning in preflight and Models UI when fewer than two enabled non-cooling models exist; tests
- [ ] T5 docs and verification: document new env vars, token accounting, session safety, and fallback warning in README/OC_TODO17; final clean-shell `pnpm verify`

Notes:
- Additive changes only; keep RPC names/params stable; no new dependencies.
- Do not weaken tests or edit acceptance criteria to pass.
- Work one slice at a time: tick the checkbox and commit before starting the next.
- Models are prioritized Ultra (#1) then Super (#2); no `AUTOFACTORY_MODEL` override needed.

---

## Progress Notes

### T1 — real usage parsing (completed 2026-12-31)

**What was done:**
- Extended `tokensOf()` in `opencode.ts` to handle object token shapes `{input, output, reasoning, cache:{read,write}}` from `step_finish.part.tokens`
- Added `costOf()` to parse optional `part.cost` into `OpencodeResult.usd`
- Updated `OpencodeResult` interface to include `usd: number | undefined` field
- Updated usage recording in `planloop.ts` and `flow.ts` to include `usd` from LM results
- Extended `fake-opencode.mjs` fixture with `--step-finish` flag that emits realistic `step_finish` NDJSON lines with token objects and cost
- Added 3 new tests covering: object token parsing from `step_finish`, token summation from both text deltas and `step_finish`, and backward compatibility with legacy numeric tokens

**Decisions made:**
- Sum tokens from both text deltas and `step_finish` (current behavior). Real opencode may not emit token counts on text deltas when `step_finish` is present; this can be refined later if double-counting is observed.
- Kept `usd` as optional `number | undefined` to maintain backward compatibility with runs that don't report cost.

**Outcome:**
- All 299 tests pass (3 new tests added)
- `pnpm verify` passes (tsc + vitest)
- Commit: `3857c12` — "T1: real usage parsing for opencode step_finish token objects"

**Remaining work:**
- T2: Stream watchdogs (first-output/stall timers, gap telemetry, bounded retry)
- T3: Session safety (don't adopt session ID from failed runs)
- T4: Fallback readiness warning (<2 enabled non-cooling models)
- T5: Documentation updates and final verification
