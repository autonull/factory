# Software Factory — Plan v8: Remaining Work & Improvements

**Status:** Active plan. Supersedes the remaining-work section (§6) and
open-gap lists of `TODO.factory.5.md` (v7); `.5` remains the history
record for shipped milestones/passes (`.1`–`.4` likewise).
**Operator direction 2026-12-14:** the HUMAN pilot (Stage B, `.5` §3
gates G1–G4) is **deferred indefinitely** — agent work continues
indefinitely on toy/scratch data only, improving UI/UX and hardening
for whenever the pilot is revived. Gates and exit criteria are
unchanged; nothing below pre-empts them with speculative builds.

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS).
**Bind:** `0.0.0.0` by default since R7 — other LAN hosts open
`http://<this-host>:8091/`; `FACTORY_TOKEN` optional (tokenless LAN
warns in preflight), `HOST=127.0.0.1` pins loopback.

---

## Current state (2026-12-14)

- **98 tests passing**, `tsc` clean (backend + dashboard + scripts),
  `factory:toy` 17/17, `factory:pilot` 23/23. Branch is 61 commits
  ahead of origin (not pushed).
- Shipped 2026-12-14 (this session, oldest→newest): provider-slot
  waits (lanes park in `preparing`, no false interventions) ·
  Lane slot-wait note + verification Run-now guard + client timeout
  budgets · fleet-glance #2 (sidebar ⚠, tab-title ⚠, terminal
  empty-state guidance, Activity labels, Models save notices) ·
  armed confirms at every destructive site (zero native `confirm()`)
  + 44px mobile field tap targets + `:focus-visible` field outlines ·
  LAN bind default `0.0.0.0` (R7) · Prompts screen removed, full
  OpenCode model catalog auto-imported at boot (discovered models
  **disabled** until enabled), Lane streamlined (quick prompts in
  Composer, single Pause button, trimmed header badges) · prompt-job
  seeding restored at registration + boot heal (see below).
- **Prompt jobs:** built-ins are seeded per project from backend
  config (`apps/backend/src/prompts/seeds.ts`) at registration and
  healed at boot (`recover()` → `seedPromptJobs`, idempotent by
  name). They run from the lane Composer's Prompt-job mode (prompt
  loads into the textarea, editable per-run). There is deliberately
  **no prompt-editor screen** (operator direction); definitions are
  edited in config. Caveat carried to §2: seeded prompts are frozen
  at seed time — editing `seeds.ts` does not update existing rows.
- **Models:** env presets (`FACTORY_MODELS`) seed enabled on an empty
  catalog; first boot with only presets auto-discovers the full
  `opencode models` list in the background (never blocks listen).
  Discovered rows insert disabled. Models page filters
  (search/provider/enabled-only + counts) handle 800+ rows.
- **Proven on disposable data** (from `.5`, all still valid):
  verification-gated commits under both git policies, provider
  failover + cooldowns, Lane Pause/Resume on the same task, slot
  waits auto-dispatching, dirty-tree interventions (Resolve/
  Dismiss/Retry, armed confirms), SIGKILL restart mid-run with
  orphan recovery, live terminal scroll-pinning, mobile layout,
  two-tab stale-snapshot immunity, disconnect banner + reconnect.
- **Live browser evidence** for UI passes lives in uncommitted
  scratch rigs (`/tmp/opencode/b4-verify/verify-*.mjs`, 16 scripts);
  committed suites stay loose/behavior-level by design (`.5`
  constraint 5). See §2 P1-9 for the commit-or-keep decision.
- Deps lean and mature (unchanged): Fastify + WS + static, `ws`,
  better-sqlite3 + Drizzle, `pino`, `zod`, `ulid`; dashboard React +
  zustand + vite. No UI-test harness (by design).

## 1. Session protocol (how future sessions should work this plan)

1. Read this file, `factory/README.md` gate sheet, and `STRATEGY.md`.
2. Validate on toy/scratch only (temp DBs/repos + scripted adapters +
   scratch browser rigs). Batch test executions; run the full G0 set
   (`factory:test`, `factory:toy`, `factory:pilot`, `tsc` ×2) once
   per slice, not per tweak.
3. UI changes get a live browser check (adapt a
   `/tmp/opencode/b4-verify/verify-*.mjs` rig; uncommitted scratch is
   the house pattern until P1-9 decides otherwise).
4. Update this file's Progress log + the relevant item when shipping;
   commit per slice with G0 numbers in the message. Never push
   unprompted; never touch a real repo (hard constraint 1 below).

## 2. Remaining work (prioritized 2026-12-14)

### P0 — On pilot revival (HUMAN-gated; do not pre-build)

- **Stage B→G4 pilot** (`.5` §3/§6-B8 unchanged): G1 shadow
  registration → G2 read-only Summarize → G3 first write
  (`verificationPolicy=required`, `gitPolicy=opencode_managed`, R2)
  on the smallest repo, operator present; G4 exit = ≥10 tasks +
  ≥1 server restart + ≥1 intervention handled. Agent stops at
  every gate; the operator names the repo.
- **B1 Stage-C runbook** from pilot notes (template already in
  `factory/README.md` "Pilot notes"): morning/evening routine,
  manual-fix-while-blocked guidance (`.5` §2 row 9 — edits while
  blocked/paused are the operator's; clean-tree gate is
  first-dispatch-only), rollback per gate. Upgrade sequence and
  restore drill already live in README/`.5` — the runbook promotes
  them, it does not reinvent them.
- **G4 evidence items** (collect during daily driving, then act):
  real-model output pace/readability in the `<pre>` terminal
  (`.5` §2 row 6); phone live-run feel and panel order (row 18 —
  dockable layout exists; change defaults only on evidence);
  fleet-glance remaining polish from experience at G5 (`.5` §4);
  B5 remainder — mid-run abort fidelity, permissions/session
  handling, real failure shapes (CLI adapter is proven; SDK/raw-`/api`
  revisit only per R1 trigger in P2).

### P1 — Agent-doable now (toy-verifiable; pick one per session)

1. **Quick-prompt resume semantics.** `runQuickPrompt` (`Lane.tsx`)
   unconditionally `system.resume` + `project.start`, silently
   undoing a deliberate system pause, while the composer queue path
   instead hints "Resume the system to run it". Decide and align:
   (a) keep run-now semantics but say so in the notice ("…system
   resumed"), or (b) respect paused/blocked like the composer.
   Recommend (a) + explicit notice. Live-check both branches.
2. **Seeded-job prompt drift.** `seedPromptJobs` skips existing
   names, so editing a built-in prompt in `prompts/seeds.ts` never
   reaches already-registered projects (the config-editing story
   depends on this). Decide propagation: sync prompt/description
   for seed-named jobs on boot/register (config-managed jobs), or
   document delete-and-reseed (`promptJob.seed` after API delete).
   Recommend sync-on-boot for seed-named rows + a test.
3. **Settings stage-template editor decision.** Lane ⚙ Settings
   still edits per-project Work/Review/Maintenance prompt templates
   (`Settings.tsx` promptFields; defaults from `prompt.defaults`).
   Operator direction steers prompt editing to config files.
   Decide keep (per-project DB overrides are workflow config, not
   the removed Prompts screen) or remove fields and rely on seeds.
   If removing: backend config fields stay API-settable; note the
   trade-off in README. Do not half-remove.
4. **Activity payload on touch.** Full payload is `title`-hover
   only (`ActivityRow`); phones get the 220-char truncation.
   Add tap-to-expand payload detail that does not fight the
   existing row-click-to-lane (selection guard is already there).
5. **Intervention dirty-file list.** `dirty_worktree` details show
   at most 8 files (`Interventions.tsx` detailLines) and the full
   list is a tooltip in Tab details. Surface the full list inline
   on the Lane when blocked so the operator can clean precisely
   the files named (feeds the P0 manual-fix guidance).
6. **Dead-code cleanup** (verified 2026-12-14): unused `query`
   variable in `App.tsx`; unused `follow` prop on `OutputPanel`
   (`Lane.tsx`, passed but never read). Delete both; `tsc` + one
   live lane check.
7. **Composer/queue a11y nits:** segmented control declares
   `role=tablist` without tab roles/`aria-selected` (either complete
   the pattern or drop the role); QueuePanel add-plan input has
   placeholder-only labelling (add `aria-label` like Activity's).
8. **Armed-confirm auto-disarm (decide, micro):** armed states
   currently never time out (house convention since Interventions).
   Either keep (deliberate: misclick-safe, no surprise) or add a
   consistent ~5s disarm everywhere. Low priority; do not mix
   conventions.
9. **Commit live-check rigs?** The 16 scratch rigs are the only UI
   regression evidence. Decide: commit a curated subset under
   `factory/scripts/live/` as manual-run scripts (not vitest, not
   CI — brittle-UI gravity is the known cost, `.5` §5), or keep
   scratch-only and accept rig loss on machine rebuild. If
   committing, port the shared boot/snapshot scaffolding once.
10. **API surface tidy (decide, low risk):** `model.discover` and
    `promptJob.create/update/delete/run` now have no dashboard
    callers (composer uses `task.createPrompt`; Import button uses
    `provider.probe`; Settings uses `prompt.preview`). Keep as the
    config-file/API editing surface (recommended; lifecycle is
    test-covered) or deprecate deliberately. No drive-by removal.
11. **Models bulk enable (only on operator ask):** enable/disable
    all filtered rows per provider for fast queue curation of the
    800+ catalog. Single toggles + filters exist; skip until asked.

### P2 — Gated / deferred (triggers; do not build early)

- **SDK / `opencode serve` / raw-`/api` adapter switch (R1):**
  revisit only on a version pair where prompt/health/wait/
  server-manager agree, or as a raw-`/api` spike during G4 with
  real failure shapes. B5 compat spike verdict stands: keep CLI.
- **Interactive terminal** (`xterm.js` + `node-pty`, D1/B6
  cancelled): only if the queued-run model proves insufficient
  during G4. Native-build weight on Node 26 is the known cost.
- **XState:** only if transition bugs recur (9-state table is
  small; historical bugs lived in handlers/IO/policy).
- **TanStack Virtual:** only on measured jank beyond today's caps
  (B9 measured: 30k events/20 projects snapshot ≈15ms median,
  terminal capped at 500k chars; re-measure if G4 shapes exceed).
- **`diff2html` in-lane diffs:** only if the pilot asks (commits +
  verification summaries are visible today).
- **Async git layer:** only if sync-git stalls bite during G4
  (30s timeouts fail loudly, ticks retry — `.5` §7). The hand-rolled
  argv layer's safety posture is the point; do not loosen it.
- **Second harness (Pi/aider/codex, R6):** only once factory
  daily-driving is routine, one adapter at a time behind
  `IOpenCodeAdapter`.
- **Unattended runs (D5):** only post-G4, with the `SECURITY.md`
  isolation recipe + a soak the operator explicitly approves.
  No soak runs until then (hard constraint 2).
- **LAN hardening beyond token:** token is opt-in (R7/R5 trusted
  network). TLS reverse-proxy recipe / in-app token UX only if
  the trust assumption changes. Never secure-context-only APIs.
- **Structured transcript vs `<pre>`:** decided keep `<pre>` at
  B5; revisit only if real-model output proves unreadable in pilot.

## 3. Decisions carried (status)

| ID | Decision | Status |
|----|----------|--------|
| D1 | Queued runs only, no PTY/xterm | Active; revisit only per P2 trigger |
| D2/R1 | Adapter switch evidence-gated; CLI fallback | Spike done 2026-12-14: keep CLI (SDK↔CLI skew shown 3 ways) |
| D3 | Agents run on checked-out branch; factory creates no branches | Active |
| D4 | Per-project parallel lanes, one execution/lane, ⏻ master switch, no global cap | Implemented + tested (`concurrency.test.ts`) |
| D5 | Attended until G4; unattended revisited post-G4 with soak | Active (pilot deferred) |
| D6 | Loopback-only exposure | **Superseded by R7** |
| D7 | Harnesses after G4 | **Superseded by R6** |
| R2 | Pilot G3: `verificationPolicy=required` + `gitPolicy=opencode_managed` | Active for revival (rehearsal used `factory_managed`) |
| R3 | 1 provider slot, raisable in Models UI; slot-full lanes wait in `preparing` | Implemented (`capacity-wait.test.ts`) |
| R4 | Terminal launcher only (`run.sh`); no systemd/pm2 | Active |
| R5 | No security project on the trusted LAN; token optional | Active (see R7 warn) |
| R6 | No second harness this era | Active |
| R7 | Bind `0.0.0.0` by default; tokenless LAN warns (non-critical); `HOST=127.0.0.1` pins loopback | Implemented + live-verified 2026-12-14 |
| — | Pilot deferred indefinitely; prompts edited in config (no editor screen) | Operator direction 2026-12-14 |

## 4. Risks carried

| Risk | Mitigation |
|------|------------|
| Two writers, one repo (biggest transition risk) | One-writer rule from G2 (factory lane XOR manual process); scoped commits + dirty-remainder warnings are backstop only |
| Factory commits unwanted work | G3 is one tiny watched slice; verification gate; rollback = manual `git revert` |
| Old opencode process alive at cutover | Operator stops it at G2 (HUMAN step); clean-tree gate blocks dirty starts |
| Provider auth absent in spawned env | Allowlisted env still passes `HOME`; verified at G2/G3; Models preflight catches absence |
| Backup mid-WAL-write / crash window | B2 drill passed; restore = stop server, swap DB, clear `-wal`/`-shm`; never copy live DB files |
| Sync git stalls lanes | Known; loud 30s timeouts + tick retry; async git only per P2 trigger |
| Tokenless LAN exposure (new default) | Accepted on trusted network (R5/R7); auth check warns every boot; token is one env var away |
| Auto-imported catalog overwhelms queue UI | Discovered models disabled by default; filters + counts; seed preset remains the only enabled model until curated |
| Config-edited prompts don't reach existing projects | P1-2 (seed drift) — until decided, edit via API/`promptJob.seed` after deleting the row |
| Scope creep (interactive terminal, SDK switch) | D1/R1 triggers in P2; spikes on toy data only, no production switch without evidence |

## 5. Hard constraints (carry-over, do not violate)

1. **Do not touch existing repositories** except through factory's
   own queued work after their cutover gate. No manual edits, no
   test runs inside them by the agent.
2. **No soak runs** until the operator explicitly says so.
3. **Backups/search/multi-lane-split remain non-essential** — don't
   prioritize beyond the B2 drill record.
4. **Dashboard over plain HTTP/LAN** — never secure-context-only
   APIs (the LAN bind is HTTP; `localStorage` token storage and
   same-origin WS are the ceiling).
5. **Validate on toy data only** until the pilot is revived.
   Loose behaviour-level tests; batch test executions; live-check
   UI with scratch rigs (P1-9 may change the rigs' home, not the
   loose-assertion rule).
6. **One writer per repo** during and after transition.
7. Symlinked repos supported; agents run on the checked-out branch
   unless D3 changes.
8. **Pilot is HUMAN-gated and deferred indefinitely.** Agent prep
   must never register, queue, or otherwise contact a real repo;
   gates in `.5` §3 are unchanged for revival.

## 6. Progress log

- 2026-12-14: Plan v8 drafted from `.5` + full audit. Immediate
  fix shipped with the draft: prompt-job seeding restored
  (registration + boot heal) after the Prompts-screen removal left
  new projects with no seeded jobs and a dead-end composer note.
  P1 items open; P0 gated on operator revival.
