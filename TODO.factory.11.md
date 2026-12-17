# Software Factory — Plan v13: Consolidated & Reprioritized

> **Latest session handoff:** see `TODO.factory.12.md` (v14, 2026-12-16) —
> root causes fixed (START_PAUSED=false, opencode free model, seed healing,
> provider health recovery) and the exact steps to run a real slice.

**Goal:** Run on real projects ASAP. Fundamental design first. Features incrementally.

---

## Phase 0: MVP — Run a Real Repo Today (2-3 days)

*Minimum to register a real repo, queue a plan, and get working slices.*

| # | Item | Why | Effort |
|---|------|-----|--------|
| 0.1 ✅ | **Preflight: opencode version check** | Real repos need compatible opencode; fail fast with actionable message | 1h |
| 0.2 ✅ | **Preflight: disk projection** | Prevent mid-run disk exhaustion | 1h |
| 0.3 ✅ | **Preflight: egress probe** | Catch auth/network issues before first run | 1h |
| 0.4 ✅ | **gitPolicy: "trunk"** | Most repos work on main/trunk; no branch gymnastics | 2h |
| 0.5 ✅ | **WAL autocheckpoint** | Prevent unbounded WAL growth on long runs | 30m |
| 0.6 ✅ | **Structured JSONL logs** | Debug real runs; feed observability later | 1h |
| 0.7 ✅ | **Lane header: actionable status** | "Executing slice 3 — 42%" instead of "Running: TODO.md — executing" | 1h |
| 0.8 ✅ | **PlanGroups: show head turn progress** | Already works; just ensure it's visible on collapsed groups | 30m |

**Exit criteria:** Register real repo → queue TODO.md → see slices execute → progress visible → commits land.

---

## Phase 1: Fundamental Design — Enable Everything Else (1-2 weeks)

*Changes to the metamodel that make future features trivial instead of hard.*

| # | Item | Why | Effort |
|---|------|-----|--------|
| 1.1 | **Plan schema version in header** | `<!-- factory:schema: 2 -->` → backward-compatible parsing forever | 2h |
| 1.2 | **Turn flavors as extensible enum** | `todo`/`maintenance`/`handoff`/`review`/`verification` — new flavors = config only | 4h |
| 1.3 | **Job composition (extends + paramsSchema)** | Eliminates hardcoded built-ins; "Refactor with tests" = extends "Refactor" + testSuite param | 6h |
| 1.4 | **Gate plugin interface** | Custom gates = config; no code changes for business logic | 4h |
| 1.5 | **Session export/import (JSON)** | Handoff between machines/humans; enables remote execution later | 4h |

**Design principle:** Every item here is a *primitive* that 3+ future features depend on. Do these before any UI polish.

---

## Phase 2: Daily Driver Ergonomics (1 week)

*Make the queue usable for real daily work.*

| # | Item | Why | Effort |
|---|------|-----|--------|
| 2.1 | **PlanGroups: drag-to-reorder plan groups** | HTML5 DnD; reorder entire plan (all its turns) at once | 4h |
| 2.2 | **PlanGroups: filter tabs (Active/Queued/Attention/Done)** | localStorage-persisted; instant context switch | 2h |
| 2.3 | **PlanGroups: fuzzy search** | Type "auth" → see TODO-auth.md, TODO2.md (if it has auth items) | 2h |
| 2.4 | **PlanGroups: inline turn detail (chevron expand)** | See progress, feedback, agent, executionCount without modal | 3h |
| 2.5 | **OutputPanel: sticky execution header** | Status/turn/elapsed/model fixed while scrolling output | 2h |
| 2.6 | **PromptLine: variable picker (`{{` → chips)** | Eliminates memorizing variable names; categorized insert | 3h |
| 2.7 | **PromptLine: prompt preview button** | See fully rendered prompt before queueing | 2h |

---

## Phase 3: Production Hardening (1 week)

*Confidence to run unattended.*

| # | Item | Why | Effort |
|---|------|-----|--------|
| 3.1 | **Provider multiplicity >1** | `provider.multiplicity`; 2 lanes on same provider simultaneously | 4h |
| 3.2 | **Provider health probes + cooldown** | 429/503 → exponential backoff; badge on Overview/Models | 4h |
| 3.3 | **Metrics endpoint (`/metrics` Prometheus)** | `factory_executions_running`, `factory_queue_depth`, `factory_provider_slots_used` | 3h |
| 3.4 | **Event compaction (10k events → snapshot + truncate)** | Prevents unbounded DB growth | 3h |
| 3.5 | **Backup verification (integrity check)** | `system.backup` reports size + duration + OK/FAIL | 2h |

---

## Phase 4: Developer Experience & Scale (Ongoing)

*Nice to have; each is independent.*

| # | Item | Why |
|---|------|-----|
| 4.1 | **CLI (`factory` command)** | Scriptable CI/CD; `factory lane queue`, `factory project register` |
| 4.2 | **Hook system (prompt/completion/gate)** | Custom logic without forking |
| 4.3 | **Webhook callbacks** | `onTurnComplete`, `onIntervention`, etc. |
| 4.4 | **Command palette (`Cmd+K`)** | Power user speed |
| 4.5 | **Mobile bottom sheets / a11y audit** | Mobile usable; screen reader support |
| 4.6 | **Visual settings builder** | Stage cards with Built-in/Custom/Preview |
| 4.7 | **Docs (quickstart, plan dialect, troubleshooting)** | Self-serve onboarding |

---

## Reprioritization Logic

| Old Phase | New Phase | Reason |
|-----------|-----------|--------|
| P0 (scattered) | **Phase 0** | Only 8 items; all essential for *first real run* |
| P2 (metamodel) | **Phase 1** | Fundamental design *before* features; each primitive unlocks 3+ features |
| P1 (ergonomics) | **Phase 2** | Daily driver *after* it works on real repos |
| P3 (observability) | **Phase 3** | Production hardening *after* daily driver usable |
| P4 (polish) | **Phase 4** | Independent, ongoing; never blocks |

---

## Dependency Graph (Critical Path)

```
Phase 0 (MVP)
    │
    ├─→ Phase 1.1 (schema version) ──→ Phase 1.2 (flavors) ──→ Phase 1.3 (job composition)
    │         │                              │                        │
    │         └─→ Phase 1.4 (gate plugins)   └─→ Phase 2.6 (variable picker)
    │
    └─→ Phase 2.1-2.4 (PlanGroups ergonomics) ──→ Phase 2.5-2.7 (PromptLine)
    │
    └─→ Phase 3.1-3.5 (Production hardening) [can parallel with Phase 2]
```

**Start Phase 0 today. Phase 1.1-1.2 in parallel with Phase 2. Phase 3 after Phase 0 done.**

---

## Deferred (Explicitly Not Now)

| Item | Reason |
|------|--------|
| Multi-project workspace tabs | Single Overview works; portfolio use case unproven |
| In-dashboard prompt-job editor | Config-only works for 1-2 person teams |
| Real-time collaboration | No multi-human ops yet |
| Remote execution (OpenCode server mode) | Architecture change; local-first proven |
| Binary/Homebrew distribution | Docker + npm sufficient for now |
| Visual dependency graph (mermaid) | `dependsOn` config unused; wait for real need |
| Session branch diagram | `session.adopt` works; visual is polish |

---

## Tracking (Minimal, Objective)

| Metric | Target | How Measured |
|--------|--------|--------------|
| Real repo → first slice | <60s cold start | `pnpm factory:bench cold-start` |
| `factory:test` pass rate | 100% | CI |
| Live rigs passing | 9/9 | `pnpm factory:live` |
| PlanGroups head progress visible | 100% | Manual + rig |
| Codebase duplicate instances | 0 | `jscpd` (new) |

---

## Immediate Next Actions (Start Now)

1. **Phase 0.1-0.3** — Preflight hardening (opencode version, disk projection, egress probe)
2. **Phase 1.1** — Plan schema version header (enables all future parsing)
3. **Phase 1.2** — Turn flavors enum (enables review/verification/handoff as first-class)

*These three unblock everything else. Do them first, in order.*