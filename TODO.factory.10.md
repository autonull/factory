# Software Factory — Plan v12: Remaining Work (Post-R10)

**Scope:** All remaining work to make the factory production-ready for real projects, with a flexible metamodel and ergonomic UI. Ordered by impact and dependency.

---

## 1. Workflow Metamodel — Flexibility & Extensibility

### 1.1 Plan-file dialect & completion signals
- [ ] **Multi-marker completion** — Support `<!-- factory:status: complete -->`, `<!-- factory:progress: 100% -->`, all checkboxes checked, *and* a new explicit `DONE` section marker as independent signals. Current: progress 100% OR all checked OR status marker. Add: allow any combination, document precedence.
- [ ] **Partial progress semantics** — Progress < 100% with some checkboxes checked: current logic uses max(progress, checkbox ratio). Clarify: progress marker is authoritative when present; checkbox ratio is fallback. Add test for `progress: 42%` + 8/10 checked → 42%.
- [ ] **Plan-file schema versioning** — Add optional `<!-- factory:schema: 1 -->` header. Future-proof for: sub-tasks, dependencies between items, effort estimates, assignee tags.
- [ ] **Cross-plan references** — Allow `<!-- factory:depends: TODO2.md -->` in a plan. Reconciler: block dependent plan until dependency completes (or mark attention).

### 1.2 Turn & execution model
- [ ] **Turn flavors (extensible)** — Current: `todo`, `maintenance`. Add: `handoff` (synthetic wrap-up), `review` (explicit review turn), `verification` (standalone test run). Encode in `turn.flavor` enum; update prompts per flavor.
- [ ] **Multi-agent turn composition** — A turn can declare `agentSequence: ["planner", "coder", "reviewer"]`. Reconciler dispatches each agent in sequence, same turn ID, different `execution.template`. Each execution appends to turn output.
- [ ] **Turn splitting/merging** — Operator action: split a turn at a checkpoint (creates new turn with remaining items); merge two adjacent turns of same plan (concatenates items). UI in PlanGroups expanded view.

### 1.3 Prompt-job / operation metamodel
- [ ] **Job composition** — Jobs can reference other jobs: `extends: "Implement plan"` + `overrides: { prompt: "..." }`. Resolves at queue time.
- [ ] **Job params schema** — JSON Schema per job (via `promptJob.paramsSchema`). PromptLine Options shows typed fields (text, select, boolean, file picker) instead of raw prompt editing. Built-ins get schemas.
- [ ] **Job versioning & rollback** — `promptJob.versions` table (prompt, description, schema, createdAt). UI: "Revert to v3" in operation editor.

### 1.4 Session & context model
- [ ] **Session metadata API** — Expose `session.contextTokens`, `session.limit`, `session.branches[]` via WS `session.get`. Dashboard already has pieces; make first-class.
- [ ] **Cross-lane session sharing (opt-in)** — Allow `session.adopt` with `mode: "shared"` (read-only for other lanes). Use case: reviewer lane reads main lane's session without forking.
- [ ] **Session export/import** — `session.export` → JSON (messages, context, gauge). `session.import` → new lane with seeded session. For handoff between machines/humans.

### 1.5 Verification & gates
- [ ] **Gate plugins** — Gates are currently hardcoded chain. Make `Gate` interface: `check(project, turn) → { ok, blocker?, remedy? }`. Built-ins: clean-tree, context, verification, review-cap, generator-limit. Custom gates via config.
- [ ] **Verification suites as first-class** — `verificationSuite` table: name, command, patterns, timeout, required/advisory. Project config references by name. UI: manage suites in Details → Checks.

---

## 2. Real-Project Workflow Readiness

### 2.1 Preflight & registration hardening
- [ ] **Preflight: `opencode` version check** — Detect version mismatch (factory expects certain JSON event format). Warn if version < minimum; block if breaking.
- [ ] **Preflight: disk space projection** — Estimate DB + log + repo growth over 24h. Warn if < 2× projected.
- [ ] **Preflight: network egress probe** — Attempt `https://api.openai.com` (or configured provider) from container/host. Report latency + success.
- [ ] **Registration: symlink normalization** — `realpath()` the repo path; store canonical. Prevent duplicate registration via symlinks.
- [ ] **Registration: submodule detection** — If repo has submodules, warn (clean-tree guard won't cover them). Offer to init.

### 2.2 Concurrency & provider realism
- [ ] **Provider multiplicity > 1** — Config: `provider.multiplicity` (default 1). Dispatcher respects per-provider slots. Test: 2 slots on same provider, 2 lanes dispatch simultaneously.
- [ ] **Provider health probes** — Periodic `/health` or `models.list` call. Mark provider `degraded` on 2 consecutive failures; `down` on 5. Dashboard badge reflects.
- [ ] **Model cooldown & backoff** — On provider 429/503: exponential backoff (30s, 60s, 120s...). Per-model cooldown tracked in `models` table. Dashboard shows "cooling down" with ETA.

### 2.3 Git safety & workflow integration
- [ ] **Branch strategy config** — `gitPolicy: "feature_branch" | "trunk" | "opencode_managed" | "factory_managed" | "human_approval"`. Feature branch: create `factory/<turn-id>` branch per turn; PR on completion (if GitHub/GitLab remote detected).
- [ ] **Signed commits** — If `git config commit.gpgsign true`, factory commits are signed. Verify key exists in preflight.
- [ ] **Large file / LFS handling** — Detect `.gitattributes` LFS patterns. Warn if LFS not installed. Skip LFS files in `statusPorcelain` for dirty check.

### 2.4 Recovery & durability
- [ ] **WAL checkpoint tuning** — `PRAGMA wal_autocheckpoint = 1000` (pages). Configurable. Prevents unbounded WAL growth on long runs.
- [ ] **Event log compaction** — After N events per project, create snapshot + truncate events before snapshot seq. Background job.
- [ ] **Backup verification** — `system.backup` → also runs `sqlite3 .backup` integrity check. Report size + duration.

### 2.5 Observability & debugging
- [ ] **Structured logging** — JSON lines to `FACTORY_LOG_FILE` with `projectId`, `turnId`, `executionId`, `level`, `msg`. Include `durationMs` for all WS calls.
- [ ] **Execution trace viewer** — In OutputPanel: toggle "Raw events" → shows JSON event stream (tool calls, token counts, timestamps). Filter by type.
- [ ] **Metrics endpoint** — `/metrics` (Prometheus format): `factory_lanes_total`, `factory_executions_running`, `factory_queue_depth`, `factory_provider_slots_used`, `factory_verification_duration_seconds`.

---

## 3. UI — Ergonomics, Intuitiveness, Organization, Informativeness

### 3.1 Lane screen (single project)

#### 3.1.1 Header & status
- [ ] **Status sentence: actionable verb first** — Current: "Running: TODO.md — executing". Better: "Executing slice 3 of TODO.md — 42% complete". Pattern: `<verb> <what> — <progress>`.
- [ ] **Lane state chip** — Single badge in header: `Idle` / `Queued (3)` / `Running` / `Paused` / `Blocked` / `Off`. Color-coded. Click → Details → Project.
- [ ] **Provider slot indicator** — If waiting for slot: "Waiting for provider slot (provider: openai, model: gpt-4o) — 2/2 slots used". Auto-refreshes.

#### 3.1.2 Task + Next Model card
- [ ] **Progress bar** — Visual 5-block bar (▰▰▰▱▱) next to "42%". Click → expands to show: checkboxes done/total, last progress marker, feedback.
- [ ] **Next model: show why** — Hover tooltip: "Selected because: only enabled model with free slot" or "Preferred by job 'Refactor'".
- [ ] **Model switch (if allowed)** — If `allowModelChangeInSession` or `dispatch !== continue`: dropdown in card to pick different model for *next* execution. Not for current.

#### 3.1.3 Queue (PlanGroups) — major refinements
- [ ] **Plan group header: richer summary** — Show: `TODO.md · Running ▰▰▰▱▱ 60% · "refactoring auth" · 2 turns (1 running, 1 queued)`.
- [ ] **Drag-to-reorder plan groups** — Not just up/down buttons. HTML5 drag-and-drop with ghost preview. Updates `queuePosition` of all pending turns in group.
- [ ] **Bulk actions bar** — When ≥1 plan group selected (checkbox in header): "Retry all", "Remove all", "Move to top", "Move to bottom".
- [ ] **Filter tabs** — `All` | `Active` | `Queued` | `Attention` | `Done`. Persist per project in localStorage.
- [ ] **Search/filter box** — Fuzzy filter plan paths (`TODO` matches `TODO.md`, `TODO2.md`, `TODO-auth.md`).
- [ ] **Turn detail inline** — Expand a turn (chevron) → shows: `meta.progress`, `meta.feedback`, `meta.agent`, `executionCount`, `continuationCount`, last 3 commits. No modal.
- [ ] **Empty state: guided** — "No plans detected. Create `TODO.md` in repo root, or queue a custom plan path in Options."

#### 3.1.4 OutputPanel
- [ ] **Sticky execution header** — When scrolling output, header (status badge, turn label, elapsed time, model) stays at top.
- [ ] **Annotation layer** — Click line number → "Add note" → persists in `execution.meta.annotations[]`. Shown as margin marker. Useful for post-mortem.
- [ ] **Token usage sparkline** — Per execution: small inline chart (context tokens over time). Hover → exact numbers.

#### 3.1.5 PromptLine (Options disclosure)
- [ ] **Plan dropdown: group by status** — `Queued (2)` / `Active (1)` / `Done (3)` sections with counts. Visual hierarchy.
- [ ] **Operation dropdown: category groups** — `Built-in (5)` / `Saved (3)` / `Custom` with divider lines.
- [ ] **Prompt editor: variable picker** — Click `{{` → shows categorized variables (Project, Task, Git, Work, Session, Maintenance). Insert at cursor.
- [ ] **Prompt preview** — "Preview rendered prompt" button → modal shows fully rendered prompt (with lazy vars marked `<lazy>`). Copy button.
- [ ] **Dispatch explanation** — Current shows description. Add: "Will resume session `ses_abc123…` (3.2k tokens, 45% full)" or "Fresh session — reads plan file only".

#### 3.1.6 Details modals
- [ ] **Checks section: verification history** — Table: Run | Trigger | Status | Suites | Duration | Turn. Click row → loads that run's output in main panel (closes Details).
- [ ] **Session section: branch diagram** — Visual: `main (current) ← fork:ses_xyz (review) ← fork:ses_abc (experiment)`. Click branch → "Switch" or "Adopt".
- [ ] **Project section: dependency graph** — If `dependsOn`/`dependedBy` in project config: show mini graph (mermaid.js). Click node → navigate to that lane.

### 3.2 Overview (multi-lane)

#### 3.2.1 Lane cards
- [ ] **Compact progress** — `TODO.md ▰▰▱▱▱ 40%` on card. Hover → plan name + feedback.
- [ ] **Intervention badge** — Red dot with count on card. Click → opens lane at Details → Project with intervention focused.
- [ ] **Provider pressure indicator** — Small bar: `▰▰▱▱ 2/4 slots used`. Green/yellow/red.

#### 3.2.2 Bulk actions
- [ ] **Multi-lane select** — Checkbox on cards → "Resume all", "Pause all", "Stop all", "Run verification on all".
- [ ] **Filter/sort** — By state, by last activity, by queue depth, by provider.

#### 3.2.3 Activity & Models
- [ ] **Activity: project grouping** — Toggle: flat list vs grouped by project. Grouped shows project as collapsible header.
- [ ] **Models: provider health column** — `Healthy` / `Degraded` / `Down` badge. Sortable.

### 3.3 Settings & Config
- [ ] **Workflow settings: visual builder** — Instead of raw textareas for prompts: stage cards (Work / Review / Verification / Commit) with "Use built-in", "Custom", "Preview". Variables as chips.
- [ ] **Project config: JSON + form toggle** — Show raw JSON + rendered form side by side. Changes sync both ways.
- [ ] **Global settings page** — Server-wide: default policies, auth token, egress proxy, retention days, log level, soak defaults.

### 3.4 Keyboard & accessibility
- [ ] **Command palette** — `Cmd+K` (or `Ctrl+K`): "Queue plan…", "Run operation…", "Open lane X", "Pause system", "Wrap up session". Fuzzy search.
- [ ] **Shortcut hints** — `?` overlay shows context-aware shortcuts (lane vs overview vs modal).
- [ ] **Screen reader audit** — All modals, dropdowns, live regions have proper ARIA. Focus trapping in modals. Color contrast ≥4.5:1.

### 3.5 Mobile / narrow viewport
- [ ] **PlanGroups: stacked cards** — On < 600px: plan groups as full-width cards, expandable. Turn chips horizontal scroll with snap.
- [ ] **PromptLine: collapsible combos** — Plan/Operation dropdowns become full-width buttons opening bottom sheets.
- [ ] **OutputPanel: swipe to scroll** — Touch-friendly horizontal scroll for wide lines (no line wrap).

---

## 4. Developer Experience & Extensibility

### 4.1 CLI & scripting
- [ ] **`factory` CLI** — `factory lane list`, `factory lane queue <project> <plan>`, `factory lane stop <project>`, `factory project register <path>`, `factory project inspect <id>`, `factory job create <project> <name> --prompt "..."`. Uses WS API.
- [ ] **Webhook callbacks** — Config: `onTurnComplete`, `onTurnFail`, `onIntervention`, `onVerificationComplete`. POST JSON to URL. Retry with backoff.

### 4.2 Plugin / hook system
- [ ] **Prompt pre-processor hooks** — `beforePromptRender(vars) → vars`. Modify vars per project (e.g., inject repo-specific context).
- [ ] **Completion hook** — `onTurnComplete(turn, execution) → { nextPlanPath?, nextPrompt? }`. Implement custom auto-advance logic.
- [ ] **Gate hook** — `beforeDispatch(project, turn) → { allow: boolean, reason? }`. Custom business logic.

### 4.3 Testing & CI integration
- [ ] **GitHub Actions integration** — `factory:ci` script: runs preflight, registers repo, queues `CI` plan, waits for completion, exits with status. Use in PR checks.
- [ ] **Testcontainers support** — `factory:test:container` spins up DB + factory in container for integration tests.

---

## 5. Documentation & Knowledge Transfer

### 5.1 Operator docs
- [ ] **Quick-start guide** — 5-min: install → register repo → queue TODO → watch first slice.
- [ ] **Plan-file authoring** — Checkbox syntax, progress markers, feedback markers, multi-turn patterns, sub-task conventions.
- [ ] **Prompt-job library** — Catalog of built-ins + community recipes (Refactor, Profile, Document, Test-gen, Migrate).
- [ ] **Troubleshooting** — Common failures: dirty tree, context full, provider down, verification fail, review loop. Remedies.

### 5.2 Developer docs
- [ ] **Architecture decision log (ADR)** — Key decisions: event sourcing, single-column UI, continuation vs fresh, git policies, gate chain.
- [ ] **Extension points** — Gates, hooks, prompt vars, job schemas, session API.
- [ ] **Database schema** — Table docs with ER diagram (mermaid).

---

## 6. Prioritization (Suggested Order)

| Phase | Focus | Items |
|-------|-------|-------|
| **P0: Real-project readiness** | Can we run on a real repo today? | 2.1, 2.2 (multiplicity=2), 2.3 (trunk), 2.4 (WAL), 3.1.1-3.1.3 (lane clarity) |
| **P1: Ergonomic queue** | Daily driver usability | 3.1.3 (PlanGroups: drag, filter, bulk, search), 3.1.4 (sticky header, annotations), 3.1.5 (variable picker, preview) |
| **P2: Metamodel flexibility** | Future-proofing | 1.1 (schema versioning), 1.2 (flavors, multi-agent), 1.3 (job params), 1.4 (session export), 1.5 (gate plugins) |
| **P3: Observability & ops** | Production confidence | 2.5 (metrics, structured logs), 3.2 (Overview bulk), 4.1 (CLI), 4.2 (hooks) |
| **P4: Polish & scale** | Multi-project, mobile, a11y | 3.3 (settings builder), 3.4 (command palette), 3.5 (mobile), 5.1-5.2 (docs) |

---

## 7. Open Questions (Decide Before Implementing)

1. **Multi-project dashboard view** — Single Overview with all lanes (current) vs workspace tabs (one per "portfolio")?
2. **Prompt-job editor UI** — Keep config-only (current) or add in-dashboard editor with schema validation?
3. **Real-time collaboration** — Multiple humans viewing same lane: cursor presence, conflict on queue reorder?
4. **Cloud/remote execution** — Factory runs locally, agents run remote (OpenCode server mode). Architecture changes?
5. **License & distribution** — Binary release? Docker image? Homebrew tap? npm package?

---

## 8. Tracking

| Metric | Target | Current |
|--------|--------|---------|
| `factory:test` pass rate | 100% | 169/169 |
| `factory:toy` checks | ≥18 | 18 |
| `factory:pilot` checks | ≥23 | 23 |
| Live rigs | 9/9 | 9/9 (101 checks) |
| Lane screen Lighthouse (perf/a11y/best) | ≥90/95/90 | TBD |
| Time to first slice (cold start) | <60s | TBD |
| Multi-turn plan progress visibility | 100% | PlanGroups shows head turn only |

---

*This plan supersedes `TODO.factory.9.md`. All R0–R10 slices complete. Next: P0 items.*