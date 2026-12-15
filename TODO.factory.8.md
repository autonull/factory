# Software Factory — Plan v10: Session-Centric Refocus

**Status:** Active plan. Supersedes the UI direction of
`TODO.factory.7.md` (v9) — including its layout/panel investment
(P1-5 split) and the lane screen's terminal-first dock design.
`.7` P1 backend items not mentioned here (P1-6 Settings
extraction, P1-8 capture core, P1-10…12 micro-items) remain in
force via `.7`. `.7` §6 remains the history record (`.1`–`.6`
likewise). **Status update 2026-12-15: S0–S6 landed (see §7) —
this plan is complete.** Remaining open items carry in `.7`
(P1-6 Settings extraction, evaluated at S6 and deferred again;
P1-8 capture core; P1-10–12 micro-items) plus the HUMAN-gated
pilot P0; session Export remains unsliced by design (§2.2).

**Operator direction 2026-12-15 (this refocus):**
- Session scope is a **per-prompt choice**: dispatch a prompt as a
  continuation of the lane's existing OpenCode session, fork it, or
  start fresh. No global mode.
- Context-full is handled by **collecting remaining work into the
  plan file** — the existing `TODO<N>.md`, or the next in sequence
  (`TODO28.md`-style) when one file fills — mirroring the operator's
  own "Continue" prompts to the agent (short directive + plan file
  as shared memory), not by silent summarization magic.
- The UI goal is the ideal simple surface: one prompt line, the
  conversation/transcript, and a status strip. Everything else is
  progressive disclosure. Layout arrangement is *not* a feature:
  the screen is a single-column flow that needs no arranging.

**Repo:** `/home/me/bizagent`, factory app in `factory/` (pnpm, Node 26,
WS-only control plane, React dashboard, plain CSS).
**Bind:** `0.0.0.0` by default since R7 — other LAN hosts open
`http://<this-host>:8091/`; `FACTORY_TOKEN` optional (tokenless LAN
warns in preflight), `HOST=127.0.0.1` pins loopback.
**Pilot:** still deferred indefinitely (`.7` P0 unchanged); all
slices below are toy-verifiable and none pre-empts the gates.

---

## 1. Why refocus — the evidence

Audit 2026-12-15 (`opencode session export` of a live session +
adapter/schema inspection) established:

- **`opencodeSessionId` exists and is never used.** The column is
  in the schema (`db/schema.ts`), displayed in Tab details, never
  populated, never passed back. Every Factory execution is a cold
  `opencode run --model …` (adapter builds argv with model/agent/
  prompt only) that re-stuffs the entire task file + last-progress
  prose into a fresh session (`prompts/build.ts` `BUILT_IN`).
  Factory re-implements session memory by prompt-stuffing.
- **OpenCode already has the primitive.** `opencode run -s <id>`
  continues a specific session (creates if absent), `--fork`
  branches it, `-c` continues the directory's last session
  (fragile — never rely on "last"). Sessions are per-repo-directory.
- **Context occupancy is measurable.** Session export carries
  per-message `tokens {input, output, reasoning, cache.read}`.
  Occupancy ≈ latest assistant step's `input + cache.read`
  (cumulative input is the wrong measure: in a live 276-message
  session, latest steps read ~268k with cache while fresh input
  was ~1–3k). Per-model windows are in the models.dev cache
  (`~/.cache/opencode/models.json`: `limit.context`), the same
  catalog the Models page already imports.
- **The operator's own prompt pattern is the spec.** This
  session's prompts to the agent: one broad directive with
  autonomy bounds → terse continuations ("Continue refactoring",
  "Draft TODO…", "Revise/perfect/complete") that lean entirely on
  shared context → meta-refocus. Short prompts, retained memory,
  plan files as the durable cross-session record, human reviews
  results and redirects. Factory's cold-run queue is the batch
  approximation of that loop; the session-centric model below
  makes it the real thing.

## 2. The model

### 2.1 A lane is a conversation, not a batch queue

One lane (project) owns a **current session thread**. Work
arrives as **turns** (prompts). Each turn is dispatched one of
three ways, chosen per prompt in the UI:

| Dispatch | Command shape | When |
|----------|---------------|------|
| **Continue** | `opencode run -s <laneSessionId> <prompt>` | Default once a session exists: "continue", "fix that", next slice, answer review feedback |
| **Fresh** | `opencode run <prompt>` (new session; becomes the lane session if accepted as current) | New topic, poisoned context, post-handoff restart |
| **Fork** | `opencode run -s <id> --fork <prompt>` | Experiment / alternative attempt without disturbing the thread |

Today's cold-start loop (`task.create` → continue-template →
`maxContinuations` re-stuffs) becomes **Continue-plan**: a turn
dispatched (Continue while context allows) with the plan file in
context, looping only while checkboxes remain — same semantics,
but the agent's own in-session discoveries persist instead of
surviving only as `lastProgress` prose.

### 2.2 Plan files are the cross-session memory

When context fills (see 2.3), the handoff is a normal turn in the
old session:

1. **Wrap up & hand off** (operator click, or auto-suggested at
   threshold): Factory sends a short wrap-up prompt — "Check off
   finished items in the plan file; move all remaining work,
   decisions, and next steps into it (create `TODO<N+1>.md` in
   sequence if this file is complete/full); end with a summary."
   The agent itself curates the file, exactly like the operator's
   "Continue" prompts rely on `TODO.factory.N.md` + progress log.
2. The next prompt (queued "continue" turn or the operator's next
   directive) dispatches **Fresh**, seeded with the plan file —
   the bootstrap prompt Factory already builds today. The loop
   closes with no export/summary machinery in the common path.
3. Sequence discovery: highest `TODO<N>.md` in the repo root
   (+1); unnumbered `TODO.md` is implicitly #0. Factory never
   invents names outside that sequence.

Session export (`opencode session export`) remains the fallback
audit trail, not the handoff mechanism.

### 2.3 Context gauge and workflow decisions

Per lane session, Factory tracks latest-step occupancy
(`input + cache.read`, captured live — §4 S0/S1) against the
model's `limit.context` (unknown limit → absolute tokens only).
Displayed as a slim meter in the lane header (the one piece of
status always visible). Decisions driven by it:

- **~70% (amber):** hint on the prompt line — "context 71% —
  consider Wrap up & hand off after this turn." No behavior change.
- **~90% (red):** the Continue dispatch warns inline ("session
  nearly full — Fresh+handoff recommended"); a generic
  "continue" turn defaults its toggle suggestion to Fresh seeded
  from the plan file. Nothing auto-switches silently (operator
  decision 2026-12-15); post-pilot evidence may revisit.
- **Overflow guard:** a Continue dispatch refused by the provider
  for context length surfaces as an intervention naming the
  gauge and offering Wrap-up/Fresh — never a silent retry loop.

### 2.4 Turn types replace pipeline modes

Today's Composer modes (Continue plan / Prompt job / Custom) and
stage pipeline (Work → Review → Verification → Commit check) do
not disappear — they demote from *modes* to *turn flavors*,
chosen per prompt:

- **Continue plan** = starter button: fills the prompt line with
  the plan directive + attaches the plan file; optional
  "loop until checkboxes done" toggle (today's task semantics).
- **Prompt job** = saved snippet: fills the prompt line; jobs
  stop being a separate mode and become the starter row's
  second half (quick prompts already work this way).
- **Review / Verification / Commit check** = post-turn checks
  attached to a turn (badges/expanders under its output), still
  policy-gated in Workflow settings, still able to enqueue a
  *feedback turn* dispatched Continue with the review verdict —
  which is strictly better with session memory than today's
  prompt-stuffed feedback variable.
- **Quick prompts** (Summarize status) = Fresh read-only turns,
  unchanged semantics, run-now behavior unchanged.

## 2.5 Metamodel — three axes, not one pipeline

The operator workflow (§1) has three orthogonal axes that the
current design fuses into a single ``project.state`` machine.
Separating them is what makes the system extensible:

1. **Conversation** — the lane's session thread: an append-only
   sequence of **turns**. A turn is one prompt dispatch + its
   streamed output + result refs (commits, files, session id,
   context tokens). Turn flavors (`directive`, `continue-plan`,
   `review`, `summarize`, `wrap-up`, `feedback`) differ only in
   template + gate profile + dispatch (continue/fresh/fork) —
   they share one lifecycle: `queued → dispatching → running →
   checking → done|failed|blocked`. Forks create branches of the
   thread; the lane's *current* branch is what the prompt line
   continues by default.
2. **Work** — plan items parsed from `TODO<N>.md` files
   (checkboxes/sections), each `todo|doing|done|blocked`,
   *derived* from turns' effects (commits touching the file,
   checkboxes flipped, completion markers) — never a second
   stored truth competing with the file. "Continue plan" is a
   turn *generator*: dispatch turn for the next incomplete
   item, repeat until none remain or context/gates say stop.
   This replaces the `maxContinuations` counter with a
   generator + termination condition over Work.
3. **Gates** — policy middleware around turn dispatch and
   completion, replacing stage handlers: ordered predicates
   (system paused, lane enabled, provider multiplicity (§2.6),
   context < threshold,
   tree clean-on-fresh, …) and post-run checks (verification,
   commit policy, review verdict, context overflow), each
   returning only `proceed | block(reason, remedy) | warn`.
   Gates never create work: turns are created by the operator
   or by named *generators* (continue-plan over Work, the
   review-feedback policy, maintenance schedules), each with
   its own enable switch and limits. (The first draft of this
   section gave gates a `transform(next turn)` power; that
   reintroduces the pipeline inside the middleware — removed
   on review, §2.7.) New policy = new gate in the chain;
   no pipeline surgery. Interventions are gate blocks with a
   named remedy — the existing intervention UX, generalized.

The reconciler then shrinks to one job: dispatch the next
runnable turn whose gates pass (per-lane serial, lanes
parallel). Lane-level state becomes *derived* for display
(last turn state + session gauge + next work item) instead of a
stored enum multiple writers must keep coherent.

**Capability-negotiated adapters.** The existing
`IOpenCodeAdapter` grows an optional session capability:
`runTurn({prompt, session?, agent, model, onEvent}) →
{sessionId, contextTokens, usage}`. The CLI adapter implements
it via `--format json` (S0/S1); scripted adapters in tests;
future harnesses (Pi/aider/codex, R6) implement the subset they
can — Factory degrades to cold Fresh turns where a capability
is absent instead of branching on tool identity. New tools are
new adapters + gate profiles, never new pipelines.

**Module map** (backend): `turns/` (lifecycle + dispatch),
`sessions/` (thread, gauge, handoff sequencing), `workitems/`
(plan parsing + next-item derivation), `gates/` (ordered
middleware), `adapters/` (capability interface + CLI impl).
Schema: `Task` rows become turns (`kind` → flavor,
`meta` → turn refs); pre-pilot there are no users to migrate
for (AGENTS.code.md: no backwards compatibility necessary), so
rename freely in S2 rather than layering synonyms.

Growth this enables, without redesign: fork-for-review (review
turn dispatched Fork + read-only agent; verdict returns as a
feedback turn on the main branch — reviewer context never
pollutes the thread), scheduled turns (maintenance jobs become
turn generators on a timer), approval turns (a gate that blocks
for human confirm), multi-branch lanes (fork list in the Session
disclosure), transcript renderers per flavor (diff turn,
verification report turn).

## 2.6 Provider multiplicity (the concurrency gate)

Each provider has a **multiplicity**: the maximum number of
concurrent *turn executions* dispatched through that provider's
models. Default **1**. (Exists today as `maxConcurrency`,
labelled "Slots" in the UI, seeded from
`FACTORY_MODEL_CONCURRENCY`; schema default 1. S3 renames the UI
label to **Multiplicity** — internal name may stay.)

Dispatch semantics, unchanged from today's selector and now
stated as gate behavior (§2.5 axis 3):

- The dispatcher walks the model queue in order (project
  preferences, then priority) and picks the first enabled,
  available, non-cooling model **whose provider is under its
  multiplicity** — i.e. it reaches for the next model whose
  provider has room, across providers, in queue order.
- A slot is held only while a turn runs and released when the
  turn ends. **Idle session threads do not consume slots** —
  multiplicity limits concurrent executions, not existing
  sessions. (Counting live threads instead would deadlock every
  multi-lane install at cap 1; that reading is explicitly wrong.)
- If every selectable provider is at multiplicity, the lane
  waits in `preparing` and retries next tick (R3) — a wait, never
  an intervention. Only a genuine no-model outage blocks.
- Raising multiplicity (Models page, per provider) is how an
  operator parallelizes same-provider lanes; lowering it below
  current load drains naturally (no running turn is killed).

## 2.7 Consistency review — rulings (2026-12-15)

Reviewed against the operator workflow and the current code;
the metamodel holds with these rulings pinned:

- **A turn is one dispatch** (one agent run). Verification is a
  *check* (suite run), not a turn — it hangs off the turn it
  checked. Review is an agent turn with a read-only profile +
  a verdict-parsing gate; describing it as a pipeline stage was
  the old conflation leaking back.
- **Forks branch from the head.** `run -s <id> --fork` forks the
  session as it now stands, not at an arbitrary past message,
  so fork-from-turn-N is not offered. Turns carry `branchId`;
  the lane pointer selects the current branch; switching branch
  = pointing Continue at that branch's session id. Every turn
  records the session id it actually ran in, so branches remain
  reconstructible after the fact.
- **Fresh becomes current only when dispatched as Fresh**
  (explicit operator choice, or a generator's policy such as
  post-handoff). A Fresh experiment turn does not silently
  re-point the lane; its session is listed under Session →
  branches until adopted.
- **Model change mid-thread is a global option, default ON**
  (operator decision 2026-12-15). With it on (default), a turn
  may Continue the same session under a different model —
  failover included (§2.8.2); the gauge simply re-bases onto
  the new model's window, and if accrued occupancy exceeds
  that window the pre-dispatch gate warns (Continue likely
  rejected ⇒ Fresh-seeded remedy, §2.8.3). With it off, model ≠
  session's last model ⇒ dispatch defaults to Fork (context
  carried, gauge re-based) with Fresh one toggle away. Scope
  is global (one system setting, env-seeded
  `FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION=true`, snapshot-
  exposed, shown in the Session disclosure) — not per-lane.
  The adapter normalizes `contextTokens` (providers disagree
  on cache accounting — §1); Factory never sums raw fields.
- **Work derivation is heuristic.** Item identity = ordinal +
  text within its file (renames/splits re-derive, acceptably);
  unchecking an item resurrects it, so generators carry hard
  guardrails (max turns per item, max turns per run) replacing
  `maxContinuations` as *generator* limits, not gate limits.
  Authoritative completion stays the file's own markers +
  operator judgment; derivation feeds display and the
  continue-plan generator only.
- **External adoption is supported, warned.** The Session
  disclosure can adopt an existing session id (e.g. from a
  terminal tab) as the lane's current branch. One-writer risk
  is the operator's (`.7` constraint 6); Factory surfaces the
  session's last-updated time when known so concurrent use is
  at least visible.
- **Alternates the metamodel already subsumes** (no extra
  machinery): cold-run batch mode = Fresh+seed turns (today's
  behavior, degenerate case); per-item sessions = a generator
  policy choice later (Fresh per item), not a redesign;
  scheduled turns = generators (axis 2/3 unchanged). Explicitly
  **out**: parallel turns within one lane (breaks thread
  linearity and the one-writer repo rule; parallelism lives
  across lanes, as today).

## 2.8 Simulation findings (2026-12-15)

Each process walked end-to-end against §2.5–2.7; gaps found are
rulings, not options:

1. **Wrap-up may not fit.** At ≥90% the wrap-up turn itself can
   be rejected for context. Two handoff modes therefore exist:
   *agent-curated* (preferred; suggested at ~70–85%, the agent
   collects remaining work into the plan sequence, §2.2) and
   *factory-synthetic* (fallback at overflow: no model call —
   Factory appends a handoff section to the next plan file from
   deterministic facts: turns run, commits since session start,
   files changed, remaining checkboxes, last turn summaries).
   S5 implements both; agent mode first, synthetic as the
   safety net behind the same button/intervention remedy.
2. **Failover changes the model mid-thread.** Infra failure
   retry of the same turn follows the global model-change
   option (§2.7): on (default) ⇒ Continue on the same session
   under the next model (gauge re-bases; overflow ⇒ warning +
   Fresh-seeded remedy); off ⇒ Fork, context carried. Coding
   failures do not auto-retry across models — turn fails,
   generator decides (stop item, intervention after its limit).
   Adapter must classify infra vs coding (today's classifier
   carries over).
3. **Session missing at dispatch** (deleted in the tool,
   repo moved, store pruned): classified `session_missing`,
   remedy is one-click *Fresh seeded from plan file* — never a
   silent fresh start, never a retry loop. Repo-path change on
   a project clears the lane's current-session pointer with a
   notice (orphan surfaced, §2.7 adoption covers re-pointing).
4. **Crash/pause mid-turn is safe by construction.** The
   session lives in the tool's store, not in Factory memory:
   server crash or Pause leaves a valid session; the turn is
   marked failed/crashed and the next Continue turn resumes
   with full context — strictly better than today's re-stuff
   recovery. Operator hand-edits between turns are inherited
   by Continue (warn chip when dirty); the clean-tree gate
   applies only to generator-dispatched Fresh turns, exactly
   as today's first-dispatch rule.

Processes that needed no new ruling: first-run (Fresh becomes
current), terse continue, continue-plan generator (guardrails
§2.7), review loop (Fork review + verdict gate + feedback
generator with its existing cap), approval gate (post-turn
intervention, session continues after), multiplicity-full
(§2.6 wait, re-evaluated per dispatch — no lane can starve
another because generator turns re-enter the gate each time),
scheduled/maintenance turns (queued generator turns; read-only
ones dispatch Fresh per §2.4).

## 2.9 Parameters, future growth, other tools

**Parameter inventory** (where each lives; all lane-overridable
later, global defaults first): gauge warn/red thresholds
(70/90), handoff mode + trigger, generator limits (max turns
per item, per run, review cap — the last exists), dispatch
defaults (per-lane last choice), **global
`allowModelChangeInSession` (default true, §2.7 — the one
parameter that is global by design, not per-lane)**, gate
profiles (verification/commit policies — exist), multiplicity
(exists, §2.6), clean-tree scope (Fresh-generator only, §2.8.4),
turn timeout (exists per-execution). New parameters must enter
through a gate profile or generator policy — never as new
pipeline stages or new `project.state` values.

**Future changes the metamodel absorbs without redesign:**
cost/token budgets (a gate over adapter-reported usage),
approval turns (a blocking gate), branch compare/diff (two
branch pointers + worktree tooling), scheduled turns (timer
generator), multi-model review (one Fork per model, verdicts
fan into one feedback turn), session import/export UI around
the existing tool commands.

**Other tools.** Adapters declare a capability set —
`sessionContinue, fork, contextTokens, structuredEvents,
agentProfiles, usage/cost` — probed at registration (the
`agent.list` probe is the precedent) and shown in the Session
disclosure; the UI disables unsupported dispatch choices with
the reason, never hides the turn. Expected fits: Claude Code
(`--resume <id>`, stream-json with session_id + usage — strong
fit), Codex (`resume <id>`, rollout logs — medium), Pi/aider-class
tools (weak/no session semantics — degrade to Fresh+seed turns,
which is today's behavior, so support costs nothing).
OpenCode SDK/server remains the R1-gated adapter swap behind
the same interface. Turn/Check/transcript rendering stays
tool-agnostic; tool-specific event kinds (thinking blocks)
are optional enrichments, never requirements.

## 3. The screen (single column, layout-free)

No dock, no panels to arrange, no Layout mode. The lane screen
is a vertical flow; arbitrary window widths just work because
there is nothing to arrange:

```
┌────────────────────────────────────────────────────────┐
│ repo2 ● idle · main ✓clean · ctx ▓▓▓░░ 62% · ⏸ ⏻    │  ← status strip (one line)
├────────────────────────────────────────────────────────┤
│ ▸ You: "continue the audit, focus on shortcuts"        │  ← transcript (scrollback)
│   agent output streamed… commits ⎇ 3 · tests ✓ 42s    │
│ ▸ You: "fix that, then draft the plan"                 │
│   agent output…                                        │
├────────────────────────────────────────────────────────┤
│ [TODO.md] [Summarize] [jobs…]        Continue|Fresh|Fork│ ← starters + dispatch
│ > type the next prompt…                     [Send ⌘↵]  │ ← one prompt line
│ queued: "…" "…" (chips, only if any)                   │
└────────────────────────────────────────────────────────┘
```

- **Transcript** replaces terminal + execution picker: turns are
  blocks (prompt, streamed output, one-line result summary:
  commits/tests/duration). Picker becomes "jump to turn" only
  when turns exceed a screenful. Live tail/pin behavior carries
  over from `OutputPanel`.
- **Prompt line** is the only input mode, **sticky to the
  bottom of the lane column** (a long transcript must never
  bury the one input that matters — the chat-shaped affordance
  every user already knows). Dispatch toggle (Continue/Fresh/
  Fork) persists per lane; default Continue once a session
  exists, default Fork when the selected model differs from the
  session's last model *and* the global model-change option is
  off (§2.7); the Continue label shows the
  session short-id + gauge so a wrong dispatch is visible
  before sending. Attachments: plan-file chips (tranche 2),
  `@file` by name. `Require commit` and agent become two small
  disclosures on the line, not a grid. `{{task.plan}}` warning
  stays.
- **Turn queue** renders only when pending turns exist, as
  chips in dispatch order (remove/reorder via chip menu — the
  ↑↓ machinery from `QueuePanel` repurposed, table gone).
- **Progressive disclosure** (one level down, native `<details>`
  with the shared marker — no new componentry):
  - *Session* — session id + branch list (adopt/switch, either
    direction), model/agent, context numbers, Fork / Fresh /
    Wrap up & hand off / Export / Adopt-by-id actions.
  - *Checks* — last turn's verification suites + commits
    (today's split panels, merged).
  - *Workflow* — stage prompts, policies, limits (today's
    Settings, unchanged content).
  - *Lane details* — git/session/timestamp facts (today's Tab
    details).

Global chrome shrinks to its glance role: sidebar (lanes +
system pause + connection), Overview cards (already glanceable;
Preflight/Backups stay collapsed disclosures), Models (config,
unchanged concept), Activity (audit log, unchanged). Nothing
else competes with the prompt line.

**Deleted in this model:** Layout mode + dock reordering
(`verify-layout.mjs` is deleted *with* the feature, per the
brittle-test rule — its persistence behavior has no successor
because there is no layout state), Composer modes, QueuePanel
table, execution picker as a header select, `.7` P1-5 split.

## 4. Implementation slices (each toy-verifiable, pilot-safe)

- **S0 — Capture verification.** Confirm `opencode run --format
  json` event shape (sessionID, per-step tokens) with an
  isolated-HOME smoke (free model, scratch repo) and mirror it
  in the toy bin. Decide capture path: JSON events live (preferred)
  vs. `session export` polling fallback. No dashboard change.
  **Done 2026-12-15** — verdict + exact shape in §7; toy mirrors it.
- **S1 — Capability adapter.** `IOpenCodeAdapter.runTurn` gains
  optional `session {id, fork}`; CLI adapter passes `-s`/`--fork`,
  parses sessionID + latest-step tokens from JSON events, and
  populates `opencodeSessionId` (column exists, never populated).
  Scripted-bin tests assert argv for continue/fork/fresh and
  capability reporting. Adapters without the capability degrade
  to Fresh — no tool-identity branching anywhere above this layer.
  **Done 2026-12-15** — adapter `session` opt + JSON capture landed;
  execution rows now stamp `opencodeSessionId` + meta usage/contextTokens.
  No caller passes a session yet (all Fresh) — that is S2.
- **S2 — Turns + sessions + workitems (metamodel core, §2.5).**
  `Task` becomes the turn record (flavor, dispatch, session ref,
  `continuesTurnId` links); `sessions/` owns the lane thread +
  gauge (latest-step tokens vs models.dev limit, absolute-token
  fallback; cleared on unregister, orphaned-session surfaced on
  repo-path move); `workitems/` parses plan files and derives
  next-item/completion. Prompt dispatch gains Continue/Fresh/
  Fork (Composer toggle; quick prompts stay Fresh). Continue
  turns use a short delta template (branch/commits/dirty since
  last turn); Fresh keeps today's bootstrap.
  **Done 2026-12-15 with one amendment** — the physical `Task`→Turn
  table/API rename is deferred to S3 (co-located with the gates
  extraction that rewrites the same handlers; still pre-pilot, so
  the free-rename window is identical there). Turn fields landed on
  the existing records instead: `TaskMeta.dispatch/flavor`,
  `ExecutionMeta.dispatch/requestedSessionId/continuesExecutionId`.
  See §7 S2 entry.
- **S3 — Gates extraction.** Stage handlers become the ordered
  gate chain (§2.5 axis 3): pre-dispatch gates (paused, enabled,
  provider multiplicity (§2.6) in queue order, context
  threshold, clean-tree-on-fresh) and post-run
  checks (verification, commit policy, review verdict — review
  dispatched Fork + read-only agent, verdict returns as a
  Continue feedback turn). `maxContinuations` loop is replaced
  by the continue-plan generator over workitems. Existing
  behavior preserved gate-by-gate; toy + pilot rehearsal cover
  both paths before any screen change.
  **Done 2026-12-15 with one amendment** — the Task→Turn physical
  rename moves again, to **S4** (the screen rewrite replaces the
  Composer/QueuePanel dashboard surfaces that call `task.*`
  anyway; backend rename rides that surgery). Turn semantics are
  already on the records (S2/S3). See §7 S3 entry.
- **S4 — Transcript lane screen.** §3 layout lands; `OutputPanel`
  streaming reused per turn; QueuePanel table → turn chips;
  disclosures as specified; Layout mode/dock removed with
  `verify-layout.mjs`. `verify-ui-polish` updated to the new
  surface (relaxed where behavior moved, per §1.5 of `.7`).
  **Done 2026-12-15 with two amendments** — (1) the deferred
  Task→Turn physical rename landed here: `turns/` module, `turns`
  table (migration `0003`), `turn.*` WS methods, `Turn`/`TurnMeta`/
  `TurnStatus` types, `turnsByProject` snapshot field,
  `currentTurnId`/`turnId` fields; `kind` (`todo|maintenance`) stays
  distinct from `flavor`, and `{{task.*}}` prompt variables keep
  their names (§3: "the `{{task.plan}}` warning stays"). (2) The
  Session disclosure ships display + adopt/switch (new
  `session.adopt` method); **Wrap up & hand off rides S5 and
  Export a later slice** — neither button ships half-built in S4.
  See §7 S4 entry.
- **S5 — Wrap-up & hand off.** Wrap-up prompt template + action,
  `TODO<N>.md` sequence discovery in `prompts/build.ts` (next-file
  suggestion), Fresh-seeded continue turn after handoff, gauge
  thresholds (§2.3) wired to hints/defaults, and the
  factory-synthetic handoff fallback (§2.8.1: deterministic
  append from turn/commit/file facts, no model call). Live rig:
  shrink a toy session past threshold, wrap up, assert the
  sequence file exists and the next turn lands Fresh on it.
  **Done 2026-12-15.** One method, mode by gauge: `turn.wrapUp`
  queues the agent-curated wrap-up turn below 90% (completion hook
  in `onAdvancing` ends the session + seeds the Fresh turn);
  at ≥90% (or forced) it writes the synthetic handoff itself,
  commits it scoped, ends the session, and seeds the same Fresh
  turn. See §7 S5 entry.
- **S6 — Cleanup.** Workflow settings → disclosure (content
  unchanged); README lane description rewritten; `.7` P1-6
  (Settings extraction) lands only if S6 makes it natural — do
  not force it. Adapter JSON parsing simplifies the text-tail
  error path if S0 allows.
  **Done 2026-12-15.** Workflow settings verified already-disclosed
  (lane `<details>` in `ProjectPage.tsx`, content unchanged — no
  rebuild); P1-6 evaluated not-natural in S6 (no Settings code
  touched; prompt block still coupled to preview-reset/caret/
  armed state) and deferred in `.7`; adapter failure detail now
  prefers the structured error event with the stderr tail as
  fallback-only (+ precedence/fallback test); README final pass
  (session-centric intro, Architecture dashboard line, Deferred
  line, G0/test counts, `turn.*`/`session.*` methods + task→turn
  sweep). See §7 S6 entry.

Order is S0→S1→S2→S3 (backend value, screen unchanged), then
S4→S5→S6 (screen). Pilot gates map unchanged: G2 Summarize =
Fresh read-only quick turn; G3 first write = directive turn +
verification-required + `opencode_managed`.

## 5. Decisions / risks / constraints

Decisions carried from `.7` §3 stand except where §2–3 above
supersede (session scope, context-full handling, lane screen,
Layout deletion). New risks:

| Risk | Mitigation |
|------|------------|
| `-c` "last session" cross-lane bleed | Never use `-c`; always explicit `-s <id>` captured at creation |
| Session id capture wrong/absent (S0 surprise) | S0 is a spike slice; fallback = export polling; Fresh path unaffected either way |
| Continue turns inherit a poisoned/wedged context | Fresh is always one toggle away; Wrap-up handoff is the reset; review turns can Fork |
| Gauge misreads (cache accounting varies by provider) | Latest-step `input + cache.read` measured against live exports; unknown limit → absolute tokens + no thresholds |
| Transcript screen rewrite regresses live behaviors (pin, hydrate, deep links) | `verify-ui-polish` + `verify-glance2` ported behavior-level first (S4), screenshot pass per tranche protocol |

Hard constraints from `.7` §5 carry over unchanged (toy-only
validation, no soak, no real-repo contact, loose tests with the
§1.5 relaxation rule, pilot HUMAN-gated).

## 6. README delta (lands per slice, never ahead of behavior)

`factory/README.md` describes shipped behavior only; each slice
below updates its rows in the same commit as the code.

| Slice | README sections to change |
|-------|---------------------------|
| S1 | Architecture (`executions` line: JSON-event capture, sessionID/tokens recorded); Safety (nothing — semantics unchanged) |
| S2 | Architecture module map rewritten (`turns/sessions/workitems/gates/adapters` replace the orchestration/handlers list); Models (multiplicity term + queue-order reach, moved up from Safety wording); Environment table gains `FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION` (default true); Quick start (dispatch choice introduced) |
| S3 | Agents (fork-for-review); Quick start + Pilot gate sheet G2/G3 reworded in turn terms (quick turn / directive turn); Safety (context-full intervention behavior) |
| S4 | Milestone-status Dashboard bullet rewritten for the transcript screen (Layout mode sentence deleted); Quick start composer paragraph → prompt line + starters; Commands unchanged |
| S5 | Quick start + Models (context gauge, Wrap up & hand off, `TODO<N>.md` sequence); Safety (threshold hints vs. blocks, §2.3) |
| S6 | Intro line reframed session-centrically ("Autonomous TODO execution loop" → conversation/turn framing); Architecture dashboard line; Deferred line refreshed; G0 counts refreshed |

Already landed early (accurate today, 2026-12-15): G0 counts
(toy 18 / pilot 22, verified by running both), `factory:live`
added to Tests (8 manual rigs), finished-terminal + Pause-live
in the Dashboard bullet, multiplicity named in Safety.

## 7. Progress log

- 2026-12-15: Plan v9 (`.7`) drafted; UI tranches 1–3 shipped in
  the working tree (see `.7` §6). Layout investment (dock rig,
  persistence) deliberately stopped here on operator refocus.
- 2026-12-15: Operator refocus decisions recorded (per-prompt
  dispatch choice; context-full via plan-file sequence handoff;
  single-line UI). Evidence gathered: `opencodeSessionId` column
  exists but is never populated/passed; session token fields and
  models.dev limits verified on a live export. Plan v10 (this
  file) drafted; `.7` UI-direction items superseded, backend
  P1 items carried. Next: S0 capture verification.
- 2026-12-15: Metamodel added (§2.5) at operator request —
  Conversation (turns) × Work (plan items, derived) × Gates
  (middleware), capability-negotiated adapters, module map
  (`turns/sessions/workitems/gates/adapters`); slices S1–S3
  rewritten to land the metamodel core before the screen (S4).
  Schema rename Task→Turn is free pre-pilot (no users).
- 2026-12-15: Provider multiplicity pinned (§2.6) at operator
  request. Already implemented as provider Slots/
  `maxConcurrency` (default 1, selector reserve + queue-order
  reach across providers, slot-full = `preparing` wait per R3,
  `capacity-wait` tests); v10 renames the UI label to
  Multiplicity (S3) and fixes the session-era semantics: it
  limits concurrent *turn executions*, idle session threads
  never consume slots.
- 2026-12-15: Plan finalized for a fresh session (operator:
  "Just update the plan, we'll continue in a fresh session").
  **Next session starts at S0, nothing before it:** (1) isolated
  HOME/XDG smoke — scratch git repo under `/tmp/opencode/`,
  `opencode run --format json -m <a free model> "say ok"` with
  HOME pointed at a temp dir (auth copied only if the free
  provider demands it; record what was needed); capture only
  the JSON event *shape* — sessionID field name/location,
  per-step token fields, how the session id first appears.
  (2) Mirror that shape in `scripts/toy-opencode.mjs` behind
  `--format json` so kit tests stay model-free. (3) Record the
  verdict in this log: JSON-event capture (preferred) vs.
  `session export` polling fallback, with the exact fields.
  Gate: S0 changes no dashboard/backend behavior; S1 does not
  start until the shape is recorded here. Working tree at
  handoff: tranches 1–3 + rigs + this plan, uncommitted on top
  of `ca57410` — commit per slice before S1 (§1.4 of `.7`).
- 2026-12-15: Metamodel consistency review (§2.7): turn =
  single dispatch (verification is a check, not a turn); gates
  decide only — generators create turns (`transform` power
  removed from §2.5); forks branch from head with per-turn
  session ids + branch pointer; Fresh becomes current only
  when dispatched as Fresh; model change defaults to Fork;
  Work derivation is heuristic with generator guardrails;
  external session adoption supported with one-writer warning;
  cold-run and per-item-session modes shown to be degenerate/
  policy cases of the same model; parallel in-lane turns
  explicitly out. Screen: prompt line sticky-bottom, dispatch
  labels carry session+gauge, Session disclosure gains
  branch list + adopt.
- 2026-12-15: Model change mid-thread is a **global option,
  default true** (operator decision): Continue under a new
  model on the same session re-bases the gauge (overflow ⇒
  warn + Fresh-seeded remedy); option off ⇒ Fork on model
  change. §2.7/§2.8.2/§2.9/§3/§6 amended; env-seeded
  (`FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION`), snapshot-exposed,
  shown in Session disclosure; not per-lane.
- 2026-12-15: Process simulation (§2.8–2.9): all lifecycles
  walked (first-run, terse continue, generator loop, review
  loop, failover, crash/pause, multiplicity-full, hand-off,
  missing session, external edits). Four gaps ruled:
  factory-synthetic handoff fallback (wrap-up may not fit),
  failover fork-on-provider-change, `session_missing` remedy,
  crash-safe Continue recovery. Parameter inventory and
  tool-capability matrix recorded (§2.9); alternates checked
  (Claude Code strong fit, Codex medium, aider-class degrades
  to Fresh+seed).
- 2026-12-15: README audited. Landed now (accurate today):
  G0 counts corrected by running both (toy 18, pilot 22 —
  README said 17/23), `factory:live` documented in Tests,
  finished-terminal/Pause-live in the Dashboard bullet,
  multiplicity named in Safety. Planned per-slice README
  delta recorded in §6 (lands with each slice, never ahead).
- 2026-12-15: **S0 capture verification done. Verdict: JSON-event
  capture live (preferred path), no export polling.** Verified on
  `opencode` v2.5.1 with a free catalogued model
  (`openrouter/openrouter/free`, scratch git repo in
  `/tmp/opencode/s0-smoke/repo`). Exact shape: every stdout event is
  one JSON line `{type, timestamp (ms number), sessionID, part}`;
  `sessionID` is present from the FIRST event (`step_start`, or
  `error` on failure — no session-created event needed). Text arrives
  as `{type:'text', part:{type:'text', text}}`; each step ends with
  `{type:'step_finish', part:{type:'step-finish', reason, cost,
  tokens:{input, output, reasoning, cache:{read, write}}}}`.
  Gauge formula confirmed live: a Continue turn's latest step read
  `input+cache.read` = 3,572+4,212 ≈ the first turn's 7,649+116
  (context carried in cache, not cumulative input). Dispatch
  semantics confirmed: `-s <id>` continues (same sessionID on every
  event); `-s <id> --fork` mints a NEW sessionID with carried-context
  tokens; **`-s <absent-id>` silently creates a session with exactly
  that id** — so S2's `session_missing` (§2.8.3) cannot rely on a CLI
  failure; `sessions/` must existence-check first (e.g. `opencode
  session list` in the repo cwd, or `session export <id>` failing).
  An `error` event (`{type:'error', sessionID, error:{type,
  message}}`, exit 1) also carries the created session's id.
  Isolation caveat (recorded, not blocking): a fully isolated
  HOME/XDG fresh store returns `provider.no-route` for catalogued
  free models even with `auth.json`+`account.json`+models.dev cache
  copied in — v2.5.1 provider connections live in the main DB, not
  auth.json. The smoke therefore ran `--standalone` against the
  normal store in the scratch repo; all smoke sessions were deleted
  afterwards (`opencode session delete`). Toy bin now mirrors this
  shape behind `--format json` (`scripts/toy-opencode.mjs`): step_start
  first, text events, step_finish with tokens (fresh cache.read 0;
  continue/fork cache.read 8000), fork mints a new id, `fail503`
  emits an error event + exit 1; plain mode unchanged.
- 2026-12-15: **S1 capability adapter landed.** `AdapterRunOptions`
  gains optional `session {id, fork}` (fork only ever with an explicit
  id — never `-c`); CLI adapter always runs `--format json`, buffers
  stdout to whole JSON lines (multibyte-safe), captures latest
  sessionID + per-step tokens + error message, and forwards only text
  parts downstream — log/UI contract unchanged, plain-text bins pass
  through untouched. `AdapterRunResult` gains `sessionID`, normalized
  `usage {input,output,reasoning,cacheRead,cacheWrite,cost?}`, and
  `contextTokens` (= input+cacheRead); `IOpenCodeAdapter.capabilities`
  declared by the CLI adapter (all true; absent on scripted fakes =
  degrade to Fresh structurally). `executions` service stamps
  `opencodeSessionId` + merges `meta.usage`/`meta.contextTokens` at
  finish (shared `ExecutionMeta` extended); `execution.finished`
  payload mirrors them. Tests: `adapter.test.ts` +6 (capabilities,
  fresh/continue/fork argv + capture, error-event message, fork-without-id
  ignored) +1 end-to-end persistence. Full suite 137/137, toy G0 18,
  pilot G0 22, typecheck clean. README Architecture executions line
  updated (§6 S1 row; Safety unchanged). **Next: S2** — first decide
  lane-session storage (projects.meta vs column; pre-pilot rename is
  free), then `sessions/` pointer+gauge, `turns/` record rename,
  `workitems/` plan parsing, and Composer Continue/Fresh/Fork dispatch
  (quick prompts stay Fresh; execution service passes the lane session
  explicitly — S1 plumbing is ready). S2 must existence-check before
  Continue (§2.8.3 + S0 create-if-absent finding above).
- 2026-12-15: **S2 landed (amended — see S2 bullet).** Storage
  decision: lane thread lives in `projects.meta.session`
  (`LaneSession`: current pointer, branchId, last model, gauge
  tokens+limit, branch list capped at 20, orphaned id) — no
  migration; snapshot carries it via the project row. `sessions/`
  owns: `resolveDispatch` (requested/default Continue, Fresh,
  Fork; model-change ⇒ Fork only when the global option is off;
  no-session ⇒ Fresh), `recordExecutionSession` (Fresh becomes
  current, Fork only lists a branch, Continue keeps pointer;
  gauge re-bases), `clearLaneSession` (unregister + repo move;
  move keeps `orphanedSessionId` surfaced), models.dev limit lookup
  (`~/.cache/opencode/models.json`, mtime-cached, unknown ⇒
  absolute tokens). Existence guard (§2.8.3): adapter capability
  `sessionExists` (`opencode session list` in repo cwd, fail-open
  on any probe error) gates Continue/Fork at execution start;
  a clean miss fails the execution `session_missing`, clears the
  pointer (orphan kept), and blocks the lane with an intervention
  naming the Fresh-seeded remedy — never a silent fresh start.
  Scripted adapters without the capability skip the probe
  structurally. Turns: `task.create`/`task.createPrompt` accept
  `dispatch`+`flavor` (stored in `TaskMeta`); executions stamp
  resolved `dispatch`/`requestedSessionId`/`continuesExecutionId`
  (previous lane execution) at start. Continue/Fork plan turns use
  the new delta template (session id, branch, next incomplete item
  + remaining count via `workitems/`, commits since `baseSha`,
  dirty tree) instead of the bootstrap re-stuff; Fresh keeps
  today's bootstrap; review/maintenance templates unchanged until
  S3. `workitems/` is pure derivation (checkboxes/sections/next/
  complete incl. factory marker) — the continue-plan generator
  over it is S3. Composer gains the per-lane persisted
  Continue/Fresh/Fork toggle (Continue label carries short session
  id; gauge `ctx …/… (%)` sits beside it); quick prompts pin
  `dispatch:'fresh', flavor:'summarize'` in the dashboard call.
  `FACTORY_ALLOW_MODEL_CHANGE_IN_SESSION` (default true) wired
  through config → resolver → snapshot `system.allowModelChangeInSession`.
  Toy bin gained a tmpdir `session list` registry so toy Continue
  turns pass the existence probe. Tests: `sessions.test.ts` +10
  (resolve matrix, recording/gauge/limit/orphan, workitems,
  3-turn fresh→continue-delta→fork e2e) + adapter `sessionExists`
  +1; suite 148/148, toy G0 18, pilot G0 22, typecheck both clean,
  `verify-ui-polish` rig 19/19. README: env row, `sessions`/
  `workitems` architecture bullets, Quick-start dispatch paragraph
  (§6 S2 row; full module-map rewrite + Multiplicity label ride
  S3). **Next: S3** — gates extraction + continue-plan generator
  over `workitems/` (guardrails §2.7) + the deferred Task→Turn
  rename + fork-for-review.
- 2026-12-15: **S3 landed (rename deferred to S4 — see S3 bullet).**
  `gates/service.ts` is the ordered chain (§2.5 axis 3): pre-dispatch
  `preDispatchGates` (repo → todo → generator/failure limits →
  context threshold → clean-tree), `generatorAdvance` counters,
  `reviewLimitGuard`, `needsVerification`. Handlers apply decisions
  (`blockTask` reasons unchanged where they existed); paused/enabled
  stay upstream waits, multiplicity stays the selector (§2.6,
  queue-order reach; slot-full = preparing wait, never a block) —
  now named **Multiplicity** in the Providers UI. Two rulings from
  the pilot rehearsal: (1) clean-tree keys on **first dispatch**
  (`executionCount===0`) exactly as today (§2.8.4) — NOT on
  session-Fresh dispatch; my first cut keyed on resolved dispatch
  and pilot stage 4 (second dirty block after a session existed)
  caught it. (2) Context gate: ≥90% blocks Continue/Fork with
  `context_full` intervention naming the wrap-up/Fresh remedy;
  ≥70% logs `context.warn`; Fresh never blocked; unknown limit ⇒
  no percent ⇒ no gate. Continue-plan generator replaces
  `maxContinuations`: config `maxTurnsPerRun` (6) +
  `maxTurnsPerItem` (3, derived next-item ordinal from
  `workitems/`; no-item sentinel -1), counters in
  `TaskMeta.generator`, `continuationCount` column mirrors
  `turnsThisRun` for display, retry resets both; old
  `continuation_limit` reason retired → `generator_limit`.
  Prompt var is now `task.turnsThisRun`/`project.maxTurnsPerRun`.
  Fork-for-review: `beginReview` pins `dispatchOverride:'fork'` +
  read-only `plan` agent when no stage/project agent is configured;
  executions stamp resolved `flavor` (review/feedback/creator);
  the Continue feedback turn's delta prompt appends the verdict
  text ("Review feedback to address:") since the fork never
  entered the main thread. Failover across models already follows
  the §2.7 resolver (S2) — unchanged. Tests: `gates.test.ts` +8
  (gate matrix incl. context 70/90 + clean-tree first-dispatch,
  generator advance/per-item/per-run, generator-limit e2e,
  fork-review e2e asserting session fork + `plan` agent + feedback
  delta + branch bookkeeping); suite 156/156, toy G0 18, pilot
  G0 22, typechecks clean, `verify-ui-polish` 19/19. README:
  Agents fork-for-review, G2/G3 turn wording, Safety context-full
  bullet, Architecture `gates/` bullet, Multiplicity naming (§6
  S3 row). **Next: S4** — transcript lane screen (§3) + the
  deferred Task→Turn rename riding the same dashboard surgery;
  `verify-layout.mjs` deleted with Layout mode; `verify-ui-polish`
  + `verify-glance2` ported behavior-level first.
- 2026-12-15: **S4 landed (two amendments — see S4 bullet).**
  Physical Task→Turn rename (free pre-pilot window, now closed):
  `turns/service.ts` replaces `tasks/`; DB table `tasks`→`turns`
  via hand-written migration `0003_slim_kree_renamed_turns`
  (table + `task_id`→`turn_id` on executions/verification_runs/
  interventions + `current_task_id`→`current_turn_id` + index
  renames; snapshot 0003 + journal). WS `task.*`→`turn.*`,
  events `task.started`→`turn.started` / `task.state.changed`→
  `turn.state.changed`, types `Task`→`Turn` / `TaskMeta`→`TurnMeta`
  / `TaskStatus`→`TurnStatus` / `TaskKind`→`TurnKind` (values
  unchanged), snapshot `tasksByProject`→`turnsByProject`, error
  code `task_active`→`turn_active`. Kept by ruling: prompt
  variables stay `{{task.*}}` (§3 warning text + Settings inserts
  unchanged), and `kind` stays `kind` — flavor lives in meta and
  stamping, kind is the queue-source distinction. Backend handler
  locals still read `task` in places (mechanical churn avoided;
  exported names/types/fields/methods all renamed). Screen (§3):
  status strip (state/branch/clean/tests/`ctx` gauge + lane
  controls, Layout button gone), Transcript (turn blocks — prompt
  line, flavor/live badges, one-line summary with commits/tests/
  duration/model/agent/dispatch; only the viewed turn mounts
  `OutputPanel` (gained `bare` mode) so live subscription/pin
  behavior is unchanged; jump-to-turn select only past 5 turns),
  Checks disclosure (Commits + Verification merged, summary carries
  tests status + commit count), Session disclosure (current id,
  context/model/agent, global model-change option, orphaned-session
  Adopt, branch list with Switch, adopt-by-id form with the
  one-writer warning; new `session.adopt` + pure
  `sessionAfterAdoption` — gauge cleared, branch listed, orphan
  dropped; existence re-checked at dispatch per §2.8.3), Lane
  details (now fed the lane session id), Workflow settings
  (unchanged content). QueuePanel table → `TurnChips` (pending
  chips with ↑↓ + armed remove; blocked/failed/paused/skipped
  attention rows with Retry/Remove; renders nothing when empty).
  Composer modes deleted → `PromptLine`: starters (plan chips
  click-to-queue + `Queue all N` via `turn.createMany`, quick
  prompts, Prompt-job select loading the prompt), one textarea
  (⌘↵ sends; `/` shortcut retargeted), Continue/Fresh/Fork toggle
  with session short-id + gauge, and three small disclosures
  (Plan & repeat — incl. `Queue this plan` for arbitrary paths,
  preserving the dropped QueuePanel add-form; Agent; Require
  commit). Lane bottom (chips + prompt line) is `position: sticky;
  bottom: 0` last in the column. Dock/Layout CSS + queue-grip
  drag styles deleted; `verify-layout.mjs` deleted with the
  feature. Rigs ported behavior-level: `verify-ui-polish` 19/19
  (starter chip queues a chip-visible turn under paused system;
  mobile check now chips-fit-no-overflow), `verify-glance2` 9/9,
  `verify-agents` 6/6, `verify-laneoff` 7/7, `verify-p1batch`
  14/14, `verify-stale` 11/11, `verify-models-bulk` 9/9. Tests:
  suite 157/157 (+1 adoption pure test), toy G0 18, pilot G0 22,
  typechecks both clean, dashboard builds. README: Dashboard
  bullet + Quick-start rewritten for the transcript screen (§6 S4
  row; stale Composer/queue-panel wording swept). **Next: S5** —
  wrap-up prompt template + action (Session disclosure gains the
  Wrap up & hand off button), `TODO<N>.md` sequence discovery in
  `prompts/build.ts`, Fresh-seeded continue turn after handoff,
  gauge thresholds (§2.3) wired to hints/defaults, factory-
  synthetic handoff fallback (§2.8.1), live rig (shrink toy session
  past threshold → wrap up → assert sequence file + Fresh landing).
  Export (session export plumbing) remains unsliced — pick up only
  when the Session disclosure needs it.
- 2026-12-15: **S5 landed.** `turn.wrapUp` (turns/service): below the
  red threshold it queues the agent wrap-up turn (promptOverride =
  new `WRAP_UP_PROMPT` seed, flavor `wrap-up`, dispatch Continue,
  requireCommit) unless one is already pending; at ≥90% of the
  models.dev limit (or `forceSynthetic`) it takes the §2.8.1
  synthetic path — `renderSyntheticHandoff` (sessions/, pure) from
  deterministic facts (ended session + branch count, turns run in
  the session window, recorded commits, files changed since the
  first session execution's baseSha, dirty files, unchecked items
  carried from the highest sequence file, last-3-turn one-liners)
  appended to / created as the next `TODO<N>.md`, committed scoped
  via `commitAll` (so the Fresh turn's clean-tree gate passes;
  commit failure never loses the written file), session ended via
  `sessionAfterHandoff`/`endLaneSessionForHandoff`, Fresh-seeded
  todo turn queued (`enqueueFreshHandoffTurn`: highest sequence
  file on disk, dispatch fresh, flavor continue-plan, deduped
  against an identical pending turn). Agent path completes the
  same transition in `onAdvancing` (flavor `wrap-up` → end session
  + `enqueueFreshHandoffTurn` + `session.handoff` event; synthetic
  emits the same event from the method). Sequence discovery:
  `nextSequencePlanFile`/`highestSequencePlanFile`/
  `sequenceNumberOf` pure in workitems/parse (helper-home
  amendment: §4 said prompts/build.ts; build consumes it for the
  new lazy `work.nextFile` prompt var — disk listing via
  `listSequencePlanFiles` in files.ts). §2.3 wiring: PromptLine
  shows the ~70% consider-wrap-up hint and, at ≥90% with
  Continue/Fork selected, the inline nearly-full warning with a
  **Use Fresh seeded** button (suggestion only — nothing
  auto-switches); Session disclosure gains the Wrap up & hand off
  button (synthetic label/behavior at ≥90%, disabled with no live
  session). Overflow guard: `isContextOverflowError`
  (models/classify; rate-limit "too many tokens" deliberately not
  matched) — a Continue/Fork execution refused for context length
  now blocks `context_full` naming the synthetic/Fresh remedy
  instead of retry-looping (executionFailure). Tests: sequence
  matrix + synthetic render pure, agent-mode e2e (wrap prompt
  carries TODO2.md via work.nextFile; session ended; exactly one
  seeded Fresh execution follows) + synthetic e2e (TODO2.md facts,
  scoped commit subject, pointer cleared, Fresh turn queued →
  completes) in sessions.test.ts, classifier asserts in unit.test;
  suite 161/161, toy G0 18, pilot G0 22, typechecks clean. Live
  rig `verify-wrapup.mjs` 6/6 (temp models.dev catalog seeds an
  8500 limit so the toy Continue reading lands ≥90%; prompt-line
  warning, synthetic button, TODO2.md facts, Fresh execution on
  TODO2.md); full `factory:live` 8 rigs green (81 checks). README:
  Quick-start gauge paragraph + Safety threshold bullet rewritten
  (§6 S5 row). **Next: S6** — cleanup: Workflow settings already
  sits in a disclosure (landed pre-.8; verify, don't rebuild),
  README lane description final pass (intro line session-centric
  reframing, dashboard line, Deferred line, G0 counts), adapter
  JSON parsing text-tail simplification if S0 allows; `.7` P1-6
  Settings extraction only if S6 makes it natural — do not force.
  Export (session export plumbing) still unsliced, by design.
- 2026-12-15: **S6 landed — plan v10 complete (S0–S6).** Workflow
  settings: verified, not rebuilt — the lane already carries it as
  a collapsed `<details>` disclosure (`ProjectPage.tsx` "⚙ Workflow
  settings — prompts, stages, limits", content unchanged since
  pre-.8; `verify-ui-polish` drives it open). P1-6 Settings Prompts
  extraction evaluated at S6: **not natural here** — S6 touched no
  Settings code, and the prompt-fields block remains coupled to
  the preview-reset adopt-effect, caret-insert refs, and armed
  Load-built-in state; extracting it as a cleanup rider would be
  forcing it. Deferred again in `.7` §2 P1-6 with the reassessment
  recorded there; extract only bundled with a Settings change.
  Adapter: failure detail precedence flipped (`capturedError ||
  stderrTail` tail) — the S0-verified structured error event now
  wins, stderr tail is fallback-only for pre-JSON failures (tail
  kept, not deleted: S0 verified the provider path, not argparse/
  spawn-adjacent failures that never emit an event). +1 test
  (structured wins over stderr noise; stderr-only tail surfaces);
  suite 162/162, toy G0 18, pilot G0 22, typechecks clean (re-run
  at S6). README final pass (§6 S6 row): intro reframed
  session-centrically ("Session-centric turn loop…"); Architecture
  dashboard line gains the transcript-screen descriptor; Deferred
  line refreshed (HUMAN pilot deferred + session export unsliced,
  by design); G0/test counts refreshed by running (toy 18 /
  pilot 22 unchanged, suite 130→162 incl. `adapter`/`coalesce`/
  `gates`/`log-file`/`sessions` stems); stale pre-S4 wording swept
  where factually wrong (`task.*`→`turn.*` + `session.*` methods,
  Queue-tab sentence, task→turn in maintenance/workflow/operator/
  safety lines). **Next: none in this plan.** Remaining work lives
  in `.7` (P1-6 deferred above, P1-8, P1-10–12 opportunistic) and
  the pilot P0 (HUMAN-gated — do not pre-build). Export (session
  export plumbing) still unsliced, by design — slice it only when
  the Session disclosure needs it.
