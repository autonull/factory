# Schema Overhaul Proposal — 2026-11-06

## Design Principles

1. **Minimal required fields** — Current required fields stay required; all new fields optional
2. **Evidence-graded claims** — Every architectural differentiator tagged with evidence class (`measured|observed|hypothesized|asserted`)
3. **Funder-first opportunity modeling** — Opportunities carry structured funder profiles, not just metadata
4. **Edge as fit analysis** — Edges decompose fit into dimensions with risk assessment
5. **Iterative completion** — Schema is a superset; projects fill what they can, when they can
6. **Machine-readable + human-writable** — JSON with clear conventions, no comments needed

---

## 1. Project Schema (`projects/<slug>/data.json`)

### Required (unchanged)
```json
{
  "id": "computronium",
  "name": "Computronium",
  "description": "One-paragraph summary for listings",
  "repo": "/home/claw/agent/repos/computronium",
  "maturity": "active",           // active | prototype | archived
  "tags": ["ml", "neuroscience"],
  "created": "2026-10-29",
  "updated": "2026-11-06"
}
```

### Optional — Technical Stack
```json
"techStack": {
  "languages": ["Python", "TypeScript", "Rust"],
  "frameworks": ["PyTorch", "JAX", "uv", "pnpm"],
  "runtime": { "python": "3.14", "node": "22", "bun": "1.1" },
  "deployment": ["local", "docker", "hpc", "edge"],
  "build": ["uv", "pytest", "ruff", "mypy"],
  "dependencies": { "core": [], "optional": [], "dev": [] }
}
```

### Optional — Architectural Differentiators (evidence-graded)
```json
"differentiators": [
  {
    "claim": "6-axis composable ontology (Substrate×Geometry×StateDyn×Plasticity×Credit×Update)",
    "evidenceClass": "measured",           // measured | observed | hypothesized | asserted
    "evidenceRef": "experiment/kernel.py:ExperimentKernel, verification/taxonomy.py:VerificationLevel",
    "since": "2026-10-29"
  },
  {
    "claim": "5-level verification taxonomy (L1 analytical → L5 empirical) with CI enforcement",
    "evidenceClass": "measured",
    "evidenceRef": "verification/taxonomy.py, ci/verify.yml",
    "since": "2026-10-29"
  },
  {
    "claim": "CPU-first UX with worker-level CUDA disable and pre-import CUDA disable",
    "evidenceClass": "measured",
    "evidenceRef": "experiment/kernel.py:55-70, ci/cpu-first.yml",
    "since": "2026-11-02"
  }
]
```





### Optional — Scientific Program
```json
"scientificProgram": {
  "researchQuestions": [
    { "id": "RQ1", "hypothesis": "...", "status": "designed", "experiments": ["E1", "E2"] }
  ],
  "experiments": [
    { "id": "E1", "focus": "...", "evidenceClass": "measured", "timeline": "2 days", "status": "pending" }
  ],
  "optimizationSurfaces": [
    { "id": "S-UI", "params": ["autoFocus", "placeholder"], "delivery": "ParamPatch", "evalHarness": "browser" }
  ],
  "evidencePolicy": "measured > observed > hypothesized > asserted"
}
```



### Optional — Dependency Graph
```json
"dependsOn": ["spacegraphjs7"],             // project IDs this project uses
"dependedBy": ["opencode-spacegraph"],      // project IDs using this project
"compatibleWith": ["notention9", "senars12"] // potential integration targets
```

---

## 2. Opportunity Schema (`opportunities/<slug>/data.json`)

### Required (unchanged)
```json
{
  "id": "nlnet-pet-2027",
  "name": "NLnet PET (Privacy Enhancing Technologies)",
  "funder": "NLnet Foundation",
  "deadline": "2027-03-15",
  "status": "discovered",
  "amount": 50000,
  "currency": "EUR",
  "url": "https://nlnet.nl/PET/",
  "created": "2026-11-01",
  "updated": "2026-11-02"
}
```

### Optional — Funder Profile
```json
"funderProfile": {
  "id": "nlnet",
  "name": "NLnet Foundation",
  "priorities": ["privacy", "open-standards", "decentralized-infrastructure", "internet-architecture"],
  "reviewCriteria": [
    { "criterion": "Technical merit", "weight": 0.3 },
    { "criterion": "Standards contribution", "weight": 0.25 },
    { "criterion": "Community impact", "weight": 0.2 },
    { "criterion": "Sustainability", "weight": 0.15 },
    { "criterion": "Team capability", "weight": 0.1 }
  ],
  "eligibility": {
    "entityRequired": true,
    "euEntityPreferred": true,
    "individualsAllowed": false,
    "countries": ["EU", "global"],
    "licenseRequirement": "OSI-approved"
  },
  "budgetCategories": [
    { "category": "Personnel", "maxPercent": 70, "required": true },
    { "category": "Travel", "maxPercent": 10 },
    { "category": "Equipment", "maxPercent": 15 },
    { "category": "Subcontracting", "maxPercent": 30 }
  ],
  "deliverables": [
    { "type": "Code", "required": true, "description": "Open source, MIT/BSD/Apache" },
    { "type": "Documentation", "required": true },
    { "type": "Standards proposal", "required": false, "description": "NIP, IETF draft" },
    { "type": "Final report", "required": true }
  ],
  "timeline": {
    "reviewPeriodDays": 90,
    "contractToStartDays": 30,
    "reportingCadence": "quarterly",
    "maxDurationMonths": 18
  }
}
```

### Optional — Strategic Fit Tags (for matching)
```json
"strategicFitTags": [
  "local-first",
  "decentralized",
  "encrypted-communication",
  "user-sovereignty",
  "open-protocols",
  "mesh-networking",
  "privacy-by-default",
  "standards-track"
]
```



### Optional — Application Checklist Template
```json
"applicationTemplate": {
  "sections": [
    { "name": "Executive Summary", "maxWords": 300, "required": true },
    { "name": "Technical Description", "maxWords": 2000, "required": true },
    { "name": "Standards Contribution", "maxWords": 1000, "required": true },
    { "name": "Work Plan", "maxWords": 1500, "required": true },
    { "name": "Budget", "format": "itemized-personnel", "required": true },
    { "name": "Sustainability Plan", "maxWords": 1000, "required": true },
    { "name": "Team CVs", "required": true },
    { "name": "GDPR Compliance", "required": true }
  ],
  "attachments": ["letters-of-support", "entity-registration", "cla"]
}
```

---

## 3. Edge Schema (`project_opportunity/<slug>/data.json`)

### Required (unchanged)
```json
{
  "id": "computronium--doe-sbir-2026-fall",
  "project": "computronium",
  "opportunity": "doe-sbir-2026-fall",
  "strength": 0.90,
  "justification": "...",
  "conditions": [...],
  "evidence": [...],
  "gaps": [...],
  "workPackages": [...],
  "progress": "drafting",              // discovered | drafting | submitted | awaiting | awarded | rejected | active | completed
  "created": "2026-11-01",
  "updated": "2026-11-06"
}
```

### Optional — Fit Dimensions (decomposed scoring)
```json
"fitDimensions": {
  "technical": { "score": 0.95, "notes": "Physics-constrained ML directly matches DOE topics" },
  "strategic": { "score": 0.85, "notes": "Energy-aware substrate search = DOE priority" },
  "team": { "score": 0.60, "notes": "No national lab partner yet; need small business entity" },
  "timeline": { "score": 0.70, "notes": "40 days to deadline; framework ready but budget needs detail" },
  "budget": { "score": 0.50, "notes": "Last rejection cited vague budget; must itemize" },
  "compliance": { "score": 0.80, "notes": "MIT license, US entity needed, export control review" }
}
```

### Optional — Risk Assessment
```json
"riskAssessment": [
  { "risk": "Requires US small business entity", "likelihood": "high", "impact": "blocking", "mitigation": "Identify/create entity now; partner with national lab" },
  { "risk": "Vague budget caused last rejection", "likelihood": "high", "impact": "high", "mitigation": "Itemize personnel, equipment, travel, subcontracts per DOE format" },
  { "risk": "No climate-domain results published", "likelihood": "medium", "impact": "medium", "mitigation": "Recruit climate collaborator; run grid/renewables benchmark" }
]
```

### Optional — Work Package Tracking
```json
"workPackages": [
  {
    "name": "DOE SBIR Application",
    "focus": "Technical volume + budget + commercialization plan",
    "durationMonths": 1,
    "status": "in-progress",              // pending | in-progress | review | done | blocked
    "owner": "@maintainer",
    "dependencies": ["national-lab-partner", "entity-formation"],
    "deliverables": ["technical-volume.pdf", "budget.xlsx", "commercialization-plan.pdf"],
    "evidenceClass": "asserted"           // claimed completion evidence class
  }
]
```

### Optional — Milestone Tracking
```json
"milestones": [
  { "name": "Entity formed / partner secured", "due": "2026-11-15", "status": "pending" },
  { "name": "Technical volume draft", "due": "2026-11-30", "status": "in-progress" },
  { "name": "Budget finalized", "due": "2026-12-05", "status": "pending" },
  { "name": "Internal review", "due": "2026-12-10", "status": "pending" },
  { "name": "Submit via ConnectWerx", "due": "2026-12-16", "status": "pending" }
]
```

### Optional — Submission History
```json
"submissionHistory": [
  { "date": "2026-06-15", "outcome": "rejected", "feedback": "Budget not itemized; no national lab partner", "version": "v1" }
]
```

---

## 4. Migration Strategy

### Phase 1: Schema Definition (this proposal)
- Define full schema in `SCHEMA.md`
- No code changes yet

### Phase 2: Tooling Updates
- `verify.js` — validate optional fields if present; don't require them
- `edge.js` — add `--fit-dimensions`, `--risk`, `--milestones` flags
- `report.js` — add `--fit-breakdown`, `--risk-summary`, `--readiness` views
- `checklist.js` — generate from opportunity `applicationTemplate`

### Phase 3: Iterative Population
- Start with flagship projects (Computronium, Notention, SeNARS, Sumonix)
- Add `techStack`, `differentiators` first (highest ROI for matching)
- Add `scientificProgram` for Notention, Computronium
- Add `funderProfile` for top 5 opportunities (DOE, NLnet, Mozilla, NSF, Open Phil)
- Add `fitDimensions` + `riskAssessment` for active edges

### Phase 4: Advanced Views
- Dashboard: show differentiators with evidence class badges
- Dashboard: edge fit radar charts (technical/strategic/team/timeline/budget/compliance)
- Automated matching: `node bin/match.js --project computronium --top 5`

---

## 5. Backward Compatibility

- All current required fields remain required
- All new fields are optional
- `verify.js` passes if optional fields absent; validates structure if present
- Existing edges/projects/opportunities remain valid
- Migration is **additive only** — no breaking changes

---

## 6. Example: Computronium (Fully Populated)

See `projects/computronium/data.json.example`

---

## 7. Decisions Made

1. **Evidence class enum** — **Adopt universally**. `measured|observed|hypothesized|asserted` (from Notention's TODO.science.md) used across all `differentiators`, `experiments`, `workPackages`, and `evidenceRef` fields. Provides consistent rigor grading.

2. **Fit dimension weights** — **Keep manual `strength`** as the authoritative score, but *require* `fitDimensions` decomposition when present. The six dimensions (technical, strategic, team, timeline, budget, compliance) provide rationale; `strength` remains the single number for dashboard edge width. Weights are implicit in the human judgment of `strength`.

3. **Funder profile location** — **Embedded in opportunity `data.json`** (as shown in examples). Self-contained opportunity file enables single-file review and checklist generation.

4. **Schema versioning** — **Add `"schemaVersion": 2`** to all `data.json` files (projects, opportunities, edges). Enables future migrations and tooling to detect schema level.

5. **Validation strictness** — **Silent**. `verify.js` validates structure if optional fields are present; no warnings for missing optional fields.

---

**Status**: Schema v2 approved. Ready for tooling updates.