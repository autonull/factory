# Grant Workspace

A tactical operations board for grant portfolio management. Grounds decisions in evidence. Dogfoods portfolio projects.

## Quick Start

```bash
npm start          # Dashboard at http://localhost:8080
node bin/verify.js # Workspace integrity check
node bin/workflow.js next-actions  # This week's tasks
```

## Portfolio (as of 2026-11-07)

| Projects (7) | Maturity | Key Focus |
|--------------|----------|-----------|
| computronium | active | Composable ML lab, physics-constrained substrates |
| notention9 | active | Local-first semantic network, Nostr/Mesh |
| opencode-spacegraph | active | Auditable AI agent infra + SpaceGraphJS |
| senars12 | active | Bounded cognitive runtime, epistemic firewall |
| spacegraphjs7 | prototype | Zoomable UI engine, vision auto-fix, a11y |
| sumonix | active | Semantic OS, SUMO ontology, policy engine |
| trikeshed | prototype | Causal analysis, Ouroboros history, Rete engine |

| Opportunities (10) | Status | Deadline | Amount |
|--------------------|--------|----------|--------|
| DOE SBIR Fall 2026 | drafting | Dec 16, 2026 | $200M |
| NGI Zero PET | discovered | Jan 1, 2027 | €50K |
| Mozilla MOSS | discovered | Jan 15, 2027 | $250K |
| Climate Change AI | discovered | Feb 1, 2027 | $150K |
| NSF CSSI | discovered | Feb 15, 2027 | $2M |
| NLnet PET 2027 | discovered | Mar 15, 2027 | €50K |
| Long-Term Future Fund | discovered | rolling | $1M |
| NSF America's Seed Fund | drafting | rolling | $250K |
| Open Philanthropy AI Safety | discovered | rolling | $5M |
| Sloan Foundation Software | discovered | rolling | $500K |

**Active edges**: 32 (all `drafting`)

## Commands

```bash
# Verification
node bin/verify.js

# Reports
node bin/report.js --by-project
node bin/report.js --by-opp
node bin/report.js --pipeline
node bin/report.js --heatmap
node bin/report.js --deadlines
node bin/report.js --stale

# Edge management
node bin/edge.js create <project> <opportunity> --from-template <funder>
node bin/edge.js show <edge-id>
node bin/edge.js update <edge-id> --progress submitted
node bin/edge.js promote <edge-id>
node bin/edge.js template <funder>

# Application support
node bin/checklist.js <edge-id>
node bin/checklist.js --template nlnet

# Workflow
node bin/workflow.js next-actions
node bin/workflow.js triage-stale
node bin/workflow.js deadline-check

# Dashboard
npm start
```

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

**Evidence classes**: `measured` > `observed` > `hypothesized` > `asserted`

## Templates

```
project_opportunity/_templates/
  nlnet-pet/      # Privacy-enhancing tech, Nostr/Mesh
  mozilla-moss/   # Local-first, privacy, community health
  nsf-sbir/       # Deep tech commercialization
```

Create new edge: `node bin/edge.js create <project> <opportunity> --from-template <funder>`

## Philosophy

- **Evidence over scores** — No arbitrary 0-1 numbers. Structured assessments with evidence class.
- **Funder-first** — Opportunity `funderProfile` drives checklists, matching, prioritization.
- **Explicit fit** — Edge `fitAnalysis` decomposes alignment into 6 dimensions with gaps/criteria.
- **Audit trail** — `submissionHistory` tracks every progress change.
- **Human decides** — Agent proposes, human disposes. No external communication without approval.
