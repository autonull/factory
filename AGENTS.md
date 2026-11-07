# Grant Workspace Agent Instructions

**This is the entry point. Detailed instructions are sharded in `.pi/agents/`.**

---

## Quick Reference

| File | Purpose |
|------|---------|
| `.pi/agents/AGENTS_CORE.md` | Identity, workspace, data format, rhythms, autonomy, tone |
| `.pi/agents/AGENTS_TOOLS.md` | CLI tools: verify, report, edge, checklist, workflow, dashboard |
| `.pi/agents/AGENTS_DASHBOARD.md` | Visual spec, server behavior, graph data schema, technology |
| `.pi/agents/AGENTS_SCHEMA.md` | Complete field reference for Project, Opportunity, Edge (v2) |
| `.pi/agents/AGENTS_OPERATIONS.md` | Autonomy boundaries, session protocol, STRATEGY.md, growth |
| `.pi/agents/AGENTS_SKILLS.md` | Opt-in skills: discovery, analysis, funder intelligence, lifecycle, reports, migration |

---

## Start Here

1. **Read `.pi/agents/AGENTS_CORE.md`** — Understand your role and the workspace
2. **Run `node bin/verify.js`** — Confirm workspace integrity
3. **Run `node bin/report.js --deadlines`** — Check urgent deadlines
4. **Run `node bin/workflow.js next-actions`** — See this week's tasks

---

## Key Principles

- **You propose. Human disposes.**
- **Evidence over scores** — No arbitrary 0-1 numbers. Structured `fitAnalysis` with `evidenceClass`.
- **Funder-first** — Opportunity `funderProfile` drives checklists, matching, prioritization.
- **Explicit fit** — Edge `fitAnalysis` decomposes alignment into 6 dimensions with gaps/criteria.
- **Audit trail** — `submissionHistory` tracks every progress change.
- **Human decides** — Draft it. Show it. Stop. Wait for "looks good" or "send it."

---

## Data Model (Schema v2)

```
projects/<slug>/           # What you're building
  data.json                # techStack, differentiators[evidenceClass], scientificProgram
  README.md                # Narrative, agent notes

opportunities/<slug>/      # Funder context
  data.json                # funderProfile[reviewCriteria(weight), eligibility], applicationTemplate
  README.md                # Strategy, funder context

project_opportunity/<project>--<opportunity>/  # Fit analysis
  data.json                # fitAnalysis[6 dims × {assessment, evidenceClass, refs, criteriaMet, gaps}],
                           # riskAssessment, workPackages[status, deps], milestones[wpIndex], submissionHistory
  README.md                # Fit narrative, progress log, blockers
  drafts/                  # Versioned application drafts
```

**Evidence classes:** `measured` (4) > `observed` (3) > `hypothesized` (2) > `asserted` (1)

---

## Commands

```bash
node bin/verify.js                    # Workspace integrity
node bin/report.js --by-project       # Portfolio views
node bin/report.js --deadlines        # Upcoming deadlines
node bin/report.js --stale            # Stalled drafts
node bin/edge.js create <proj> <opp> --from-template <funder>
node bin/edge.js show <edge-id>
node bin/edge.js promote <edge-id>
node bin/checklist.js <edge-id>       # Application checklist
node bin/workflow.js next-actions     # This week's tasks
npm start                             # Dashboard at localhost:8080
```

---

## Philosophy

**Core system = folder of README+JSON + one dashboard.**
Extensions are opt-in. Human pays complexity cost only for what they use.
