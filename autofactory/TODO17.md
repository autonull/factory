# TODO17 — Model runtime observability and resilience

Short executable plan; see `OC_TODO17.md` for the briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [ ] T1 real usage parsing: parse opencode `step_finish` token objects (`input`, `output`, `reasoning`, `cache`) and optional cost into usage/report; cover with real-shaped NDJSON tests
- [ ] T2 stream watchdogs: add first-output and stall watchdogs (env-configurable defaults, reset on any stdout/stderr byte), track inter-chunk gaps, classify stall/timeout with gap telemetry, and retry bounded (tests)
- [ ] T3 session safety: do not persist/adopt a session id from provider/unknown failed runs (keep the previous session and record the reason), preserving existing timeout/context behavior; tests
- [ ] T4 fallback readiness warning: report a no-fallback warning in preflight and Models UI when fewer than two enabled non-cooling models exist; tests
- [ ] T5 docs and verification: document new env vars, token accounting, session safety, and fallback warning in README/OC_TODO17; final clean-shell `pnpm verify`

Notes:
- Additive changes only; keep RPC names/params stable; no new dependencies.
- Do not weaken tests or edit acceptance criteria to pass.
- Work one slice at a time: tick the checkbox and commit before starting the next.
- Models are prioritized Ultra (#1) then Super (#2); no `AUTOFACTORY_MODEL` override needed.
