# CLI Tools Reference

All tools in `bin/`, run from workspace root.

---

## verify.js — Workspace Integrity

```bash
node bin/verify.js
```

Validates: required files, JSON syntax, ID matching, enum values, cross-references, orphan detection, schema v2 structure (fitAnalysis, funderProfile, differentiators, scientificProgram).

Run at session start and before commits.

---

## report.js — Portfolio Reports

```bash
node bin/report.js                    # summary
node bin/report.js --by-project       # edges grouped by project
node bin/report.js --by-opp           # edges grouped by opportunity
node bin/report.js --pipeline         # progress pipeline view
node bin/report.js --heatmap          # progress matrix (project × opportunity)
node bin/report.js --deadlines        # upcoming deadlines with active edges
node bin/report.js --stale            # edges stale in drafting (>21 days)
node bin/report.js --stale --days=14  # custom threshold
node bin/report.js --json             # machine-readable output
```

---

## edge.js — Edge CRUD & Workflow

```bash
# Create new edge (use template for funder-specific defaults)
node bin/edge.js template nlnet-pet                    # show template
node bin/edge.js create auth-lib nlnet-pet-2027 --fit-analysis '{"technicalAlignment":{...}}' --progress drafting --justification "..."

# Update edge fields
node bin/edge.js update auth-lib--nlnet-pet-2027 --fit-analysis '{"technicalAlignment":{...}}' --progress submitted --justification "Added benchmarks"

# Promote progress (discovered → drafting → submitted → awaiting → awarded)
node bin/edge.js promote auth-lib--nlnet-pet-2027

# Inspect
node bin/edge.js show auth-lib--nlnet-pet-2027
node bin/edge.js list --progress drafting --project auth-lib
```

### fitAnalysis Structure (all dimensions optional)

```json
{
  "technicalAlignment": { "assessment": "...", "evidenceClass": "measured", "evidenceRefs": [...], "criteriaMet": [...], "gaps": [...] },
  "missionAlignment": { ... },
  "communityFit": { ... },
  "timelineFeasibility": { ... },
  "resourceMatch": { ... },
  "differentiation": { ... }
}
```

---

## checklist.js — Application Checklists

```bash
# Funder-specific + edge-specific checklist
node bin/checklist.js auth-lib--nlnet-pet-2027

# Generic funder checklist (no edge)
node bin/checklist.js --template nlnet
```

Reads from `opportunity.applicationTemplate` (v2) + edge `conditions/gaps/workPackages/riskAssessment/milestones`.

---

## workflow.js — Next Actions & Workflow Automation

```bash
node bin/workflow.js next-actions [--days 7] [--project <id>] [--opportunity <id>]
node bin/workflow.js triage-stale [--days 21]
node bin/workflow.js deadline-check [--days 30]
```

Outputs:
- Urgent deadlines (≤30 days)
- Milestones due this period
- Decisions needed (gaps, conditions, blocking risks)
- Stale edges (>21 days in drafting)
- Promotion candidates (work in progress)
- Summary stats

---

## Dashboard

```bash
npm start          # Serves dashboard/dist at http://localhost:8080
```

API: `GET /api/data` → `{ nodes: [...], links: [...] }`

Nodes include: `fitAnalysis`, `differentiators`, `funderProfile`, `scientificProgram`
Links include: `fitAnalysis`, `riskAssessment`, `milestones`, `submissionHistory`, computed `strength`
