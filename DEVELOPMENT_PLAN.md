# Development Plan — Grant Workspace System (Consolidated)

**Created**: 2026-11-06  
**Status**: Living document — update as priorities shift

---

## Vision

A **tactical operations board** for grant portfolio management that:
- **Reduces friction** from discovery → submission → award
- **Grounds decisions in evidence** (measured > observed > hypothesized > asserted)
- **Dogfoods portfolio projects** (SpaceGraphJS dashboard, Computronium verification, SeNARS audit trails)
- **Scales from 7→50 projects** without architectural rewrite

---

## Current State (2026-11-06)

| Metric | Count |
|--------|-------|
| Projects | 7 |
| Opportunities | 10 |
| Edges | 32 (all `drafting`) |
| Schema version | v2 (partial) |
| Dashboard | SpaceGraphJS, Node built-ins |
| CLI tools | verify, report, edge, checklist, enrich-edges |

**Immediate deadlines**: DOE SBIR (Dec 16), NGI Zero (Jan 1), Mozilla MOSS (Jan 15)

---

## Consolidated Workstreams (4 instead of 8)

### WS1: Schema v2 Foundation + Decision Tools  (Week 1, ~3 days)
**Unifies**: Schema tooling + match.js + workflow.js + checklist.js + quick wins

**Why consolidated**: All consume the same v2 data structures. Building them together avoids re-reading/parsing code and ensures consistent v2 field handling.

| Deliverable | Description |
|-------------|-------------|
| **Quick wins** (2 hrs) | `schemaVersion: 2` on all 49 files; `verify.js` v2 validation; CI workflow; `report.js --json` v2; `package.json` scripts |
| **verify.js v2** | Validates optional v2 fields if present: `evidenceClass` enum, `fitDimensions` structure, `funderProfile.reviewCriteria` weights sum to 1.0, cross-refs |
| **edge.js v2** | `--fit-dimensions`, `--risk`, `--milestones`, `--from-template <funder>` (reads `_templates/<funder>/data.json.template`) |
| **enrich-edges.js v2** | Continuous: auto-compute `fitDimensions` from strength+justification keywords, `milestones` from `workPackages`, `submissionHistory` from `progress` |
| **match.js** | `node bin/match.js --project X --top 5` — ranks opportunities by `Σ(fitDimension[d] × reviewCriteriaWeight[d]) × eligibilityPass × timelineFeasibility` |
| **workflow.js next-actions** | `node bin/workflow.js next-actions` — this week's tasks: milestones due, gaps needing decisions, stale edges, deadline countdown |
| **checklist.js v2** | Generates from `opportunity.applicationTemplate.sections/attachments` + merges edge `conditions`/`gaps`/`workPackages` |
| **Dashboard API v2** | `/api/data` includes all v2 fields in nodes/links |

**Output**: Single command `node bin/workflow.js next-actions` gives this week's actionable tasks with fit scores and blockers.

---

### WS2: Dashboard as Tactical Operations Board  (Week 1-2, ~3 days)
**Unifies**: Dashboard upgrades (deadline pulse, fit radar, evidence badges, progress slider, what-if, export)

**Why consolidated**: All are SpaceGraphJS component additions sharing the same v2 API data. One rebuild cycle.

| Component | Description | Effort |
|-----------|-------------|--------|
| **Deadline pulse** | Opportunity nodes pulse: red ≤14d, amber ≤30d, green >30d | 0.5 day |
| **Evidence badges** | Project nodes: measured/observed/hypothesized/asserted counts from `differentiators` | 0.5 day |
| **Fit radar charts** | 6-dimension radar on edge hover (technical, strategic, team, timeline, budget, compliance) | 1 day |
| **Progress timeline slider** | Filter edges by progress stage (discovered→drafting→submitted→awaiting→awarded) | 0.5 day |
| **What-if mode** | Query builder: "strength≥0.8 ∧ progress=drafting ∧ deadline≤60d" | 0.5 day |
| **Export snapshot** | Download portfolio JSON for strategic reports | 0.5 day |

**Technical**: Extend `dashboard/src/`, add v2 fields to API, rebuild `cd dashboard && npm run build`.

**Output**: Dashboard becomes the daily operations view — not just a graph.

---

### WS3: Strategic Report Generator  (Week 2, ~2 days)
**Unifies**: Automated strategic report + evidence audit + resource allocation

**Why consolidated**: Consumes all v2 data + `workflow.js next-actions` output. One synthesis pass.

| Section | Source |
|---------|--------|
| Executive Summary | Portfolio stats, urgent deadlines, key themes, critical risks |
| Project-by-Project | `report.js --by-project` + `differentiators` + edge `fitDimensions` |
| Cross-Project Synthesis | Recombination table (from strategic report), shared infra extraction |
| Opportunity Pipeline | `report.js --pipeline` + `match.js` scores + deadline urgency |
| Strategic Recommendations | Numbered, prioritized with blockers, timeline, rationale |
| Risk Register | Edge `riskAssessment` + portfolio-level risks |
| Resource Allocation | Ranked engineering priorities from gaps/evidence |
| Next Actions (This Week) | **Direct output of `workflow.js next-actions`** |
| Evidence Audit | Counts of measured/observed/hypothesized/asserted across portfolio |

**Command**: `node bin/strategic-report.js --output strategic-report-$(date +%F).md`

**Output**: Weekly strategic snapshot in <1 min, evidence-graded throughout.

---

### WS4: Repository Intelligence + Application Lifecycle  (Week 3+, ~4 days)
**Unifies**: Repo analysis + decomposition/reassembly + draft/budget/compliance

**Why consolidated**: 
- Repo analysis feeds both decomposition AND edge creation (evidenceRef validation)
- Draft/budget/compliance all use `applicationTemplate` from v2 opportunities
- Single AST/analysis infrastructure (`ast-grep`/`ts-morph`)

| Capability | Description |
|------------|-------------|
| **analyze-repo.js** | Git stats, architecture scan, dependency audit, README drift check. Populates `differentiators.evidenceRef`, validates `techStack`. |
| **decompose.js --catalog** | Auto-generates `components.json` from all projects (exports, CLIs, types, schemas). |
| **reassemble.js --target** | Suggests compositions from component catalog with integration effort. |
| **draft.js** | Scaffold/edit/diff/package drafts in `project_opportunity/<edge>/drafts/`. |
| **budget.js** | Interactive budget builder validating against `funderProfile.budgetCategories`. Exports funder formats. |
| **compliance.js** | Checks entity eligibility, license, required sections, attachments, page limits. |

**Integration points**:
- `edge.js create --from-repo` → uses `analyze-repo.js` for justification/evidence
- `enrich-edges.js` → updates `evidenceRef` from actual code locations
- `verify.js` → warns if `evidenceRef` points to non-existent file
- Strategic report → includes decomposition/reassembly section from `reassemble.js`

---

## Revised Sequence (3 Weeks → 2.5 Weeks)

### Week 1 (Now — Before Dec 16 DOE Deadline)
| Day | Workstream | Deliverable |
|-----|------------|-------------|
| 1 | WS1 (AM) | Quick wins: schemaVersion, verify.js v2, CI, report.js --json, package.json |
| 1 | WS1 (PM) | edge.js v2 flags, enrich-edges.js v2 |
| 2 | WS1 | match.js, workflow.js next-actions, checklist.js v2, Dashboard API v2 |
| 3 | WS2 | Dashboard: deadline pulse, evidence badges, progress slider |
| 4 | WS2 | Dashboard: fit radar, what-if mode, export snapshot |
| 5 | Buffer | DOE SBIR prep using new tools |

**Result**: `node bin/workflow.js next-actions` works; dashboard shows urgency; checklist auto-generates.

### Week 2 (Post-DOE, Pre-NGI Zero/Mozilla)
| Day | Workstream | Deliverable |
|-----|------------|-------------|
| 1 | WS3 | Strategic report generator (all 9 sections) |
| 2 | WS3 | Evidence audit integration, test with live data |
| 3 | WS4 (start) | analyze-repo.js (git stats + file existence + drift check) |
| 4 | WS4 | decompose.js --catalog, reassemble.js --target |
| 5 | WS4 | draft.js, budget.js, compliance.js |

**Result**: Weekly strategic report automated; repo intelligence grounds claims; application prep streamlined.

### Week 3+ (Rolling)
- Refine based on usage
- Add AST depth to `analyze-repo.js` (ts-morph for TypeScript projects)
- SQLite migration when portfolio >50 projects
- MCP server for conversational access

---

## Efficiency Gains from Consolidation

| Original Plan | Consolidated | Savings |
|---------------|--------------|---------|
| 8 workstreams | 4 workstreams | 50% fewer context switches |
| Schema tooling → match → workflow → checklist (sequential) | All in WS1 (shared v2 parsing) | ~2 days |
| Dashboard upgrades (6 separate components) | WS2 single rebuild cycle | ~1 day |
| Strategic report + evidence audit + resource allocation | WS3 single synthesis | ~1 day |
| Repo analysis + decomposition + draft/budget/compliance | WS4 shared AST infra | ~2 days |
| **Total original** | **Total consolidated** | **~6 days saved** |

---

## Success Metrics (Unchanged)

| Metric | Current | Target (Q1 2027) |
|--------|---------|------------------|
| Edges in `submitted`/`awarded` | 0 | ≥5 |
| Time from `drafting`→`submitted` | N/A | ≤30 days |
| Stale edges (>21d drafting) | 0 | 0 (auto-triaged) |
| Evidence-graded claims in portfolio | ~60% | 100% |
| Strategic report generation time | Manual (2-3 hrs) | Automated (<1 min) |
| Dashboard utility (subjective) | Basic graph | Tactical ops board |

---

## Risk Register (Condensed)

| Risk | Mitigation |
|------|------------|
| WS1 scope creep | Timebox: 3 days max. Defer nice-to-have flags to WS4. |
| SpaceGraphJS complexity | Start with API data + simple overlays (WS2 day 1-2). Radar/what-if can wait. |
| AST analysis dependencies | Start with `ast-grep`/shell (WS4 day 1). Add `ts-morph` only if needed. |
| Human process mismatch | Conversational iteration — tools adapt to human, not vice versa. |

---

## Governance

- **Human decides**: All priorities, deadlines, submissions, communications
- **Agent proposes**: This plan, specific implementations, weekly next-actions
- **Review cadence**: Weekly (session start) — update plan, record decisions in `STRATEGY.md`
- **Amendments**: Edit this file directly; agent suggests when friction observed

---

## Appendix: File Inventory (for implementers)

```
/home/claw/agent/
├── AGENTS.md                 # Agent instructions (this system)
├── DEVELOPMENT_PLAN.md       # This file
├── STRATEGY.md               # Global memory, funder patterns, lessons
├── SCHEMA_PROPOSAL.md        # Schema v2 design
├── package.json              # npm scripts (start, verify)
├── .gitignore
├── bin/
│   ├── verify.js             # Workspace integrity
│   ├── report.js             # Portfolio reports
│   ├── edge.js               # Edge CRUD + workflow
│   ├── checklist.js          # Funder checklists
│   ├── enrich-edges.js       # Schema v2 enrichment (heuristic)
│   ├── match.js              # NEW: opportunity ranking
│   ├── workflow.js           # NEW: next-actions
│   ├── strategic-report.js   # NEW: automated report
│   ├── analyze-repo.js       # NEW: repo intelligence
│   ├── decompose.js          # NEW: component catalog
│   ├── reassemble.js         # NEW: recombination engine
│   ├── draft.js              # NEW: draft management
│   ├── budget.js             # NEW: budget builder
│   ├── compliance.js         # NEW: compliance checker
│   └── update-spacegraphjs.sh
├── projects/                 # 7 projects (data.json + README.md)
├── opportunities/            # 10 opportunities (data.json + README.md)
├── project_opportunity/      # 32 edges + _templates/
│   ├── _templates/
│   │   ├── nlnet-pet/
│   │   ├── mozilla-moss/
│   │   └── nsf-sbir/
│   └── <project>--<opportunity>/
│       ├── data.json
│       ├── README.md
│       └── drafts/
├── dashboard/
│   ├── server.cjs            # Node built-ins HTTP server
│   ├── package.json          # Vite + SpaceGraphJS
│   ├── src/                  # TypeScript source
│   └── dist/                 # Built output (served)
├── repos/                    # Local clones (read-only)
└── strategic-report-*.md     # Generated reports
```

---

*End of Consolidated Development Plan. Update as priorities shift.*