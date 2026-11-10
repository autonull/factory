# Schema v2 Reference

Complete field reference for all three entity types.

---

## Project (`projects/<slug>/data.json`)

### Required
| Field | Type | Values |
|-------|------|--------|
| `id` | string | kebab-case, matches directory |
| `name` | string | Display name |
| `description` | string | One-paragraph summary |
| `repo` | string | Local path to repo clone |
| `maturity` | enum | `active` \| `prototype` \| `archived` |
| `tags` | string[] | Lowercase, descriptive |
| `created` | date | YYYY-MM-DD |
| `updated` | date | YYYY-MM-DD (update on every change) |

### Optional — Schema Version
| Field | Type | Note |
|-------|------|------|
| `schemaVersion` | integer | `2` if v2 fields present |

### Optional — Technical Stack
```json
"techStack": {
  "languages": ["Python", "TypeScript"],
  "frameworks": ["PyTorch", "JAX", "uv", "pnpm"],
  "runtime": { "python": "3.14", "node": "22", "bun": "1.1" },
  "deployment": ["local", "docker", "hpc"],
  "build": ["uv", "pytest", "ruff", "mypy"],
  "dependencies": { "core": [], "optional": [], "dev": [] }
}
```

### Optional — Differentiators (Evidence-Graded)
```json
"differentiators": [
  {
    "claim": "6-axis composable ontology...",
    "evidenceClass": "measured",           // measured | observed | hypothesized | asserted
    "evidenceRef": "experiment/kernel.py:ExperimentKernel, verification/taxonomy.py",
    "since": "2026-10-29"
  }
]
```

### Optional — Scientific Program
```json
"scientificProgram": {
  "researchQuestions": [
    { "id": "RQ1", "hypothesis": "...", "status": "designed", "experiments": ["E1"] }
  ],
  "experiments": [
    { "id": "E1", "focus": "...", "evidenceClass": "measured", "timeline": "8 weeks", "status": "pending", "blockers": [...] }
  ],
  "optimizationSurfaces": [
    { "id": "S-UI", "params": ["autoFocus"], "delivery": "ParamPatch", "evalHarness": "browser", "blastRadius": "..." }
  ],
  "evidencePolicy": "measured > observed > hypothesized > asserted"
}
```

### Optional — Dependency Graph
| Field | Type | Description |
|-------|------|-------------|
| `dependsOn` | string[] | Project IDs this project uses |
| `dependedBy` | string[] | Project IDs using this project |
| `compatibleWith` | string[] | Potential integration targets |

---

## Opportunity (`opportunities/<slug>/data.json`)

### Required
| Field | Type | Values |
|-------|------|--------|
| `id` | string | kebab-case, matches directory |
| `name` | string | Display name |
| `source` | string | Source organization name |
| `deadline` | date \| "rolling" | YYYY-MM-DD or "rolling" |
| `status` | enum | `discovered` \| `drafting` \| `submitted` \| `awaiting` \| `won` \| `lost` |
| `amount` | number | Total award/contract amount (cash value; for pure compute grants, use estimated USD value) |
| `currency` | string | `USD` \| `EUR` \| etc. |
| `url` | string | Opportunity URL |
| `created` | date | YYYY-MM-DD |
| `updated` | date | YYYY-MM-DD (update on every change) |

### Optional — Funding Type & Compute Allocation
| Field | Type | Values |
|-------|------|--------|
| `fundingType` | enum | `cash` \| `compute` \| `hybrid` (default: `cash`) |
| `computeAllocation` | object | Required when `fundingType` is `compute` or `hybrid`; see Compute Allocation schema below |

### Optional — Schema Version
| Field | Type | Note |
|-------|------|------|
| `schemaVersion` | integer | `2` if v2 fields present |

### Optional — Profile
```json
"profile": {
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
    { "category": "Subcontracting", "maxPercent": 30 },
    { "category": "Compute (GPU/CPU)", "maxPercent": 100, "required": false },
    { "category": "Inference/API Credits", "maxPercent": 100, "required": false }
  ],
  "deliverables": [
    { "type": "Code", "required": true, "description": "Open source, MIT/BSD/Apache" },
    { "type": "Documentation", "required": true },
    { "type": "Standards proposal", "required": false, "description": "NIP, IETF draft" },
    { "type": "Final report", "required": true },
    { "type": "Model artifacts", "required": false, "description": "Trained models, weights, checkpoints" },
    { "type": "Compute utilization report", "required": false, "description": "GPU hours used, tokens consumed, cost equivalence" }
  ],
  "timeline": {
    "reviewPeriodDays": 90,
    "contractToStartDays": 30,
    "reportingCadence": "quarterly",
    "maxDurationMonths": 18
  }
}
```

### Optional — Strategic Fit Tags
| Field | Type | Purpose |
|-------|------|---------|
| `strategicFitTags` | string[] | Matching tags for automated/project-assisted matching |

### Compute Allocation Schema (when `fundingType` is `compute` or `hybrid`)
```json
"computeAllocation": {
  "type": "gpu-hours",                    // gpu-hours | cpu-hours | inference-tokens | api-credits | hosted-cluster
  "provider": "fal.ai",                   // Provider name (fal, huggingface, inference.net, openmined, swiss-ai, etc.)
  "quantity": 10000,                        // Numeric amount
  "unit": "H100-hours",                   // H100-hours | A100-hours | GPU-hours | CPU-hours | tokens | USD-equivalent
  "modelAccess": ["llama-3-70b", "mixtral-8x7b"],  // For inference-token grants: list of models
  "durationMonths": 12,                     // Access duration
  "region": "us-east",                      // Optional: geographic constraint (eu, us, global)
  "restrictions": ["research-only", "no-commercial"]  // Usage restrictions
}
```

**Compute Allocation Type Values:**
| Type | Description | Typical Unit |
|------|-------------|--------------|
| `gpu-hours` | Raw GPU compute time | `H100-hours`, `A100-hours`, `GPU-hours` |
| `cpu-hours` | CPU compute time | `CPU-hours` |
| `inference-tokens` | LLM inference token allocation | `tokens` (input+output) |
| `api-credits` | Platform API credits (USD-equivalent) | `USD-equivalent` |
| `hosted-cluster` | Managed cluster access (K8s, Slurm) | `GPU-hours`, `node-months` |

### Optional — Submission Template
```json
"submissionTemplate": {
  "sections": [
    { "name": "Executive Summary", "maxWords": 300, "required": true },
    { "name": "Technical Description", "maxWords": 2000, "required": true },
    { "name": "Standards Contribution", "maxWords": 1000, "required": true },
    { "name": "Work Plan", "maxWords": 1500, "required": true },
    { "name": "Budget", "format": "itemized-personnel", "required": true },
    { "name": "Sustainability Plan", "maxWords": 1000, "required": true },
    { "name": "Team CVs", "required": true },
    { "name": "GDPR Compliance", "required": true },
    { "name": "Compute Plan", "maxWords": 1000, "required": false, "description": "Required for compute/hybrid grants: GPU needs, model access, utilization strategy" },
    { "name": "Data & Model Governance", "maxWords": 1000, "required": false, "description": "Required for compute grants: data privacy, model licensing, output ownership" }
  ],
  "attachments": ["letters-of-support", "entity-registration", "cla", "compute-quote", "data-license"]
}
```

---

## Edge (`project_opportunity/<project>--<opportunity>/data.json`)

### Required
| Field | Type | Values |
|-------|------|--------|
| `id` | string | `<project>--<opportunity>`, matches directory |
| `project` | string | Project slug |
| `opportunity` | string | Opportunity slug |
| `justification` | string | Why this project fits this opportunity |
| `conditions` | string[] | Source/process requirements |
| `evidence` | string[] | Supporting evidence |
| `gaps` | string[] | Known gaps to address |
| `workPackages` | object[] | See below |
| `progress` | enum | `discovered` \| `drafting` \| `submitted` \| `awaiting` \| `won` \| `lost` \| `active` \| `completed` |
| `created` | date | YYYY-MM-DD |
| `updated` | date | YYYY-MM-DD (update on every change) |

### Work Package
```json
{
  "name": "Phase I proposal",
  "focus": "Feasibility: energy-constrained ML search...",
  "durationMonths": 1,
  "status": "pending",           // pending | in-progress | review | done | blocked
  "dependencies": [],
  "order": 0,
  "evidenceClass": "hypothesized" // for deliverable completion claims
}
```

### Optional — Schema Version
| Field | Type | Note |
|-------|------|------|
| `schemaVersion` | integer | `2` if v2 fields present |

### Optional — Fit Analysis (6 Dimensions, All Optional)
```json
"fitAnalysis": {
  "technicalAlignment": {
    "assessment": "Strong alignment: Computronium's 6-axis ontology...",
    "evidenceClass": "measured",
    "evidenceRefs": ["computronium/ontology/axes.py", "DOE SBIR topic 26a"],
    "criteriaMet": ["physics-constrained ML", "substrate-aware search", "reproducible feasibility demo"],
    "gaps": ["No DOE/energy-domain track record", "Physical hardware validation not done"]
  },
  "missionAlignment": { ... },
  "communityFit": { ... },
  "timelineFeasibility": { ... },
  "resourceMatch": { ... },
  "differentiation": { ... }
}
```

Each dimension has:
| Field | Type | Required |
|-------|------|----------|
| `assessment` | string | Yes |
| `evidenceClass` | enum | Yes (`measured`\|`observed`\|`hypothesized`\|`asserted`) |
| `evidenceRefs` | string[] | Yes |
| `criteriaMet` | string[] | Yes |
| `gaps` | string[] | Yes |

### Optional — Risk Assessment
```json
"riskAssessment": [
  { "risk": "Requires US small business entity", "likelihood": "high", "impact": "blocking", "mitigation": "Identify/create entity now; partner with national lab" }
]
```

| Field | Type | Values |
|-------|------|--------|
| `risk` | string | Description |
| `likelihood` | enum | `low` \| `medium` \| `high` |
| `impact` | enum | `low` \| `medium` \| `high` \| `blocking` |
| `mitigation` | string | Action to reduce risk |

### Optional — Milestones
```json
"milestones": [
  { "id": "M1", "name": "Phase I proposal", "targetDate": "2026-12-06", "status": "pending", "dependencies": [], "workPackageIndex": 0 }
]
```

| Field | Type | Required |
|-------|------|----------|
| `id` | string | Yes |
| `name` | string | Yes |
| `targetDate` | date | Yes (YYYY-MM-DD) |
| `status` | enum | Yes (`pending`\|`in-progress`\|`done`\|`blocked`) |
| `dependencies` | string[] | No (milestone IDs) |
| `workPackageIndex` | integer | No (index into workPackages) |

### Optional — Submission History
```json
"submissionHistory": [
  { "date": "2026-11-06", "from": "discovered", "to": "drafting", "note": "Progress updated to drafting" }
]
```

| Field | Type | Required |
|-------|------|----------|
| `date` | date | Yes |
| `from` | enum | Yes (progress value) |
| `to` | enum | Yes (progress value) |
| `note` | string | Yes |

---

## Evidence Class Weights (for Computed Fit %)

| Class | Weight | Description |
|-------|--------|-------------|
| `measured` | 4 | Code/artifact exists, verifiable |
| `observed` | 3 | Behavior seen, documented |
| `hypothesized` | 2 | Planned, not yet validated |
| `asserted` | 1 | Claim without evidence |

**Computed Fit %** = average dimension weight / 4 × 100%

Only dimensions with an `evidenceClass` are counted. Missing dimensions excluded from average.
