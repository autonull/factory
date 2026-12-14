# Software Factory — Plan v6: Pilot & Remaining Work

**Status:** Active plan. Supersedes the remaining-work/backlog sections of
`TODO.factory.3.md` (kept as shipped history, with `TODO.factory.2.md` and
`TODO.factory.1.md` before it). Do not rebuild shipped pieces.

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS).

---

## Current state (2026-12-14)

- Milestones A–E complete (walking skeleton → reliability → verification →
  review/maintenance → hardening), then terminal-tab redesign (`.2`),
  then four simulation passes (`.3` + below) fixing operator-action bugs
  the happy-path tests missed: pause/stop/resume semantics, intervention
  recovery, provider failover/cooldowns, instance lock, loopback+token
  auth, verification rehash/abort, git timeouts and scoped commits,
  recovery orphan identity, timer/disk-full survival, URL-synced view
  state, keyboard/ARIA, mobile layout.
- **83 tests passing** (`pnpm factory:test`), `tsc` clean (backend +
  dashboard), `pnpm factory:toy` green (fake agent + dashboard HTTP 200).
- Safety posture: starts paused, loopback bind by default, one global
  execution (`MAX_EXECUTIONS=1`), clean-tree gate on first dispatch,
  destructive-git shim, no branch requirements (current branch, like a
  terminal tab). Unattended multi-hour runs still want the egress
  allowlist/container recipe in `factory/SECURITY.md`.

## Remaining work (genuine)

1. **Operator pilot on one real project — the only open gate.**
   Smallest repo, clean tree, current branch. Suggested first click:
   ▶ Summarize status. Pilot is ready when a fresh operator can, from
   the lane alone: (a) see what the tab is doing, (b) paste/run a prompt
   in under three clicks, (c) see what runs next, (d) stop it, (e) see
   the commit and verification result — without opening Settings.
   Go/no-go notes from the pilot go in this file (dated section), not
   in code comments.
2. **Optional multi-hour provider-backed soak** — operator-gated only
   (`pnpm factory:soak` exists; never run unprompted).

## Simulation pass #4 (2026-12-14) — shipped

Targeted at paths the earlier passes touched only lightly: file-read
bounds, pid identity, log hygiene, UI-facing git latency, cross-tab
settings conflicts, and numeric-field editing.

- **Bounded reads** (`apps/backend/src/files.ts`): TODO completion scan,
  prompt context, and review-verdict reads now cap bytes
  (head/tail windows) instead of loading whole agent-grown files —
  a giant TODO can no longer OOM the factory during a routine check.
  Directory/unreadable TODO paths read as missing (clear block, not a
  reconciler mystery error).
- **Instance lock vs recycled pids**: takeover refuses only pids that
  still look like a factory process (same process, or `/proc` cmdline
  naming the entry point); a recycled unrelated pid no longer blocks
  startup forever.
- **Token log redaction**: the access-log serializer strips `?token=`
  from WS upgrade URLs (credentials were landing in on-disk logs).
- **UI git fuse**: `project.git` reads run under a 5s timeout (was the
  30s integrity timeout — WS requests serialize per client, so one hung
  repo froze the whole tab). `project.verification` history clamped to
  the newest 100 runs (was unbounded ascending `.all()`).
- **Settings two-tab conflict**: if saved workflow config changes under
  a dirty form, the operator gets an explicit notice + "Reload saved
  values" instead of silently last-save-wins overwriting the other tab.
- **Numeric fields**: Lane repeat and JobEditor cooldown accept empty
  while typing, disable submit while invalid, and revert/clamp on blur
  (were snapping to 1 mid-edit or submitting 0/NaN).

## Explicitly deferred (unchanged unless the pilot says otherwise)

- **Multi-hour soak** — operator-gated. Never run unprompted.
- **Off-machine backups + restore command** — non-essential; manual
  restore procedure is in `factory/README.md`.
- **Indexed event search** — Activity filtering exists; full-text index
  when event volume makes it necessary.
- **Delta snapshot patches** — full snapshots today; revisit only if
  snapshot size/latency measurably hurts on the operator's projects.
- **Tailwind** — rejected; plain CSS (rem/em/vw/clamp) stays.
- **Cron schedules for prompt jobs** — manual / on-idle only today.
- **Per-project model overrides** — global queue order + per-job
  preferred model today.
- **Side-by-side multi-lane split view** — only if tab-switching hurts
  in the pilot.
- **Activity virtualization** beyond memoized rows — cap loaded rows
  if the pilot loads thousands.
- **Settings route-change dirty warning** — tab-close warning shipped;
  in-app navigation away from a dirty form is still silent.
- **External-vs-agent commit attribution** when a user and the agent
  edit the same files mid-run is fundamentally ambiguous; scoped
  commits + dirty-remainder warnings are the mitigation.

## Pilot acceptance checklist

Run on disposable data first (`pnpm factory:toy`), then the real pilot:

- [ ] Fresh start: dashboard loads, system paused banner shows why,
      preflight panel explains any failure in plain words.
- [ ] Register/select the pilot repo; queue TODO + one-off prompt.
- [ ] Watch a run live, scroll up (pin releases), jump back (↓ live).
- [ ] Provider failure mid-run fails over without losing progress.
- [ ] Stop halts + pauses; Resume continues the same task.
- [ ] Block (e.g. dirty tree) → intervention explains the fix;
      Resolve requeues, Dismiss abandons (two-step).
- [ ] Verification gate result visible on the lane; commit recorded.
- [ ] Restart the server mid-run: no duplicate execution, no double
      commit, lane recovers to a sane state.
- [ ] Mobile 390px: lane usable, nav scrollable, queue actions usable.

## Hard constraints (do not violate)

1. **Do not touch the operator's existing repositories** except through
   the factory's own queued work. No branches created by operators'
   tooling; agents run on the checked-out branch.
2. **No soak runs** until the operator explicitly says so.
3. **Backups and search are non-essential** — don't prioritize them.
4. **Symlinked repos are supported** (canonicalized via `realpath`).
5. **Dashboard over plain HTTP/LAN** — never secure-context-only APIs
   (e.g. no `crypto.randomUUID`).
6. **Validate on toy data only** until the operator pilots one real
   project: `pnpm factory:toy` (fake agent), optionally the real-model
   `TOY_MODEL=…` pass. Loose behaviour-level tests only — no brittle
   exact-string assertions, batch test executions.

## Validation habit for UI changes

`pnpm exec tsc --noEmit` (root + dashboard) + `pnpm dashboard:build`
(+ targeted tests when backend changes), then headless-Chromium
screenshots at desktop (1600×1100) and true-390px mobile on a seeded
temp instance — read the PNGs, fix disasters, re-shoot. Note: plain
`--window-size=390` clamps to a 675px layout viewport in this Chromium;
use CDP `Emulation.setDeviceMetricsOverride` for honest 390px shots
and `scrollWidth` checks.
