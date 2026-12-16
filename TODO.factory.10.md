# Software Factory — Plan v12: Remaining Work (Post-R10)

**Scope:** All remaining work to make the factory production-ready for real projects. Single source of truth. Ordered by impact, unified by design principles.

---

## Design Principles (Non-Negotiable)

| Principle | What It Means | Applied To |
|-----------|---------------|------------|
| **Progressive disclosure** | Simple by default; power on demand. No modal unless user asks. | All UI |
| **Single source of truth** | State lives in backend (DB + events); dashboard is a pure projection. | Architecture |
| **Composable primitives** | Gates, hooks, jobs, prompt vars are independent, pluggable units. | Metamodel |
| **Evidence over convention** | Progress markers, feedback, verification results are explicit, not inferred. | Workflow |
| **Human decides, agent proposes** | Factory queues, surfaces, warns; human commits, resolves, ships. | Autonomy boundary |
| **Refactor toward unity** | Duplicate logic → shared hook/component. New feature → extend existing primitive. | Codebase |

---

## 1. Metamodel — Unified, Extensible Primitives

### 1.1 Plan Dialect (Versioned, Composable)
```
<!-- factory:schema: 2 -->
<!-- factory:progress: 42% -->
<!-- factory:feedback: refactoring auth module -->
<!-- factory:depends: TODO-infra.md -->
- [ ] Auth module
  - [ ] JWT issuance
  - [ ] Refresh rotation
```
- **Schema version** in header → backward-compatible parsing.
- **Progress marker** = authoritative when present; checkbox ratio = fallback.
- **Depends** → blocks dependent plan until dependency `completed` (reconciler enforces).
- **Sub-tasks** (indented checkboxes) → roll up to parent progress.

### 1.2 Turn Flavors (Extensible Enum)
| Flavor | Purpose | Prompt Template | Auto-Advance |
|--------|---------|-----------------|--------------|
| `todo` | Plan-driven work | `continue` | On completion → next plan item |
| `maintenance` | Prompt-job execution | `maintenance` | Per `repeat` count |
| `handoff` | Synthetic wrap-up | `synthetic` | Seeds next `todo` turn |
| `review` | Explicit review turn | `review` | On `approved` → next; on `changes_requested` → re-queue |
| `verification` | Standalone test run | `verification` | On `passed` → next gate |

*New flavors register via config; no code changes.*

### 1.3 Job Composition (Replaces Hardcoded Built-Ins)
```json
{
  "name": "Refactor with tests",
  "extends": "Refactor and clean up",
  "paramsSchema": { "type": "object", "properties": { "testSuite": { "type": "string" } } },
  "overrides": { "prompt": "{{base}}\nAlso ensure {{params.testSuite}} passes." }
}
```
- `extends` → inherits base prompt, description, defaults.
- `paramsSchema` → PromptLine renders typed fields (text, select, file).
- `overrides` → merged at queue time; `{{base}}` expands parent prompt.

### 1.4 Session API (First-Class, Serializable)
```ts
interface SessionState {
  id: string;
  contextTokens: number;
  limit: number;
  branches: Branch[];
  messages: Message[];      // for export/import
  gauge: { percent: number; tokens: number; limit: number };
}
```
- `session.export` → JSON (messages + context + gauge).
- `session.import` → seeds new lane with full history.
- `session.adopt(mode: "exclusive" | "shared")` → shared = read-only for reviewer lanes.

### 1.5 Gate Plugins (Ordered Chain, Composable)
```ts
interface Gate {
  name: string;
  check: (ctx: { project, turn, execution }) => 
    | { ok: true }
    | { ok: false; blocker: string; remedy: string };
}
```
Built-ins (in order): `clean-tree` → `context-threshold` → `generator-limit` → `verification-required` → `review-cap` → `provider-availability`.
Custom gates register via `project.config.gates: string[]` (method names).

---

## 2. Real-Project Readiness (P0 — Ship On Real Repos)

### 2.1 Preflight (Fail Fast, Explain Why)
| Check | Current | Enhanced |
|-------|---------|----------|
| `opencode` | Exists | Version ≥ min; JSON event format OK |
| `disk` | Free space | Projected 24h growth (DB + logs + repo) < 50% free |
| `egress` | Proxy config | Live probe to provider endpoint; latency + auth OK |
| `git` | Repo root | Submodules detected → warn; LFS patterns → warn if not installed |
| `branch` | Current | `gitPolicy: "feature_branch"` → creates `factory/<turn-id>`; PR on complete |

### 2.2 Concurrency & Provider Realism
- **Provider multiplicity** — `provider.multiplicity` (default 1). Dispatcher respects per-provider slots.
- **Health probes** — Periodic `models.list`; 2 failures = `degraded`, 5 = `down`. Badge on Overview/Models.
- **Model cooldown** — 429/503 → exponential backoff (30s, 60s, 120s...). Per-model cooldown in `models` table. Dashboard shows ETA.

### 2.3 Git Safety & Workflow Integration
- **Branch strategies** — `gitPolicy: "trunk" | "feature_branch" | "opencode_managed" | "factory_managed" | "human_approval"`.
- **Signed commits** — If `commit.gpgsign=true`, factory commits signed. Preflight verifies key.
- **LFS handling** — Detect `.gitattributes`; skip LFS files in dirty check; warn if LFS not installed.

### 2.4 Recovery & Durability
- **WAL tuning** — `PRAGMA wal_autocheckpoint = 1000` (configurable).
- **Event compaction** — After 10k events/project: snapshot + truncate events before snapshot seq. Background job.
- **Backup verification** — `system.backup` runs integrity check; reports size + duration.

### 2.5 Observability (Structured, Queryable)
- **Structured logs** — JSONL to `FACTORY_LOG_FILE`: `{ ts, level, projectId, turnId, executionId, msg, durationMs }`.
- **Metrics endpoint** — `/metrics` (Prometheus): `factory_lanes_total`, `factory_executions_running`, `factory_queue_depth`, `factory_provider_slots_used`, `factory_verification_duration_seconds`.
- **Execution trace viewer** — OutputPanel toggle "Raw events" → JSON event stream (tool calls, tokens, timestamps). Filter by type.

---

## 3. UI — Ergonomic, Informative, Progressively Disclosed

### 3.1 Lane Screen (Single Project)

#### Header & Status
- **Actionable status sentence** — `<Verb> <What> — <Progress>` → "Executing slice 3 of TODO.md — 42% complete (refactoring auth)".
- **Lane state chip** — Single badge: `Idle` / `Queued (3)` / `Running` / `Paused` / `Blocked` / `Off`. Click → Details → Project.
- **Provider slot indicator** — If waiting: "Waiting for slot (openai/gpt-4o) — 2/2 used". Auto-refresh.

#### Task + Next Model Card
- **Visual progress bar** — 5-block (▰▰▰▱▱) + percentage. Click → expands: checkboxes done/total, last marker, feedback.
- **Next model rationale** — Hover: "Only enabled model with free slot" / "Preferred by job 'Refactor'".
- **Model switch (next execution only)** — Dropdown if `allowModelChangeInSession` or `dispatch !== continue`.

#### PlanGroups (Queue) — Core Refinements
| Feature | Implementation |
|---------|----------------|
| **Richer header** | `TODO.md · Running ▰▰▰▱▱ 60% · "refactoring auth" · 2 turns (1 running, 1 queued)` |
| **Drag-to-reorder** | HTML5 DnD on plan groups; updates `queuePosition` of all pending turns in group |
| **Bulk actions** | Checkbox per group → "Retry all", "Remove all", "Move to top/bottom" |
| **Filter tabs** | `All` \| `Active` \| `Queued` \| `Attention` \| `Done` (persisted in localStorage) |
| **Fuzzy search** | Input filters plan paths (`TODO` → `TODO.md`, `TODO2.md`, `TODO-auth.md`) |
| **Inline turn detail** | Chevron expand → `meta.progress`, `meta.feedback`, `meta.agent`, `executionCount`, last 3 commits |
| **Empty state** | "No plans detected. Create `TODO.md` in repo root, or queue custom path in Options." |

#### OutputPanel
- **Sticky execution header** — Status badge, turn label, elapsed, model stay fixed while scrolling.
- **Annotation layer** — Click line → "Add note" → persists in `execution.meta.annotations[]`. Margin marker.
- **Token sparkline** — Per execution: inline chart (context tokens over time). Hover → exact numbers.

#### PromptLine (Options Disclosure)
- **Plan dropdown grouped** — `Queued (2)` / `Active (1)` / `Done (3)` sections with counts.
- **Operation dropdown grouped** — `Built-in (5)` / `Saved (3)` / `Custom` with dividers.
- **Variable picker** — Click `{{` → categorized chips (Project, Task, Git, Work, Session, Maintenance). Insert at cursor.
- **Prompt preview** — "Preview" button → modal with fully rendered prompt (lazy vars = `<lazy>`). Copy button.
- **Dispatch explanation** — "Resumes session `ses_abc…` (3.2k tokens, 45% full)" / "Fresh session — reads plan file only".

#### Details Modals
- **Checks: verification history** — Table: Run \| Trigger \| Status \| Suites \| Duration \| Turn. Click → loads output in main panel.
- **Session: branch diagram** — Visual: `main (current) ← fork:ses_xyz (review) ← fork:ses_abc (experiment)`. Click → Switch/Adopt.
- **Project: dependency graph** — If `dependsOn`/`dependedBy` in config: mermaid.js mini graph. Click → navigate lane.

### 3.2 Overview (Multi-Lane)
- **Compact progress** — `TODO.md ▰▰▱▱▱ 40%` on card. Hover → plan + feedback.
- **Intervention badge** — Red dot with count. Click → opens lane at intervention.
- **Provider pressure** — `▰▰▱▱ 2/4 slots` (green/yellow/red).
- **Multi-lane bulk** — Checkbox cards → "Resume all", "Pause all", "Stop all", "Verify all".
- **Activity grouping** — Toggle flat vs grouped by project (collapsible headers).
- **Models health column** — `Healthy` / `Degraded` / `Down`. Sortable.

### 3.3 Settings & Config
- **Workflow settings: visual builder** — Stage cards (Work/Review/Verification/Commit) with "Built-in" / "Custom" / "Preview". Variables as chips.
- **Project config: JSON + form** — Side-by-side; changes sync both ways.
- **Global settings page** — Default policies, auth token, egress proxy, retention, log level, soak defaults.

### 3.4 Keyboard & Accessibility
- **Command palette** — `Cmd+K`: "Queue plan…", "Run operation…", "Open lane X", "Pause system", "Wrap up session". Fuzzy search.
- **Shortcut hints** — `?` overlay (context-aware).
- **Screen reader audit** — ARIA on all modals/dropdowns/live regions. Focus trapping. Contrast ≥4.5:1.

### 3.5 Mobile / Narrow
- **PlanGroups: stacked cards** — <600px: full-width expandable cards. Turn chips horizontal scroll-snap.
- **PromptLine: bottom sheets** — Plan/Operation dropdowns → full-width buttons opening bottom sheets.
- **OutputPanel: swipe scroll** — Touch-friendly horizontal scroll for wide lines.

---

## 4. Developer Experience (Unified Extension Points)

### 4.1 CLI (`factory` command)
```bash
factory lane list
factory lane queue <project> <plan> [--operation <name>] [--dispatch fresh]
factory lane stop <project>
factory project register <path> [--name <n>] [--config <json>]
factory project inspect <id>
factory job create <project> <name> --prompt "..." [--schema <json>]
factory ci <repo-url> --plan CI --wait
```
Uses WS API; scriptable for CI/CD.

### 4.2 Hook System (Three Primitives)
```ts
// Prompt pre-processor: inject repo-specific context
type PromptHook = (vars: PromptVars, ctx: { project, turn }) => PromptVars;

// Completion hook: custom auto-advance logic
type CompletionHook = (turn: Turn, execution: Execution) => 
  | { nextPlanPath?: string; nextPrompt?: string }
  | null;

// Gate hook: custom business logic
type GateHook = (project: Project, turn: Turn) => 
  | { allow: true }
  | { allow: false; reason: string };
```
Registered via `project.config.hooks: { prompt?: string; completion?: string; gate?: string }` (method names).

### 4.3 Webhook Callbacks
```json
{
  "onTurnComplete": "https://...",
  "onTurnFail": "https://...",
  "onIntervention": "https://...",
  "onVerificationComplete": "https://..."
}
```
POST JSON; retry with exponential backoff (30s, 60s, 120s...).

### 4.4 CI Integration
- `factory:ci` — Runs preflight, registers repo, queues `CI` plan, waits for completion, exits with status. Use in GitHub Actions.
- Testcontainers support — `factory:test:container` spins up DB + factory in container.

---

## 5. Documentation (Living, Not Separate)

| Doc | Location | Audience |
|-----|----------|----------|
| Quick-start | `docs/quickstart.md` | Operator (5 min) |
| Plan authoring | `docs/plan-dialect.md` | Operator/Developer |
| Prompt-job library | `docs/jobs.md` | Operator (built-ins + recipes) |
| Troubleshooting | `docs/troubleshooting.md` | Operator (dirty tree, context full, provider down, etc.) |
| ADRs | `docs/adr/*.md` | Developer (event sourcing, continuation vs fresh, git policies, gate chain) |
| Extension points | `docs/extending.md` | Developer (gates, hooks, prompt vars, job schemas, session API) |
| Database schema | `docs/schema.md` | Developer (ER diagram via mermaid) |

*Docs live in repo; rendered by dashboard help overlay (`?`).*

---

## 6. Codebase Unification (Refactor Targets)

| Duplicate Pattern | Unified Primitive | Files Affected |
|-------------------|-------------------|----------------|
| Disclosure chrome (Details, Run settings, Checks, Session, Project) | `PanelSection` (exists) | `panels.tsx`, `ProjectPage.tsx` |
| Turn/plan rendering | `PlanGroups` (new) replaces `TurnChips` + `PlanChips` | `TurnChips.tsx` (delete), `lib.tsx` (delete `PlanChips`), `PlanGroups.tsx` |
| Prompt variable rendering | `PromptVars` hook + lazy getters (exists) | `build.ts`, `PromptLine.tsx` |
| Armed confirm pattern | `ArmedButton` (exists) | `TurnChips`, `ProjectPanel`, `PromptLine` |
| Status → tone mapping | `statusTone` (exists) | `lib.tsx` (Badge, Overview, Lane) |
| Event subscription | `useEventStream` hook (new) | `realtime.ts`, `Activity`, `Overview` |

**Delete targets:** `TurnChips.tsx`, `PlanChips` in `lib.tsx`, unused `.prompt-job` CSS.

---

## 7. Prioritization (Dependency-Ordered)

| Phase | Focus | Prerequisites | Key Deliverables |
|-------|-------|---------------|------------------|
| **P0: Real-Project Ready** | Run on real repo today | — | Preflight hardening, multiplicity=2, trunk gitPolicy, WAL tuning, structured logs, `/metrics`, lane header clarity |
| **P1: Ergonomic Queue** | Daily driver usability | P0 | PlanGroups: drag, filter tabs, bulk actions, search, inline turn detail; OutputPanel sticky header, annotations |
| **P2: Metamodel Flexibility** | Future-proofing | P0 | Plan schema v2, turn flavors, job composition, session export/import, gate plugins |
| **P3: Observability & Ops** | Production confidence | P0 | Structured logs, `/metrics`, execution trace viewer, CLI, webhooks, GitHub Actions integration |
| **P4: Polish & Scale** | Multi-project, mobile, a11y | P1 | Command palette, mobile bottom sheets, visual settings builder, docs |

---

## 8. Open Questions (Decide Once, Then Implement)

| Question | Options | Decision Criteria |
|----------|---------|-------------------|
| **Multi-project view** | Single Overview (current) vs workspace tabs (per portfolio) | Portfolio use case? If yes → tabs; else keep single. |
| **Prompt-job editor UI** | Config-only (current) vs in-dashboard editor with schema | Team size > 1? If yes → editor; else config-only. |
| **Real-time collaboration** | Cursor presence, conflict on reorder | Multi-human ops? If yes → CRDT or OT; else skip. |
| **Remote execution** | Factory local, agents remote (OpenCode server) | Cloud/air-gap requirement? If yes → WS proxy + auth; else local-only. |
| **Distribution** | Binary (Go?), Docker, Homebrew, npm | Target audience? Devs → npm/Docker; Ops → binary/Docker. |

---

## 9. Tracking (Objective, Measurable)

| Metric | Target | Current | Measurement |
|--------|--------|---------|-------------|
| `factory:test` pass rate | 100% | 169/169 | CI |
| `factory:toy` checks | ≥18 | 18 | `pnpm factory:toy` |
| `factory:pilot` checks | ≥23 | 23 | `pnpm factory:pilot` |
| Live rigs | 9/9 | 9/9 (101) | `pnpm factory:live` |
| Lane screen Lighthouse (P/A/B) | ≥90/95/90 | TBD | `pnpm factory:lighthouse` (new script) |
| Cold start → first slice | <60s | TBD | `pnpm factory:bench cold-start` |
| Multi-turn plan visibility | 100% | Head turn only | Manual + rig |
| Codebase size (loc) | ≤ current | ~12k TS/TSX | `cloc` (no test) |
| Duplicate logic instances | 0 | ~5 | `jscpd` (new script) |

---

*Supersedes `TODO.factory.9.md`. R0–R10 complete. Next: **P0 — Real-Project Ready**.*