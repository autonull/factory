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

## 7. Lessons and additional work (follow-up, 2026-12-31)

What the first self-host run taught us:

1. **Probe environment leakage**: the nested `pnpm verify` passed only because
   the runner exported `AUTOFACTORY_MODEL`; a clean shell exposed 20 failures.
   Fix: test setup seeds a fake model, and probes should not inherit
   `AUTOFACTORY_MODEL` (S4).
2. **Plan-loop handoff quality**: the loop ticked checkboxes and committed, but
   did not record progress/outcome notes in the plan/handoff on its own;
   prompts should require that (S5).
3. **Model ordering was manual**: runtime `data/models.json` had to be edited
   by hand to choose priority #1/#2; add `models --order` (S6).
4. **Self-host docs**: document clean-shell verification and model selection
   ordering (S7).

Follow-up runtime preference for the next self-host run:
- #1: `nvidia/nvidia/nemotron-3-ultra-550b-a55b` (nvidia nemotron ultra)
- #2: `kilo/nvidia/nemotron-3.5-super-vl:free` (current nemotron super)
Use model-priority selection (no `AUTOFACTORY_MODEL` override) so S2 fallback
can move from #1 to #2 if #1 cools or becomes unusable.

## 8. Verification notes (S4–S7 complete)

### S4: Probe environment isolation
- **Problem**: Spawned probes (`verify`, `test`, etc.) inherited `AUTOFACTORY_MODEL`
  from the runner, so they could pass only because the runner had selected a
  model, not because the code under test actually worked.
- **Fix**: `spawnProbe` in `packages/core/src/probes.ts` now deletes
  `AUTOFACTORY_MODEL` from the child process environment.
- **Test**: `tests/probes.test.ts` — `strips AUTOFACTORY_MODEL from spawned probe
  environment` verifies the env var is not seen by the probe command.

### S5: Plan-loop handoff notes
- **Problem**: The continue-plan loop ticked checkboxes and committed, but did
  not record progress/outcome/remaining work in the plan, making fresh-session
  continuation fragile.
- **Fix**: Both `CONTINUE_PLAN` and `CONTINUE_PLAN_DELTA` templates in
  `packages/core/src/prompts.ts` now include a "HANDOFF NOTES (required)"
  section requiring the LM to update the plan with:
  - Progress notes (what was done, what changed, decisions)
  - Outcome (achieved/issues)
  - Remaining work (what still needs doing for subsequent slices)
- **Tests**: `tests/prompts.test.ts` — 5 new tests verify both templates and
  their rendered output contain the required fields.

### S6: Models CLI ordering
- **Problem**: Model priority was set by manually editing `data/models.json`.
- **Fix**: Added `--order <id1>,<id2>,...` flag to `pnpm factory models`,
  implemented via `reorderModels` in `packages/core/src/models.ts`. Works
  combined with `--sync` and `--enable`.
- **Tests**: `tests/cli.test.ts` — 2 tests for `--order` alone and combined.
- **Docs**: `README.md` includes examples:
  ```bash
  pnpm factory models --order "nvidia/nvidia/nemotron-3-ultra-550b-a55b,kilo/nvidia/nemotron-3.5-super-vl:free"
  pnpm factory models --sync --enable "p/m1" --order "q/m3,p/m2,p/m1"
  ```

### S7: Self-host docs (this section)
- **Clean-shell verification**: Run `pnpm verify` in a shell without
  `AUTOFACTORY_MODEL` set. The test suite provides a deterministic fake model
  via `tests/setup.ts`. Probes run in isolated environments (S4).
- **Model ordering**: Use `pnpm factory models --order` to set priority #1
  (ultra) and #2 (super) so S2 fallback can route around cooling/unavailable
  models without `AUTOFACTORY_MODEL` override.
- **Self-host command shape** (no env override):
  ```bash
  cd /home/me/bizagent/autofactory
  pnpm factory models --order "nvidia/nvidia/nemotron-3-ultra-550b-a55b,kilo/nvidia/nemotron-3.5-super-vl:free"
  pnpm factory objective autofactory todo16 "TODO16 self-host reliability" \
    --plan TODO16.md --probe verify --max-iterations 6
  pnpm factory run autofactory todo16
  ```
  Or serve + dashboard queue.
- **Verification**: `pnpm verify` green (38 files / 296 tests after S4–S6).
