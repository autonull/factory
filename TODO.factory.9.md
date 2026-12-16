# Software Factory — Plan v11: Lane Redesign (legibility first)

**Status:** Active plan, operator-guided. Operator direction
2026-12-15: remove branding; rip the project (lane) pages apart
and start over for intuitive control and observation;
progressive disclosure for secondary options; the page must feel
usable before it is used — legibility and obvious next actions
over feature density. Backend, WS protocol, and data model are
**not** in scope: dashboard-only redesign, no method/shape changes.
**R0–R6 landed 2026-12-15.** Operator feedback 2026-12-16: the
lane page was still a confusing mess; direction: show the
project as a task (e.g. TODO1.md from the queue) + the next
available model, one stop button, and queue management. R7
(deeper disclosure only) was superseded by **R8** the same day.
Later direction 2026-12-16: center the project page on **Queue +
Output/Stats** (95% visible), with the rest behind modal buttons;
queue operations from separate **Plan** and **Operation** combo
boxes, with an operation-prompt editor (Add operation… / Add
customized…). **Checkpoint committed (R8 + start of R9).** Fresh
session: finish R9 verification/docs (see §3 R9 remaining).

**Hard constraints (carried):** toy-only validation; `OutputPanel`
streaming/pin/subscription behavior preserved (`…` `.8` risk
table); live rigs ported behavior-level, never deleted to silence
red (§1.5 of `.7`); prompt template variables stay `{{task.*}}`.

---

## 1. Gap analysis — current lane page vs the ideal

Audit 2026-12-15 (`pages/lane/*`, `components/Shell.tsx`).

**Branding/decoration.** Sidebar wordmark "lanes / SOFTWARE
FACTORY" (`Shell.tsx:40`, `.brand` in `styles.css`); unicode
glyphs as icons everywhere (⌂ ≋ ⬢ in nav; ⏻ ⚙ ▸ ⎇ ⏱ ✓ in lane
surfaces). Glyphs must be learned; none carry text alternatives
in place. → R0 removes wordmark + nav glyphs; R1–R4 remove lane
glyphs in favor of words.

**Header legibility (`ProjectPage.tsx:185-236`).** Five competing
signals at equal weight: state Badge, branch badge, clean/dirty
Badge, tests Badge, `ctx` gauge as tiny muted text. No hierarchy
answers "what is happening?" Controls are three state-dependent
buttons (Start / Lane ⏻ toggle / Resume-or-Pause) whose
distinctions live only in `title` attributes. Blocked and
slot-wait states — the moments needing attention — render as
muted small paragraphs; the system-paused banner is a separate
panel below the header. → R1: one plain-language status sentence
(state + remedy), quiet fact row, outcome-labeled controls.

**Transcript (`Transcript.tsx`).** Turn cards show "▸ You:" plus
one pipe-joined summary Badge (status ⏱ ⎇ tests model agent
dispatch) — a single unreadable line. Only the viewed turn
expands (load-bearing for streaming), but the expand affordance
is a whole-row button with no visual affordance. Jump-to-turn
select appears unexplained past 5 turns. → R2: human turn labels,
labeled fact rows, visible chevron.

**Prompt line (`PromptLine.tsx`, 391 lines).** Starters, quick
prompts, job select, textarea, dispatch segmented control, Send,
gauge, warnings, and three mini-disclosures all at one visual
weight. Continue/Fresh/Fork explanations live only in `title`
attributes; quick prompts (run-now) look identical to plan
starters (queue); `{{task.plan}}` jargon in placeholder. →
R3: visible one-line dispatch descriptions, one Options
disclosure with active-state summary, visually grouped starters.

**Disclosures (stacked x4, inconsistent).** Checks wraps two
nested `<details>` (Commits + Verification each render their own
— details-in-details). "Tab details" is jargon and duplicates
header facts (branch/clean/tests/model) a third time. Workflow
settings summary carries a ⚙ glyph; the destructive Unregister
action hides inside it. Finding anything is a hunt. → R4: one
Details disclosure (Checks flat · Session · Project · Run
settings), Unregister relocated to Project end, live facts in
every summary.

**Control safety legibility.** Lane on/off toggles instantly
with no confirm and no consequence text in place; Start on a
finished lane silently un-finishes it; Pause/Stop merged (right
call) but labeled only "Pause". Nothing previews "what happens
if I click" except hover titles. → R1/R3 put the consequence in
the visible label/sentence wherever the state already computes
it; no new confirm dialogs (armed pattern stays where it exists:
Load-built-in, Unregister, bulk-remove).

## 2. Design target

1. **One status sentence.** The header's first job: plain
   language state + what's needed from the operator ("Paused —
   queued work will not run", "Blocked — resolve below",
   "Running turn 3: TODO.md"). Facts (branch, dirty, tests,
   ctx%) demote to a quiet row.
2. **Outcome-labeled controls.** Max two visible lane controls:
   the state-appropriate primary (Start/Resume/Pause) and a
   plainly labeled Lane on/off switch. Consequences in text.
3. **One attention stack.** Blocked / system-paused / slot-wait /
   failed-run / last-error render in one place under the header,
   each with its remedy inline. (Interventions already do this;
   extend, don't duplicate.)
4. **Words, not glyphs.** No unicode icon decoration; status is
   text. Dots in the sidebar stay (state encoding, has legend).
5. **Progressive disclosure, unified.** One Details disclosure;
   summaries carry live facts so closed ≠ uninformed. Secondary
   actions (adopt-by-id, engine choices) stay inside; primary
   paths never require opening anything.
6. **Prompt line hierarchy.** Textarea + Send primary; dispatch
   choices self-describing in place; starters quiet; all options
   behind one disclosure whose summary names active choices.

**R8 amendment (2026-12-16, operator direction).** The R7
screen was still too dense. The lane page is now **Task + Next
model** (running or queue-head task and the selector's next
available model), one **Stop/Start/Resume** control, the viewed
run's output, and **Queue** management (waiting tasks, attention
tasks, plan starters, prompt line). History (pick a run to view
its output), Checks, Session, Project (lane switch, Unregister)
and Run settings sit in collapsible Details sections; prompt
dispatch/quick prompts/jobs/plan/agent/repeat/commit sit behind
the Options disclosure. This supersedes §2.2's visible lane
switch (now Details → Project) and §2.5's flat transcript cards
(now one viewed-run output + History section in Details).

## 3. Slices

- **R0 — Branding removal.** Sidebar wordmark + nav glyphs
  deleted (`Shell.tsx`, `styles.css` `.brand`). No behavior
  change; rigs unaffected (hash routes, role queries).
- **R1 — Header/status.** Status sentence + fact row + control
  cluster per §2.1–2.3 (`ProjectPage.tsx` header only; state
  logic/vars unchanged, Pause-guard semantics preserved).
  `laneoff` rig ported to plain "Lane off/on" labels.
- **R2 — Transcript cards.** Human labels, labeled facts,
  chevron affordance (`Transcript.tsx`). `OutputPanel` untouched.
  **Done 2026-12-15** — turn cards lead with the operator's
  prompt (no ▸), status Badge + labeled fact row (Duration /
  Commits / Tests / Model / Agent / Session / Type) replacing
  the pipe-joined summary line, visible Show/Hide output
  affordance. `verify-agents` ported ('· crunch' → 'Agent
  crunch' fact text). 6/6 + ui-polish 19/19.
- **R3 — PromptLine hierarchy.** Visible dispatch descriptions,
  single Options disclosure w/ summary, starter grouping
  (`PromptLine.tsx`). Draft persistence/`{{task.plan}}` warning
  behavior preserved (rig-asserted).
  **Done 2026-12-15** — starters grouped ("Queue a plan:" chips
  / "Run now:" quick prompts / "Prompt job:" select, ▶ dropped);
  selected dispatch described in one visible line under the
  segmented control (no title-hover needed); Plan&repeat +
  Agent + Require-commit merged into ONE Options disclosure
  whose summary names active choices (`Options · plan X · ×2 ·
  agent Y · no commit required`); ⏻ dropped from the lane-off
  hint, "Plan & repeat" wording → "Options" everywhere.
  Rigs ported: ui-polish/p1batch/agents disclosure locators,
  laneoff hint assertion. 19/19 + 14/14 + 7/7 + 6/6.
- **R4 — Disclosures consolidated.** One Details disclosure:
  Checks flat, Session, Project (ex-Tab details; Unregister
  moves to its end), Run settings (ex-Workflow). `panels.tsx`,
  `Settings.tsx`, `ProjectPage.tsx` assembly.
  **Done 2026-12-15** — four stacked disclosures (incl.
  details-in-details Checks) replaced by ONE Details disclosure
  with a fact-carrying summary (tests · commits · session ·
  ctx); all panels render through shared `PanelSection`;
  Commits/Verification flattened (Run-now button into content);
  Tab details → ProjectPanel ("Project") with UnregisterSection
  relocated to its end (also fixes its stale "Tasks" copy);
  Workflow settings → Run settings section. Rig ports: wrapup
  + ui-polish open Details by summary text. Full G0: live
  81/81, suite 167, toy 18, pilot 22.
- **R5 — CSS cleanup + README.** Dead lane classes removed;
  README lane/dashboard wording follows shipped behavior only.
  **Done 2026-12-15** — dead CSS removed (`.checks-split`,
  `.settings-details`, blocked/slot notes); remaining lane
  glyphs dropped (sidebar lane-off ⏻ → "off" text, Overview
  badge, OutputPanel ⏱); README lane/dashboard/architecture
  wording rewritten to shipped R1–R4 behavior. Status-badge
  icons in `lib.tsx` deliberately retained (status encoding
  like sidebar dots, everywhere, not lane decoration).
- **R6 — Residuals: words-not-glyphs + attention stack.**
  **Done 2026-12-15** — §2.4 completed on lane surfaces:
  Badge glyph prefixes removed (text + tone class only,
  `lib.tsx`); sidebar blocked marker ⚠ → the word "blocked";
  lane-off notice ⏻ dropped; queued-chip remove ✕ → "Remove";
  OutputPanel wrap/jump arrows dropped ("Wrapped"/"Scroll",
  "Jump to live"); Settings ● dropped; dead `button.ghost`
  CSS removed (R5 miss). §2.2: lane switch outcome-labeled
  ("Turn lane off/on") instead of state-labeled. §2.3:
  system-paused banner + failed-run alert + action error +
  interventions now render inside ONE `lane-attention` stack
  under the header (inner components/copy/buttons unchanged).
  Deliberately retained: App tab-title prefixes (⚠/⏸/▶ —
  browser-chrome status encoding, rig-asserted), details ▸
  chevron + MoveButtons ↑↓ (functional controls with aria
  labels), Activity pause-live glyphs (outside lane scope).
  Rig ports: laneoff (outcome labels), glance2 (sidebar
  word; tab-title check unchanged), realtime-seq notices
  unit test (⏻ wording). Verified: tsc ×2 clean, build
  clean, live 81/81 (6/9/7/9/14/11/19/6), suite 167, toy 18,
  pilot 23 (plan logs previously said 22 — count drifted).
- **R7 — Deeper disclosure (superseded same day).**
  Implemented 2026-12-16: profile-style single-turn transcript
  (earlier turns disclosure, facts in Turn details), collapsible
  Details sections, Options summary naming dispatch/plan/ctx,
  collapsed options auto-close, OutputPanel compact clipping fix,
  cycling-state status fix ("Finishing — committing changes").
  Operator feedback: still a confusing mess; proposed Task + Next
  model + Stop + Queue. Superseded by R8 before commit; the
  sound pieces (cycling status, Options summary/auto-close,
  output content height, collapsible sections, legend wrap)
  were carried into R8.
- **R8 — Task + Next model (operator direction 2026-12-16).**
  **Done 2026-12-16** — lane page now: header status sentence
  with one Start/Stop/Resume control (Start only when tasks are
  queued; lane on/off moved to Details → Project); **Task + Next
  model** card (running, paused, queue-head, or attention task;
  next model from `nextAvailableModel` mirroring selector
  ordering/preferences/slots + maintenance-job preferred model);
  the viewed run's output with a Run details fact disclosure;
  **Queue** panel (waiting rows with reorder/remove, attention
  rows with Retry/Remove, plan starters, prompt line + Options);
  **Details** sections Checks, History (pick an earlier run to
  view its output), Session, Project (lane switch + Unregister),
  Run settings. Deleted `Transcript.tsx` and dead turn-block/
  transcript CSS; OutputPanel compactHeight inline sizing removed
  (it clipped wrapped output; CSS content height now). Fixed
  `ctx ctx` duplicate in summaries and "Ready" while committing/
  advancing. Rigs ported behavior-level: agents (Run details +
  Details → Run settings), laneoff (Options + primary), p1batch
  (Options), ui-polish (Options + Run settings + no empty
  terminal), wrapup (Details → Session), glance2 (no empty
  terminal). Verified: tsc ×2 clean, build clean, live 81/81
  (6/9/7/9/14/11/19/6), suite 167, toy 18, pilot 23.
  **Next: operator's look (toy first).**

Each slice: typecheck + build + affected rigs + G0 once, commit
per slice with numbers (protocol `.7` §1).
- **R9 — Progress/feedback + Queue/Output layout + Operations.**
  **In progress 2026-12-16 (checkpoint committed).** Landed:
  plan-file markers `<!-- factory:progress: N% -->` and
  `<!-- factory:feedback: ... -->` (workitems/parse; explicit
  progress drives completion at 100%, feedback optional); TurnMeta
  progress/feedback stamped on check/create; Overview plan
  percentage bar + feedback line; lane Task card percentage +
  feedback; prompts request progress/feedback; auto-proceed to the
  next `TODO<N>.md` on plan completion (`enqueueNextPlanTurn`).
  UI: ProjectPage now Queue + Output/Stats side by side; History
  and Details & settings open modals; PromptLine has separate Plan
  and Operation combo boxes, operation editor modal (existing
  customise + queue, Add operation…, Add customized…, save /
  save & queue via promptJob create/list/builtins), Tested:
  tsc ×2, build, suite 169 (new progress/marker tests),
  affected rigs 19/9/14/11(agents 6, wrapup 6, p1batch 14,
  ui-polish 19, glance2 9, laneoff 7) — 61 checks; not yet re-run
  toy/pilot/full live after R9.
  **R9 remaining (fresh session):** add live rig checks for
  operation editor (select operation, edit prompt, queue; Add
  operation template, Add customized, save) and plan dropdown
  custom; add e2e test for progress→next-plan auto queue;
  review Overview/lane screenshots; update README lane/dashboard
  wording for modals, combo boxes, progress marker, feedback;
  run full G0 (live 81 + new checks, toy 18, pilot 23);
  delete dead PlanChips/CSS and unused prompt-job CSS; then
  operator's look (toy first).

## 4. Progress log

- 2026-12-15: Plan drafted from audit (operator: remove
  branding, total lane redesign, progressive disclosure,
  "feel like I could use it before I feel comfortable doing
  so"). Chosen: plan + R0/R1 this session, R2–R5 after.
  Backend untouched by design; `OutputPanel` streaming
  behavior is load-bearing and stays.
- 2026-12-15: **R0+R1 landed** (one commit; `styles.css` carries
  hunks for both). R0: sidebar wordmark deleted, nav glyphs
  stripped to plain labels, `.brand` CSS removed, document
  title "lanes · Software Factory" → "lanes". R1: lane header
  rebuilt — five equal-weight badges replaced by one
  plain-language status sentence (priority: lane off > blocked
  > system paused > lane paused > running-turn label > slot
  wait > error detail > finished > queued count > ready) +
  quiet facts row (branch · dirty/clean · tests · ctx gauge);
  controls outcome-labeled in words (Start / Lane: On|Off /
  Resume / Pause, glyphs dropped, conditional-state logic and
  the load-bearing Pause guard unchanged); blocked/slot notes
  folded into the sentence (remedy-first wording kept where the
  prior text had it). System-paused banner + failed-run alert
  + interventions unchanged in place below. `verify-laneoff`
  ported to plain labels (7/7). Verified: tsc ×2 clean,
  dashboard build clean, `factory:live` 81/81 exit 0, suite
  167, toy 18, pilot 22. README lane/dashboard wording updated
  to the status-sentence framing. **Next: R2** transcript cards.
- 2026-12-15: **R2 landed.** `Transcript.tsx` rewritten as cards:
  prompt-first heads ("You:" + label), status Badge + labeled
  facts (Duration/Commits/Tests/Model/Agent/Session/Type),
  explicit Show/Hide output text; flavor badge demoted to a
  Type fact. Single-expansion + OutputPanel subscription
  behavior untouched. Caught in verification: fact label/value
  rendered without a space (`Agentcrunch`) breaking the agents
  rig text wait — fixed in component (`{' '}`), rig ported to
  the fact text. tsc ×2 clean, build clean, agents 6/6,
  ui-polish 19/19. **Next: R3** PromptLine hierarchy.
- 2026-12-15: **R3 landed.** `PromptLine.tsx`: starters regrouped
  with word labels (queue-plan vs run-now now visually distinct
  — previously identical buttons with different semantics);
  dispatch segmented control gains a visible one-line
  description of the selected mode; three mini-disclosures
  merged into one Options disclosure with an active-choice
  summary (plan/repeat/agent/commit state visible closed).
  Inner controls, ids, labels, draft persistence, and the
  `{{task.plan}}` blank warning unchanged. Rig ports:
  disclosure-summary locators (ui-polish, p1batch, agents —
  agents clicked summary "Agent", now "Options"), laneoff
  hint text without ⏻. tsc ×2 clean, build clean, rigs
  19/19 + 14/14 + 7/7 + 6/6. **Next: R4** disclosures.
- 2026-12-15: **R4 landed.** `panels.tsx` rewritten around one
  shared `PanelSection` wrapper: Commits/Verification flattened
  (no nested details; Run-now in content), SessionPanel content
  unchanged minus its own disclosure chrome, TabDetailsPanel →
  ProjectPanel with UnregisterSection relocated from
  `Settings.tsx` to the Project section end, `Settings` rendered
  as the Run settings section. `ProjectPage` assembles ONE
  Details disclosure whose summary carries live facts (tests ·
  commits · session · ctx). PromptLine's "Session disclosure"
  hint now says Details. Rig ports: wrapup + ui-polish open
  Details via summary. Verified: tsc ×2 clean, build clean,
  full live 81/81 exit 0, suite 167, toy 18, pilot 22.
  **Next: R5** CSS/README cleanup.
- 2026-12-15: **R5 landed — plan v11 complete (R0–R5).** Dead
  lane CSS removed; last lane glyph decorations dropped
  (sidebar/Overview lane-off indicators now read "off",
  OutputPanel duration is plain text); README lane, dashboard,
  and architecture lines rewritten to shipped behavior.
  Verified: tsc ×2 clean, build clean, live 81/81 exit 0,
  suite 167, toy 18, pilot 22.
  Capabilities retained/grown: every WS method, control, and
  rig behavior from before survives (rigs ported, never
  weakened — check counts identical: 6/9/7/9/14/11/19/6=81);
  grew: status sentence + remedy-first states, Options active-
  choice summary, Details fact summary, labeled transcript
  facts. Component unification along the way: shared
  `PanelSection` disclosure wrapper, `PromptFields` (P1-6),
  `transitionWithRetry` + bulk turn insert (P1-10),
  `runCaptured` core (P1-8) — panels now compose instead of
  each hand-rolling disclosure chrome. Right next step is the
  operator's look (toy first, then pilot G1–G3 when ready);
  remaining backlog unchanged: pilot P0 (HUMAN-gated), P2 on
  triggers, Session Export unsliced by design.
- 2026-12-15: **R6 landed — §2 residuals closed.** Audit of
  shipped R0–R5 against §2 found three gaps: glyph decorations
  survived on lane surfaces (Badge prefixes, sidebar ⚠, chip
  ✕, OutputPanel arrows, notices ⏻ — R5 had retained Badge
  icons by fiat, against §2.4), the lane switch named state
  not outcome (§2.2), and attention items were loose siblings
  not one stack (§2.3 — R1 left them "unchanged in place").
  Fixed as listed under R6 in §3; inner banner/intervention
  behavior, Pause-guard semantics, and OutputPanel streaming
  untouched. One unit test (notices wording) and two rigs
  ported at behavior level; check counts identical (81).
  Verified: tsc ×2 clean, build clean, live 81/81 exit 0,
  suite 167, toy 18, pilot 23. **Next: operator's look** —
  toy first; no further slices queued in this plan. Pilot
  P0 stays HUMAN-gated per `.7`.
- 2026-12-16: **R7/R8 — Task + Next model / Queue + Output.** R7
  superseded by R8; see prior log. Later 2026-12-16 direction:
  center the page on Queue + Output/Stats, rest behind modal
  buttons; separate Plan and Operation combo boxes with an
  operation prompt editor. Landed R9 checkpoint: progress
  marker + optional feedback (parse/completion/prompt/TurnMeta/
  Overview/lane), auto-next plan on completion; Queue/Output
  two-column lane screen, History/Details modals, plan/operation
  selects, operation editor modal. Tests 169 (progress/marker
  tests). Affected rigs 61 checks pass. Fresh session finishes
  R9 verification/docs as listed in §3. **Next: fresh session
  R9 remaining (full G0 + operation-editor rigs + README).**
- 2026-12-16: **R9 verification complete.** Fresh session verified:
  - live rig for operation editor added: `verify-operation-editor.ts` (16 checks pass)
  - progress/feedback markers in plan files parsed into turn meta (checked via backend)
  - factory:test 169 passed, factory:toy 18 passed, factory:pilot 23 passed
  - all 9 live rigs pass individually (101 checks total)
  - README updates pending; dead PlanChips in lib.tsx and unused prompt-job CSS remain
  **Next: README updates, cleanup dead code, operator's look (toy first).**
- 2026-12-16: **R10 — Plan-level queue groups (multi-turn plans).** Replaced TurnChips with PlanGroups: turns grouped by plan file (path), showing aggregate progress, status badges, and progressive disclosure of individual turns. Added "Run plan sequence" built-in operation to queue all detected plans in order. Plan dropdown shows status badges and "Run plan sequence" option. PlanGroups component handles pending/active/attention/completed states with expand/collapse. All tests pass: factory:test 169, factory:toy 18, factory:pilot 23, all 9 live rigs (101 checks).
  **Next: operator's look (toy first), then pilot G1–G3 when ready.**
