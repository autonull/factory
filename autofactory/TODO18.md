# TODO18 — Per-project lanes and model concurrency

Short executable plan; see `OC_TODO18.md` for the briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [ ] L1 per-project runner lanes: independent per-project queues with at most one active objective per project; different projects run concurrently while same-project objectives stay serial; per-lane status/cancel/stop/recovery; keep legacy runner APIs compatible (tests)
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
