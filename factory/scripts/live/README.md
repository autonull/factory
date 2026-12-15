# Live-check rigs (manual, toy only)

Browser-level checks against a throwaway factory server (temp DB +
temp git repos + scripted opencode stand-ins — never a real repo).
These are the UI regression evidence for dashboard behavior that the
vitest suite intentionally does not cover (loose, behavior-level
assertions only; `TODO.factory.6.md` §1).

## Run

```bash
cd factory
pnpm install            # provides playwright-core (devDependency) + ws
pnpm dashboard:build    # rigs serve the built dashboard from dist/
pnpm factory:live       # all rigs, fail-fast (or one at a time:
                        # pnpm exec tsx scripts/live/verify-<name>.ts)
```

Requires a Chromium binary at `/usr/bin/chromium` (override with
`FACTORY_LIVE_CHROMIUM=/path/to/chromium`). Each rig prints PASS/FAIL
per check, a `SUMMARY n/m passed` line, and exits 0/1. They are
**not** part of `factory:test` and not CI — brittle-UI gravity is the
known cost; run them after UI changes, port faithfully when behavior
intentionally changes, and relax an assertion only when the behavior
is covered elsewhere (say so in the rig header).

## Committed rigs

| Rig | Covers |
|---|---|
| `verify-p1batch.ts` | Quick-prompt notices per lane state (P1-1), inline dirty-file list (P1-5), segmented/queue a11y (P1-7), Activity payload expand (P1-4) |
| `verify-laneoff.ts` | Lane-off lane prompt-line + quick-prompt hints, header switch |
| `verify-stale.ts` | Two-tab stale-snapshot immunity (silent mutations, burst, no reload) |
| `verify-glance2.ts` | Blocked-lane word (sidebar) + warning tab title, fresh/running transcript guidance, labelled Activity filters, Models save notice |
| `verify-models-bulk.ts` | Models Enable/Disable filtered (P1-11): filter-scoped counts, armed disable, filter-change disarm |
| `verify-agents.ts` | OpenCode agent selection: project default (crunch) on work executions, prompt-line per-run pin (plan), transcript agent label, Settings default/stage round-trip |
| `verify-ui-polish.ts` | UI polish tranches (TODO.factory.7 P1-1; lane ported in `.8` S4): badge tones, Preflight/Backups disclosures, Models filter height, compact transcript, plan starters + queued chips, `{{task.plan}}` warning, armed Load-built-in + caret insert, Activity pause-live, mobile queued chips fit |
| `verify-wrapup.ts` | Wrap up & hand off (`.8` S5): gauge ≥90% warns inline, synthetic handoff writes + commits `TODO2.md`, session ends, next turn lands Fresh on it |
Deleted with Layout mode in `.8` S4: `verify-layout.mjs` (its
persistence behavior has no successor — there is no layout state).

`harness.ts` holds the shared scaffolding (server boot, typed WS caller,
repo maker, scripted bins, browser pages, checker). New UI checks go
here on the harness — do not add new scratch rigs.

## Still scratch-only (not ported)

Older rigs remain in `/tmp/opencode/b4-verify/` on the dev machine
(uncommitted; will be lost on machine rebuild — port on demand, in
this order of regression value): `verify-lane-slotwait` /
`verify-slotwait` (provider-slot waits), `verify-armed` /
`verify-confirms` (armed two-step confirms), `verify-fleet` /
`verify-redesign` (fleet-glance #1, lane redesign), `verify` (B4
baseline), `verify-probe` (model probe counts), `verify-bind`
(0.0.0.0 bind/preflight), `rehearse-g1g3` (Stage-B G1→G3 rehearsal —
superseded by `factory:pilot` for the server half; its UI half is
the pilot-gate evidence shape when the pilot revives),
`measure-output` / `big-opencode` / `hang-opencode` (fixtures and
perf measurement, not checks).
