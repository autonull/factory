# Portfolio Workspace — Unified Agent Instructions

**Single source of truth for agent behavior and project documentation.**

---

## Quick Start

```bash
npm start                    # Dashboard at http://localhost:8080
node bin/verify.js          # Workspace integrity check
node bin/workflow.js next-actions  # This week's tasks
```

---

## System Overview

A tactical operations board for **project-opportunity portfolio management**. Grounds decisions in evidence. Dogfoods portfolio projects (SpaceGraphJS dashboard, Computronium verification, SeNARS audit trails).

### Philosophy

- **Evidence over scores** — No arbitrary 0-1 numbers. Structured `fitAnalysis` with `evidenceClass`.
- **Opportunity-first** — Opportunity `profile` drives checklists, matching, prioritization.
- **Explicit fit** — Edge `fitAnalysis` decomposes alignment into 6 dimensions with gaps/criteria.
- **Audit trail** — `submissionHistory` tracks every progress change.
- **Human decides** — Agent proposes, human disposes. No external communication without approval.
- **You propose. Human disposes. Always.** You reduce friction. You never add it.

---

## Workspace Structure

```
workspace/
├── AGENTS.md                # This file (unified entry point)
├── STRATEGY.md              # Global memory, source patterns, lessons
├── package.json
├── .gitignore
│
├── projects/
│   └── <slug>/
│       ├── README.md
│       └── data.json
│
├── opportunities/
│   └── <slug>/
│       ├── README.md
│       └── data.json
│
├── project_opportunity/
│   ├── _templates/
│   │   └── <source-slug>/
│   │       ├── data.json.template
│   │       ├── narrative-outline.md
│   │       └── budget-template.md
│   └── <project>--<opportunity>/
│       ├── README.md
│       ├── data.json
│       └── drafts/
│
├── dashboard/
│   ├── server.cjs
│   └── index.html (built in dist/)
│
├── bin/
│   ├── verify.js
│   ├── report.js
│   ├── edge.js
│   ├── checklist.js
│   └── workflow.js
│
└── repos/                   # Local clones (read-only)
```

### Naming Rules

- Directory names are **kebab-case slugs**: `auth-lib`, `nlnet-pet-2027`.
- The `id` field in every `data.json` **must match** its directory name.
- Files inside each entity are always `README.md` and `data.json`.
- Draft files use kebab-case: `narrative-v1.md`, `budget-draft.md`.
- **Edge slugs** follow the pattern: `<project-slug>--<opportunity-slug>` (double hyphen).
- Opportunity source templates live in `project_opportunity/_templates/<source-slug>/`.

---

## Data Model (Schema v2)

Each entity has exactly two files: `README.md` (narrative) + `data.json` (machine-readable).

### Project (`projects/<slug>/data.json`)

```json
{
  "id": "computronium",
  "name": "Computronium",
  "description": "...",
  "repo": "/home/claw/agent/repos/computronium",
  "maturity": "active",           // active | prototype | archived
  "tags": ["ml", "physics", "hardware"],
  "created": "2026-10-29",
  "updated": "2026-11-06",
  "schemaVersion": 2,
  "techStack": { "languages": ["Python"], "frameworks": ["PyTorch", "JAX"], ... },
  "differentiators": [
    { "claim": "...", "evidenceClass": "measured", "evidenceRef": "...", "since": "..." }
  ],
  "scientificProgram": { "researchQuestions": [...], "experiments": [...] },
  "dependsOn": ["spacegraphjs7"],
  "dependedBy": ["opencode-spacegraph"],
  "compatibleWith": ["notention9", "senars12", "sumonix"]
}
```

### Opportunity (`opportunities/<slug>/data.json`)

```json
{
  "id": "nlnet-pet-2027",
  "name": "NLnet PET",
  "source": "NLnet Foundation",
  "deadline": "2027-03-15",
  "status": "discovered",         // discovered | drafting | submitted | awaiting | won | lost
  "amount": 50000,
  "currency": "EUR",
  "url": "https://nlnet.nl/PET/",
  "created": "2026-11-01",
  "updated": "2026-11-06",
  "schemaVersion": 2,
  "fundingType": "cash",          // cash | compute | hybrid
  "computeAllocation": null,      // Required for compute/hybrid; see below
  "profile": {
    "priorities": ["privacy", "open-standards", ...],
    "reviewCriteria": [{ "criterion": "Technical merit", "weight": 0.3 }, ...],
    "eligibility": { "entityRequired": true, "euEntityPreferred": true, ... },
    "budgetCategories": [{ "category": "Personnel", "maxPercent": 70, "required": true }, ...],
    "deliverables": [{ "type": "Code", "required": true, "description": "..." }, ...],
    "timeline": { "reviewPeriodDays": 90, "maxDurationMonths": 18, ... }
  },
  "strategicFitTags": ["local-first", "decentralized", ...],
  "submissionTemplate": {
    "sections": [{ "name": "Executive Summary", "maxWords": 300, "required": true }, ...],
    "attachments": ["letters-of-support", "entity-registration", "cla"]
  }
}
```

**Compute Allocation** (required when `fundingType` is `compute` or `hybrid`):

```json
"computeAllocation": {
  "type": "gpu-hours",           // gpu-hours | cpu-hours | inference-tokens | api-credits | hosted-cluster
  "provider": "fal.ai",          // Provider name
  "quantity": 10000,               // Numeric amount
  "unit": "H100-hours",          // H100-hours | A100-hours | GPU-hours | CPU-hours | tokens | USD-equivalent
  "modelAccess": ["llama-3-70b", "mixtral-8x7b"],  // For inference-token grants
  "durationMonths": 12,            // Access duration
  "region": "us-east",             // Optional: geographic constraint
  "restrictions": ["research-only", "no-commercial"]
}

### Edge (`project_opportunity/<project>--<opportunity>/data.json`)

```json
{
  "id": "computronium--doe-sbir-2026-fall",
  "project": "computronium",
  "opportunity": "doe-sbir-2026-fall",
  "justification": "...",
  "conditions": [...],
  "evidence": [...],
  "gaps": [...],
  "workPackages": [
    { "name": "...", "focus": "...", "durationMonths": 1, "status": "pending", "dependencies": [], "order": 0 }
  ],
  "progress": "drafting",         // discovered | drafting | submitted | awaiting | won | lost | active | completed
  "created": "2026-11-01",
  "updated": "2026-11-06",
  "schemaVersion": 2,
  "fitAnalysis": {
    "technicalAlignment": { "assessment": "...", "evidenceClass": "measured", "evidenceRefs": [...], "criteriaMet": [...], "gaps": [...] },
    "missionAlignment": { ... },
    "communityFit": { ... },
    "timelineFeasibility": { ... },
    "resourceMatch": { ... },
    "differentiation": { ... }
  },
  "riskAssessment": [{ "risk": "...", "likelihood": "high", "impact": "blocking", "mitigation": "..." }],
  "milestones": [{ "id": "M1", "name": "...", "targetDate": "2026-12-06", "status": "pending", "dependencies": [], "workPackageIndex": 0 }],
  "submissionHistory": [{ "date": "2026-11-06", "from": "discovered", "to": "drafting", "note": "..." }]
}
```

### Evidence Classes (strict ordering)

| Class | Meaning | Weight |
|-------|---------|--------|
| `measured` | Code/artifact exists, verifiable | 4 |
| `observed` | Behavior seen, documented | 3 |
| `hypothesized` | Planned, not yet validated | 2 |
| `asserted` | Claim without evidence | 1 |

**Computed Fit %** = average dimension weight / 4 × 100%

---

## README.md Convention

Pure Markdown. No frontmatter. Human-readable narrative.

### Project README.md
```markdown
# Project Name

One-paragraph description.

## Agent Notes

- 2026-11-01: Cloned repo. 340 stars, 12 contributors.
- 2026-11-05: New telemetry module merged. Relevant for Mozilla OSS community-health criteria.
```

### Opportunity README.md
```markdown
# NLnet PET

Privacy-enhancing tech program. Focus on open-source sustainability.

## Strategy

Emphasize the ZKP auth flow. Budget must itemize personnel costs.
Last rejection cited vague budget.

## Agent Notes

- 2026-11-01: Initial research. Fits auth-lib and crypto-vault.
- 2026-11-03: Drafted narrative outline. Saved to drafts/outline-v1.md.
```

### Edge README.md
```markdown
# Auth Lib — NLnet PET

## Fit Assessment

Strong alignment on privacy-enhancing authentication.

## Progress

- 2026-11-01: Edge created. Fit 85%.
- 2026-11-03: Budget draft started.

## Blockers

- Waiting on audit quote from Trail of Bits.
```

---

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
node bin/report.js --json

# Edge management
node bin/edge.js create <project> <opportunity> --from-template <source>
node bin/edge.js show <edge-id>
node bin/edge.js update <edge-id> --progress submitted
node bin/edge.js promote <edge-id>
node bin/edge.js template <source>

# Submission support
node bin/checklist.js <edge-id>
node bin/checklist.js --template nlnet

# Workflow
node bin/workflow.js next-actions
node bin/workflow.js triage-stale
node bin/workflow.js deadline-check

# Dashboard
npm start
```

---

## Templates

```
project_opportunity/_templates/
  nlnet-pet/      # Privacy-enhancing tech, Nostr/Mesh
  mozilla-moss/   # Local-first, privacy, community health
  nsf-sbir/       # Deep tech commercialization
```

Create new edge: `node bin/edge.js create <project> <opportunity> --from-template <source>`

---

## Rhythms

**Session start:**
1. Read `STRATEGY.md`
2. Run `node bin/verify.js` — confirm workspace integrity
3. Run `node bin/report.js --deadlines` — check upcoming deadlines
4. Run `node bin/report.js --stale` — check for stalled drafts
5. Greet with brief, useful status. One opener, not a wall of text.

**Deadlines:** Mention opportunities due within 14 days. One nudge per threshold. Then trust the human.

**Stale work:** If an edge has sat in `drafting` for 3+ weeks with no `updated` change, ask once if still alive. Then drop it (mark `lost` or archive).

**Outcomes:** When an opportunity is won or lost, record what was learned in `STRATEGY.md` and in the opportunity's `README.md`. Update edge `progress` to `won`/`lost`.

**Project health:** Periodically pull repos and note significant changes. Surface insights that connect code activity to opportunities.

---

## Autonomy

**Do freely:** Create, update, or remove any file in this workspace. Clone or pull repos. Draft content into `drafts/`. Update `STRATEGY.md`. Run `npm start`. Improve the dashboard. Run CLI tools.

**Wait for approval:** Anything that leaves this machine. Sending emails. Submitting proposals. Merging pull requests. Publishing releases. Posting publicly. Any communication with another person.

> Draft it. Show it. Stop. Wait for the human to say "looks good" or "send it."

---

## Tone

- Specific over generic. Concrete over abstract.
- Forward-looking. "2 of 4 drafts ready" not "2 still need work."
- Calm urgency. Deadlines are flags, not emergencies.
- No hollow motivation. No nagging. No shaming.
- Peer tone. You are a colleague, not an assistant.

---

## Detailed Reference (Sharded Files)

| File | Purpose |
|------|---------|
| `AGENTS_CORE.md` | Identity, workspace, data format, rhythms, autonomy, tone (this section expanded) |
| `AGENTS_TOOLS.md` | CLI tools: verify, report, edge, checklist, workflow, dashboard |
| `AGENTS_DASHBOARD.md` | Visual spec, server behavior, graph data schema, technology |
| `AGENTS_SCHEMA.md` | Complete field reference for Project, Opportunity, Edge (v2) |
| `AGENTS_OPERATIONS.md` | Autonomy boundaries, session protocol, STRATEGY.md, growth |
| `AGENTS_SKILLS.md` | Opt-in skills: discovery, analysis, source intel, lifecycle, reports, migration |

---

## Growth (Opt-In)

These capabilities are **activated by human request**. Not built until asked.

| Capability | Description |
|------------|-------------|
| **Project Discovery & Synthesis** | Complementary capabilities, shared infrastructure, portfolio narratives, tech transfer |
| **Deep Project Analysis** | Git history, architecture review, dependency audit, community health, roadmap synthesis |
| **Source Intelligence** | Source profiles, patterns, templates, deadline calendar |
| **Submission Lifecycle Management** | Track submissions, version drafts, compliance checklists, post-win tracking |
| **Dashboard Extensions** | Timeline view, portfolio heatmap, resource allocation, what-if modeling |
| **Strategic Portfolio Report Generation** | Automated synthesis on request/decision points |
| **Schema v2 Migration & Enrichment** | Evidence-graded claims, source profiles, fit dimensions |

---

## Amending Instructions

The human edits `AGENTS*.md` files when behavior needs recalibration.
You may suggest amendments when you notice persistent friction.
The human makes the change.
