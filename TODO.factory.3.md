# Software Factory — Plan v5: Remaining Work & UI Roadmap

**Status:** `TODO.factory.2.md` is complete except the operator pilot (its
§6/§7 checkboxes are stale — the progress sections there are authoritative).
This file is the active plan: genuine remaining work, still-deferred items,
and the prioritized UI backlog. Shipped history lives in TODO.factory.2.md
and `git log` — do not rebuild shipped pieces.

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS).

---

## Remaining work (genuine)

1. **Operator pilot on one real project — the only open gate.**
   Smallest repo, clean tree, current branch. Suggested first click:
   ▶ Summarize status. Ready when a fresh operator can, from the lane alone:
   (a) see what the tab is doing, (b) paste/run a prompt in under three
   clicks, (c) see what runs next, (d) stop it, (e) see the commit and
   verification result — without opening Settings.
2. **Housekeeping only:** TODO.factory.2.md §6/§7 boxes were never ticked
   (work was tracked in its progress sections instead). No code action;
   tick or ignore next time the file is touched.

## Explicitly deferred (carried from TODO.factory.2.md §9 — unchanged)

- **Multi-hour soak** — operator-gated. Never run unprompted.
- **Off-machine backups + restore command** — non-essential.
- **Indexed event search** — Activity filtering exists; a full-text index
  is deferred until event volume makes it necessary.
- **Delta snapshot patches** — full snapshots today; revisit only if
  snapshot size/latency measurably hurts on the operator's projects.
- **Tailwind** — rejected; plain CSS (rem/em/vw/clamp, no px) stays.
- **Cron schedules for prompt jobs** — manual / on-idle only today.
- **Per-project model overrides** — global queue order + per-job preferred
  model today.
- **Side-by-side multi-lane split view** — lanes are switchable tabs;
  split only if the pilot shows tab-switching pain.

## UI improvement backlog (prioritized, small slices)

- **Queue drag-to-reorder** — HTML5 drag on queue rows (same pattern as the
  lane dock grips); ↑↓ remains the touch/keyboard path.
- **Dock beyond the lane** — if lane docking proves used, reuse the pattern
  for Overview sections (Projects / Register / Preflight / Backups).
- **Activity links** — project filter by name (not raw id), and click an
  event through to its lane.
- **Find-in-terminal** — evaluate only: search/highlight inside OutputPanel
  output, weighed against minimalist clutter.
- **Split-view experiment** — two lanes side-by-side on wide screens; only
  post-pilot, only if wanted (see deferred list).

Recently shipped (do not redo): terminal-first lane with dockable panels
(`⛶ Layout`, persisted per device), proportional responsive CSS, keyboard
workflow (`/`, `⌘↵`, `Alt+1-9`, `?` help), terminal wrap/elapsed/session
bridge, in-UI repository registration, brand-free chrome (no “Factory”
labels in the UI; title is `lanes`).

## Architecture pass (2026-12-13)

- **Dashboard monolith split:** `App.tsx` 2,400 → 95 lines. Pages live in
  `pages/{Overview,Lane,Prompts,Settings,Activity,Models}.tsx`, shared
  chrome in `components/{Shell,Interventions}.tsx`, shared format/Badge/
  state helpers in `lib.tsx`, hooks in `hooks.ts`; `App.tsx` owns routing
  and keyboard shortcuts only. Page modules are the unit for future UI work.
- **Backend queue allocation unified** in `tasks/service.ts`:
  `maxQueuePosition` / `nextQueuePosition` / `frontQueueStart` /
  `insertQueuedTask`, reused by create/createMany/createPrompt task paths
  and the maintenance run/ensure paths (front + repeat semantics preserved).
- **Caution:** React UMD global types can hide a missing hook import from
  `tsc` (bit Settings/Models `useEffect` at runtime; CDP screenshots caught
  it). Import hooks explicitly per module and keep screenshot verification.

## Hard constraints (carried — do not violate)

1. **Do not touch the operator's existing repositories.** No edits, no
   branches (agents run on the checked-out branch, like a terminal tab).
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

`pnpm exec tsc --noEmit` + `pnpm dashboard:build` (+ targeted tests when
backend changes), then CDP screenshots at desktop (1600×1100) and mobile
(390px) on a seeded temp instance — read the PNGs, fix disasters, re-shoot.
