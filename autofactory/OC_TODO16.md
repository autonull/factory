# OC_TODO16.md — OpenCode handoff: self-host reliability and operation

**Status:** handoff briefing. Read this first, then work in
`/home/me/bizagent/autofactory`.
**Date:** 2026-12-31.

> `OC_TODO16.md` is briefing/context, not a factory plan. `TODO16.md` is the
> short executable checkbox plan consumed by `continue-plan-loop`. Tick slices
> there as verified.

## 1. Mission

Make autofactory reliably self-hosting: it should be able to inspect/sync its
model catalogue, route around disabled/cooling models, and run unattended
`continue-plan-loop` objectives without manual model babysitting.

## 2. Current state (facts)

- `pnpm verify` is green (38 files / 267 tests) after TODO15 U1–U10.
- Dashboard is `packages/core/src/dashboard.html` (vanilla HTML/CSS/JS).
- Model catalogue is `data/models.json`; it may be stale or contain a cooling
  or unavailable profile (e.g. an old provider id).
- `AUTOFACTORY_MODEL` (for example
  `openrouter/deepseek/deepseek-v4.1-flash-1214`) overrides model selection.
- `opencode models` lists available `provider/model` ids; `model.fetch` RPC
  already calls it.
- Plan objectives run via `continue-plan-loop` (`planloop.ts`); runner queues
  plan objectives and auto-retries failures within `maxAttempts`.
- Preflight (`preflight.ts`) checks repo, opencode binary, data dir, disk, and
  artifact paths; it does not report model readiness.
- CLI entry is `apps/backend/src/main.ts` (`pnpm factory <command>`).

## 3. Scope → slices

- **S1 model readiness**
  - Add `model.sync` RPC: fetch ids from `opencode models`, merge missing
    profiles into `data/models.json` (preserve existing entries), optional
    `enable` flag to enable imported profiles; return the model list.
  - Report model readiness in `preflight` (configured count, enabled count,
    next available model, cooling count) using `loadModels`.
  - Dashboard Models view: "Sync from opencode" button with save toast; show
    model readiness in project health if practical.
  - Tests in `tests/server.test.ts` / `tests/models.test.ts` / `tests/ui.test.ts`.
- **S2 model fallback**
  - Planloop and LM flow steps must not blindly use a disabled/cooling/missing
    selected or env model. Fall back to the next enabled, non-cooling profile
    and record a `Decision` when falling back.
  - If no usable model exists, fail with an actionable message (set
    `AUTOFACTORY_MODEL` or enable/add a profile).
  - Tests with the fake opencode fixture and model routing tests.
- **S3 models CLI + docs**
  - Add `pnpm factory models [--sync] [--enable <id>]` to print profiles and
    optionally sync from `opencode models`.
  - Document self-host commands in README (queue objective → run loop or
    serve → dashboard queue).
  - Tests for CLI behavior (or exported helper), UI markers, README update.

## 4. Commands worth knowing

```bash
cd /home/me/bizagent/autofactory
pnpm verify
pnpm factory models
opencode models
pnpm factory serve --port 8093
AUTOFACTORY_MODEL=openrouter/deepseek/deepseek-v4.1-flash-1214 \
  pnpm factory objective autofactory todo16 "TODO16 self-host reliability" \
  --plan TODO16.md --probe verify --max-iterations 6
AUTOFACTORY_MODEL=openrouter/deepseek/deepseek-v4.1-flash-1214 \
  pnpm factory run autofactory todo16
```

## 5. Non-goals

- No new dependencies.
- No external communication or pushes.
- No redesign of flow/planloop semantics beyond model selection/fallback and
  readiness/reporting.

## 6. Outcome (2026-12-31)

- S1–S3 were implemented by autofactory itself via `continue-plan-loop` on
  objective `autofactory/todo16` using
  `kilo/nvidia/nemotron-3.5-super-vl:free` (3 iterations, objective achieved,
  commits `87a504a`, `0fd8659`, `dca031b`).
- Added `tests/setup.ts` so the test suite provides a deterministic fake model
  by default; S2's stricter model resolution otherwise failed the suite in a
  shell without `AUTOFACTORY_MODEL` set.
- `pnpm verify` green: 38 files / 289 tests.
- Self-host command shape: `pnpm factory objective ... --plan TODO16.md` then
  `AUTOFACTORY_MODEL=<model> pnpm factory run autofactory todo16` (or serve
  and queue from the dashboard).
