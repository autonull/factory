# Portfolio Report — Projects, Opportunities, and Edges

**Generated:** 2026-11-19  
**Workspace:** `/home/claw/agent`  
**Schema Version:** v2 (evidence-graded, fit-analysis enabled)

---

## Executive Summary

| Entity Type | Count | Active/Drafting | Notes |
|-------------|-------|-----------------|-------|
| Projects | 7 | 5 active, 2 prototype | Spans ML/physics, semantic web, AI agents, cognitive systems, spatial UI, NixOS, Kotlin |
| Opportunities | 24 | 22 discovered, 2 drafting | Deadlines: DOE SBIR (2026-12-16), AI Grant (2027-01-15), MOSS (2027-01-15), NLnet PET (2027-03-15) |
| Edges (Project↔Opportunity) | 40 | 2 drafting, 38 discovered | 7 projects × 24 opportunities = 168 theoretical; 40 mapped (24% coverage) |

**Total Award Value (all opportunities):** ~$210M+ USD equivalent  
**Near-term deadlines (≤30 days):** DOE SBIR Fall 2026 — **Dec 16, 2026 (27 days)**

---

## 1. Projects

### 1.1 Computronium (`active`)
**Path:** `projects/computronium/` | **Repo:** `/home/claw/agent/repos/computronium`  
**Description:** Composable laboratory for learning mechanisms — experimental protocol for discovering which combinations of dynamics, substrate, state dynamics, plasticity, credit assignment, and parameter update offer measurable benefits under physical constraints.

**Tech Stack:** Python 3.14, PyTorch, JAX, uv, Optuna | Docker, HPC deployment  
**Key Differentiators (18 claims, evidence-graded):**
- `measured` (15): 6-axis composable ontology, 11-stage experiment kernel, 5-level verification taxonomy (CI-enforced), CPU-first UX, substrate models (digital/memristive/neuromorphic/photonic/quantum), monitoring alerts, validation generation, wave experiments, gate calibration, handover guide, compatibility matrices, RL/Graph trainers, unified engine, vision support, PHASE 3 baselines
- `asserted` (1): Zero climate-domain results published (needs domain collaboration)
- `hypothesized` (2): Experiment consolidation, chunked compiled settle

**Scientific Program:** 2 Research Questions, 3 Experiments (E1: grid stability, E2: renewable forecasting, E3: full Pareto sweep) — all `pending`, blocked on collaborators/HPC.

**Dependencies:** `dependsOn: [spacegraphjs7]`, `dependedBy: [opencode-spacegraph]`, `compatibleWith: [notention9, senars12, sumonix]`

---

### 1.2 Notention9 (`active`)
**Path:** `projects/notention9/` | **Repo:** `/home/claw/agent/repos/notention9`  
**Description:** Decentralized semantic matching network for free-form notes with structured intent — local-first, Nostr-mesh transport, everything is a note (memory, query, automation).

**Tech Stack:** TypeScript, React, PWA, pnpm, Vite | Node 22, Bun 1.1 | Browser extension, PWA deployment  
**Key Differentiators (28 claims, evidence-graded):**
- `measured` (24): Local-first PWA, Nostr transport (NIP-44), semantic matching, multi-agent simulator, scientific program (11 RQs, 17 experiments, 3 optimization surfaces), full browser support (SQLite/OPFS), E2 harness, ontology audit/patch, prompt variants, browser polyfills, NoteDocument schema, Chip UX, Tiptap 3.x decision, P2 runtime fixes, E2.6 A/B results, degraded badge, offline eval, ontology audit CLI, verify gates passing
- `asserted` (2): CRDT sync incomplete, libp2p/HTTP not implemented
- `observed` (1): Full browser support also listed as observed

**Scientific Program:** 11 RQs (RQ1–RQ11), 12 Experiments (E1–E12), 3 Optimization Surfaces (S-UI, S-ONT, S-PROMPT). Evidence policy: `measured > observed > hypothesized > asserted`.

**Dependencies:** `compatibleWith: [computronium, spacegraphjs7, senars12, sumonix, trikeshed]`

---

### 1.3 OpenCode-SpaceGraph (`active`)
**Path:** `projects/opencode-spacegraph/` | **Repo:** `/home/claw/agent/repos/opencode_spacegraph`  
**Description:** SpaceGraphJS-integrated fork of OpenCode — AI coding agent where every session becomes a navigable graph with semantic zoom, 5 investigative selectors, hybrid transcript+graph UX.

**Tech Stack:** TypeScript, Bun, SpaceGraphJS | CONTRACT_VERSION=3, 123 unit tests, 3 renderer backends  
**Key Differentiators (9 claims):**
- `measured` (7): SpaceGraphJS integration (CONTRACT_VERSION=3), dual agents (build/plan + general), `pnpm core:no-lm` guard, event-sourced session model, pure graph model (123 tests), deterministic layout + turn-map + permalinks, contract version negotiation removed
- `hypothesized` (1): Scientific hypothesis with stop rule (graph vs transcript on 5 tasks)
- `asserted` (1): Upstream contribution ladder (4 rungs, blocker: npm publish)

**Dependencies:** `dependsOn: [spacegraphjs7]`, `compatibleWith: [senars12, notention9, sumonix]`

---

### 1.4 SeNARS12 (`active`)
**Path:** `projects/senars12/` | **Repo:** `/home/claw/agent/repos/senars12`  
**Description:** Auditable cognitive runtime uniting System 1 (LLM proposers + Judgment Manifold) with System 2 (NAL exact symbolic reasoning via MeTTa) under strict governance.

**Tech Stack:** TypeScript, Rust, MeTTa | Node 22, Deno 2.0 | Local, Docker, WASM  
**Key Differentiators (10 claims):**
- `measured` (7): Epistemic firewall (type-level Beliefs vs Goals), S1+S2 architecture, AIKR budget gate (4 dims), event-sourced provenance (DerivationRecorder), standalone verification (CI drift test), autonomy modes (5 levels), EventLogPersistence→LogStoreGateEventLedger migration
- `asserted` (2): MeTTa subprocess integration (verification gap), no peer-reviewed paper/red-team/scaling demos
- `observed` (1): Recent planning commits

**Dependencies:** `compatibleWith: [computronium, opencode-spacegraph, spacegraphjs7, sumonix]`

---

### 1.5 SpaceGraphJS7 (`prototype`)
**Path:** `projects/spacegraphjs7/` | **Repo:** `/home/claw/agent/repos/spacegraphjs7`  
**Description:** Zoomable UI engine for spatial software where every graph node verifies its own visual quality — self-diagnosing contrast, overlap, hierarchy, ergonomics.

**Tech Stack:** TypeScript, WebGL, Vite, pnpm | 6 published packages, CONTRACT_VERSION=3  
**Key Differentiators (14 claims, all `measured`):** Framework-agnostic renderer contract (6 packages), 11 layout strategies, vision system (heuristic+ONNX, `sg fix`), accessibility (DOM mirror, roving tabindex), 3 renderer backends, performance (160ms/5K nodes), mouse interaction contract, ModelAdapter refactor, camera-facing depth, hierarchy fix, reducedMotion zero duration, safety fallback, permalink/deep-link (P1.1), facets core (P1.2).

**Dependencies:** `dependedBy: [computronium, opencode-spacegraph]`, `compatibleWith: [notention9, senars12, trikeshed]`

---

### 1.6 Sumonix (`active`)
**Path:** `projects/sumonix/` | **Repo:** `/home/claw/agent/repos/sumonix`  
**Description:** Semantic OS: NixOS/nixpkgs/CI/telemetry → SUMO-native knowledge base. Forward-chaining derives transitive closures. Policies = Horn rules; violations halt build with re-checkable proof. 26 app bootstraps (B1–B26). LGPL-2.1.

**Tech Stack:** Nix, KIF, Shell | NixOS 2.35.4, mlnix  
**Key Differentiators (15 claims):**
- `measured` (11): 10-layer architecture, policy gate with proof-of-violation (zero shared code), relaxation menu, NixOS equivalence table, SUMO synthesis (166 rules auto), stratifier (rejects negative cycles), byte-identical reproducibility, host-native walkthrough demo, VM build optional, README GIF, metavisor tour (D1), sumo gate CLI
- `hypothesized` (1): 26 application bootstraps
- `observed` (1): LGPL-2.1 license limitation
- `measured` (2): Honest limit on postgres socket attribution

**Dependencies:** `compatibleWith: [computronium, notention9, senars12, trikeshed]`

---

### 1.7 TrikeShed (`prototype`)
**Path:** `projects/trikeshed/` | **Repo:** `/home/claw/agent/repos/trikeshed`  
**Description:** Causal analytical text ingest with Rete rule engines, content-addressed storage, LCNC visual editor, durable agent-isolation harness.

**Tech Stack:** Kotlin Multiplatform, Gradle, GraalVM | JDK 25, GraalVM 23 | Native, JVM deployment  
**Key Differentiators (18 claims, mostly `measured`):** KMP + Rete + CAS (WAL + B+tree), agent isolation harness (revocable guests, model council), Ouroboros daemon (content-addressed peer-replicable history), test suite growth (~20 → ~4,400 tests), userspace Btrfs, MLIR integration, QUIC 1.0 (RFC 9002), CRC32C CPU instructions, MinGW Windows support, native LZ4/LZO, D3M framework (causal text ingest, checkpoint/continuation), CurationIntake/LinkGrab pipelines (3-stage conflict resolution), MLIR-native executable, QUIC loss recovery, Stanza UD frames, Confix CBOR codec, daemon export via manifest/MCP, GuruMeditation/oroboros components.

**Dependencies:** `compatibleWith: [notention9, sumonix, spacegraphjs7]`

---

## 2. Opportunities

### 2.1 By Deadline (Near-term First)

| Deadline | Opportunity | Status | Amount | Type | Key Projects |
|----------|-------------|--------|--------|------|--------------|
| **2026-12-16** | DOE SBIR Fall 2026 | `drafting` | $200M (program) / ~$250K Phase I | Cash | Computronium |
| **2027-01-01** | NGI Zero PET | `discovered` | €50K | Cash | Notention9, Sumonix, TrikeShed |
| **2027-01-15** | AI Grant | `discovered` | $250K | Hybrid (compute) | Computronium, Senars12 |
| **2027-01-15** | Mozilla MOSS | `discovered` | $250K | Cash | Notention9, OpenCode-SpaceGraph, SpaceGraphJS7, Sumonix, TrikeShed |
| **2027-02-01** | Climate Change AI | `discovered` | $150K | Cash | Computronium, SpaceGraphJS7 |
| **2027-02-15** | NSF CSSI | `discovered` | $2M | Cash | Computronium, Senars12, SpaceGraphJS7 |
| **2027-03-15** | NLnet PET 2027 | `discovered` | €50K | Cash | Notention9, Sumonix, TrikeShed |
| **Rolling** | NSF Americas Seed Fund | `drafting` | $250K | Cash | Computronium, Notention9, SpaceGraphJS7 |
| **Rolling** | Long-Term Future Fund | `discovered` | $1M | Cash | Computronium, Notention9, Senars12 |
| **Rolling** | Open Philanthropy AI Safety | `discovered` | $5M | Cash | Notention9, Senars12, Sumonix, OpenCode-SpaceGraph |
| **Rolling** | Sloan Foundation Software | `discovered` | $500K | Cash | Computronium, Senars12, SpaceGraphJS7, Sumonix, TrikeShed |
| **Rolling** | fal.ai Research Grants | `discovered` | $50K | Compute (H100) | Computronium |
| **Rolling** | Other (12 more) | `discovered` | Various | Various | Various |

### 2.2 By Funding Type

| Type | Count | Examples |
|------|-------|----------|
| `cash` | 18 | DOE SBIR, NLnet PET, MOSS, NSF CSSI, Sloan, Climate Change AI |
| `hybrid` | 3 | AI Grant, NSF Americas Seed Fund, Open Philanthropy |
| `compute` | 3 | fal.ai (H100), HuggingFace GPU, Inference.net |

### 2.3 By Eligibility Constraints

| Constraint | Opportunities | Impact |
|------------|---------------|--------|
| **US Entity Required** | DOE SBIR, NSF SBIR, NSF CSSI | Blocks Computronium (single maintainer, no entity) |
| **EU Entity Preferred/Required** | NLnet PET, NGI Zero PET, NGI, Sovereign Tech Fund | Blocks Notention9, Sumonix, TrikeShed (need EU partner) |
| **Small Business Required** | DOE SBIR, NSF SBIR | Same as US entity |
| **Individuals Allowed** | AI Grant, MOSS, LTFF, Open Philanthropy, fal.ai | Most accessible for solo maintainers |
| **No Entity Required** | AI Grant, MOSS, LTFF, Open Philanthropy, fal.ai | 5 opportunities accessible immediately |

### 2.4 Strategic Fit Tag Coverage

Top tags across opportunities:
- `privacy` / `local-first` / `decentralized` — 8 opportunities (NLnet, NGI Zero, MOSS, OpenSats Nostr, etc.)
- `ai-safety` / `alignment` / `interpretability` — 5 opportunities (AI Grant, LTFF, Open Philanthropy, etc.)
- `physics-constrained-ml` / `energy-aware-computing` — 4 opportunities (DOE SBIR, Climate Change AI, NSF SBIR, NSF CSSI)
- `scientific-software` / `cyberinfrastructure` / `reproducibility` — 4 opportunities (NSF CSSI, Sloan, Climate Change AI)
- `generative-ai` / `video-generation` / `H100-compute` — 2 opportunities (fal.ai, HuggingFace GPU)

---

## 3. Edges (Project ↔ Opportunity Mappings)

### 3.1 Edge Matrix

| Project | # Edges | Opportunities | Progress Distribution |
|---------|---------|---------------|----------------------|
| Computronium | 8 | Climate Change AI, DOE SBIR, fal.ai, LTFF, NSF SBIR, NSF CSSI, Open Neuromorphic, Sloan | 1 drafting, 7 discovered |
| Notention9 | 8 | Block & Other, Local-First Conf, LTFF, MOSS, NGI Zero PET, NLnet PET, NSF SBIR, Open Philanthropy, OpenSats Nostr | 1 drafting, 7 discovered |
| OpenCode-SpaceGraph | 2 | MOSS, Open Philanthropy | 2 discovered |
| Senars12 | 4 | Hyperon TrueAGI, LTFF, NSF CSSI, Open Philanthropy, Sloan | 5 discovered |
| SpaceGraphJS7 | 6 | Anomaly OpenCode, Climate Change AI, MOSS, NSF SBIR, NSF CSSI, Sloan | 6 discovered |
| Sumonix | 6 | MOSS, NGI Zero PET, NLnet PET, Open Philanthropy, Sloan, Sovereign Tech Fund | 6 discovered |
| TrikeShed | 4 | MOSS, NGI Zero PET, NLnet PET, Sloan | 4 discovered |

**Total:** 40 edges (24% of 7×24 theoretical maximum)

### 3.2 Progress Status

| Progress | Count | Edges |
|----------|-------|-------|
| `discovered` | 38 | All except 2 |
| `drafting` | 2 | `computronium--doe-sbir-2026-fall`, `notention9--nlnet-pet-2027` |
| `submitted` | 0 | — |
| `awaiting` | 0 | — |
| `won` / `lost` / `active` / `completed` | 0 | — |

### 3.3 Deep Dive: Active Drafting Edges

#### `computronium--doe-sbir-2026-fall` (Progress: `drafting`)
**Justification:** Computronium's energy-aware ML (energy-minimization dynamics, Lyapunov stability, substrate models) directly addresses DOE topics: grid innovation, nuclear detection, cybersecurity, energy innovation.

**Fit Analysis (6 dimensions, all populated):**
| Dimension | Evidence Class | Key Criteria Met | Key Gaps |
|-----------|----------------|------------------|----------|
| Technical Alignment | `measured` | Physics-constrained ML, substrate-native, energy-aware, grid resilience, reproducible demo | No DOE track record, no physical hardware validation |
| Mission Alignment | `observed` | Grid innovation, energy innovation, nuclear detection, cybersecurity via verification | No national lab/utility partners |
| Community Fit | `hypothesized` | Framework technically ready | Entity formation, Co-PI, utility advisor, hardware partner needed |
| Timeline Feasibility | `hypothesized` | Kernel ready, work packages defined | Entity formation & partner recruitment on critical path; HPC access |
| Resource Match | `observed` | Budget scope matches, compute within equipment | Single-maintainer risk, no commercialization partners, entity not formed |
| Differentiation | `measured` | Novel 6-axis ontology, verification taxonomy, reproducible search, substrate diversity | — |

**Work Packages (4):** Phase I proposal (1 mo), Partner recruitment (2 mo), Entity formation (1 mo), Budget itemization (1 mo)  
**Milestones (4):** M1 Dec 6, M2 Feb 6, M3 Mar 6, M4 Apr 6  
**Submission History:** discovered → drafting (2026-11-06), drafting → submitted (2026-11-06) — *note: history shows submitted but progress is drafting*

**Risk Assessment (1 risk):** Requires US small business entity — `high` likelihood, `blocking` impact, mitigation: identify/create entity now; partner with national lab

---

#### `notention9--nlnet-pet-2027` (Progress: `drafting`)
**Justification:** Notention provides capability control via semantic matching, Nostr transport, CRDT sync — NIP-44 encrypted chat, capability-scoped agents, privacy-preserving multi-device coordination.

**Fit Analysis (6 dimensions):**
| Dimension | Evidence Class | Key Criteria Met | Key Gaps |
|-----------|----------------|------------------|----------|
| Technical Alignment | `measured` | Local-first, Nostr, NIP-44, capability agents, privacy-by-default, protocol spec, MIT | CRDT sync incomplete, libp2p/HTTP missing, payment/trust notes not built |
| Mission Alignment | `measured` | Privacy-enhancing, open standards, decentralized infra, internet architecture | EU entity/partner preferred |
| Community Fit | `observed` | Open source, open governance, protocol spec public | Small community, relay sustainability, Nostr client interop |
| Timeline Feasibility | `hypothesized` | Protocol spec complete, Nostr transport working | CRDT critical path, libp2p/HTTP not started, Meshtastic stability |
| Resource Match | `observed` | Budget fits core team | EU entity may need subcontracting, CRDT may need additional engineer |
| Differentiation | `measured` | Semantic matching on Nostr unique, capability control on decentralized net, off-grid mesh, sealed envelopes | CRDT sync incomplete, libp2p/HTTP missing |

**Work Packages (4):** Core hardening (6 mo), Transport diversity (4 mo), Privacy UX (3 mo), Ecosystem integration (3 mo)  
**Milestones (4):** M1 May 2027, M2 Sep 2027, M3 Dec 2027, M4 Mar 2028  
**Submission History:** discovered → drafting (2026-11-06)

---

## 4. Schema Explanation

### 4.1 Design Philosophy

The workspace uses **Schema v2** — an evidence-graded, machine-readable data model for three entity types:

1. **Projects** — Technical capabilities, differentiators with evidence classes, scientific programs, dependency graph
2. **Opportunities** — Funder profiles with weighted review criteria, eligibility, budget categories, submission templates, compute allocation schema
3. **Edges** — Explicit fit analysis across 6 dimensions, risk assessment, work packages, milestones, submission history

**Core Principles:**
- **Evidence over scores** — No arbitrary 0–1 numbers. Every claim carries an `evidenceClass` ∈ {`measured`, `observed`, `hypothesized`, `asserted`} with weight 4/3/2/1.
- **Opportunity-first** — Opportunity `profile` drives checklists, matching, prioritization.
- **Explicit fit** — Edge `fitAnalysis` decomposes alignment into 6 dimensions with `criteriaMet`/`gaps`/`evidenceRefs`.
- **Audit trail** — `submissionHistory` tracks every progress change with date/from/to/note.
- **Human decides** — Agent proposes, human disposes. No external communication without approval.

---

### 4.2 Project Schema (`projects/<slug>/data.json`)

#### Required Fields
| Field | Type | Constraint |
|-------|------|------------|
| `id` | string | kebab-case, matches directory name |
| `name` | string | Display name |
| `description` | string | One-paragraph summary |
| `repo` | string | Local path to repo clone |
| `maturity` | enum | `active` \| `prototype` \| `archived` |
| `tags` | string[] | Lowercase, descriptive |
| `created` | date | YYYY-MM-DD |
| `updated` | date | YYYY-MM-DD (update on every change) |

#### Optional — Technical Stack (`techStack`)
```json
{
  "languages": ["Python", "TypeScript"],
  "frameworks": ["PyTorch", "JAX", "uv", "pnpm"],
  "runtime": { "python": "3.14", "node": "22", "bun": "1.1" },
  "deployment": ["local", "docker", "hpc"],
  "build": ["uv", "pytest", "ruff", "mypy"],
  "dependencies": { "core": [], "optional": [], "dev": [] }
}
```

#### Optional — Differentiators (Evidence-Graded Claims)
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
**Evidence Class Hierarchy (strict ordering):**
| Class | Weight | Meaning |
|-------|--------|---------|
| `measured` | 4 | Code/artifact exists, verifiable (file:line, test, CI) |
| `observed` | 3 | Behavior seen, documented (demo, log, user report) |
| `hypothesized` | 2 | Planned, not yet validated (design doc, TODO) |
| `asserted` | 1 | Claim without evidence (intent, aspiration) |

#### Optional — Scientific Program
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

#### Optional — Dependency Graph
| Field | Type | Description |
|-------|------|-------------|
| `dependsOn` | string[] | Project IDs this project uses |
| `dependedBy` | string[] | Project IDs using this project |
| `compatibleWith` | string[] | Potential integration targets |

---

### 4.3 Opportunity Schema (`opportunities/<slug>/data.json`)

#### Required Fields
| Field | Type | Values |
|-------|------|--------|
| `id` | string | kebab-case, matches directory |
| `name` | string | Display name |
| `source` / `funder` | string | Source organization |
| `deadline` | date \| "rolling" | YYYY-MM-DD or "rolling" |
| `status` | enum | `discovered` \| `drafting` \| `submitted` \| `awaiting` \| `won` \| `lost` |
| `amount` | number | Total award (cash value; for compute grants, estimated USD) |
| `currency` | string | `USD` \| `EUR` \| etc. |
| `url` | string | Opportunity URL |
| `created` / `updated` | date | YYYY-MM-DD |

#### Optional — Funding Type & Compute Allocation
```json
"fundingType": "cash" | "compute" | "hybrid"
"computeAllocation": {
  "type": "gpu-hours",                    // gpu-hours | cpu-hours | inference-tokens | api-credits | hosted-cluster
  "provider": "fal.ai",
  "quantity": 10000,
  "unit": "H100-hours",                   // H100-hours | A100-hours | GPU-hours | CPU-hours | tokens | USD-equivalent
  "modelAccess": ["llama-3-70b", "mixtral-8x7b"],
  "durationMonths": 12,
  "region": "us-east",
  "restrictions": ["research-only", "no-commercial"]
}
```
*Required when `fundingType` is `compute` or `hybrid`.*

#### Optional — Profile (Drives Matching & Checklists)
```json
"profile": {
  "priorities": ["privacy", "open-standards", "decentralized-infrastructure"],
  "reviewCriteria": [
    { "criterion": "Technical merit", "weight": 0.3 },
    { "criterion": "Standards contribution", "weight": 0.25 }
  ],
  "eligibility": {
    "entityRequired": true,
    "euEntityPreferred": true,
    "individualsAllowed": false,
    "countries": ["EU", "global"],
    "licenseRequirement": "OSI-approved"
  },
  "budgetCategories": [
    { "category": "Personnel", "maxPercent": 70, "required": true }
  ],
  "deliverables": [
    { "type": "Code", "required": true, "description": "Open source, MIT/BSD/Apache" }
  ],
  "timeline": {
    "reviewPeriodDays": 90,
    "contractToStartDays": 30,
    "reportingCadence": "quarterly",
    "maxDurationMonths": 18
  }
}
```

#### Optional — Strategic Fit Tags
`strategicFitTags: string[]` — Used for automated/project-assisted matching with project tags.

#### Optional — Submission Template
```json
"submissionTemplate": {
  "sections": [
    { "name": "Executive Summary", "maxWords": 300, "required": true },
    { "name": "Technical Description", "maxWords": 2000, "required": true },
    { "name": "Compute Plan", "maxWords": 1000, "required": false, "description": "Required for compute/hybrid grants" }
  ],
  "attachments": ["letters-of-support", "entity-registration", "cla", "compute-quote"]
}
```

---

### 4.4 Edge Schema (`project_opportunity/<project>--<opportunity>/data.json`)

#### Required Fields
| Field | Type | Values |
|-------|------|--------|
| `id` | string | `<project>--<opportunity>`, matches directory |
| `project` / `opportunity` | string | Slugs |
| `justification` | string | Why this project fits |
| `conditions` | string[] | Source/process requirements |
| `evidence` | string[] | Supporting evidence |
| `gaps` | string[] | Known gaps to address |
| `workPackages` | object[] | See below |
| `progress` | enum | `discovered` \| `drafting` \| `submitted` \| `awaiting` \| `won` \| `lost` \| `active` \| `completed` |
| `created` / `updated` | date | YYYY-MM-DD |

#### Work Package
```json
{
  "name": "Phase I proposal",
  "focus": "Feasibility: energy-constrained ML search...",
  "durationMonths": 1,
  "status": "pending",           // pending | in-progress | review | done | blocked
  "dependencies": [],
  "order": 0,
  "evidenceClass": "hypothesized"
}
```

#### Optional — Fit Analysis (6 Dimensions)
```json
"fitAnalysis": {
  "technicalAlignment": {
    "assessment": "Strong alignment: ...",
    "evidenceClass": "measured",
    "evidenceRefs": ["computronium/ontology/axes.py", "DOE SBIR topic 26a"],
    "criteriaMet": ["physics-constrained ML", "substrate-aware search"],
    "gaps": ["No DOE track record", "Physical hardware validation not done"]
  },
  "missionAlignment": { ... },
  "communityFit": { ... },
  "timelineFeasibility": { ... },
  "resourceMatch": { ... },
  "differentiation": { ... }
}
```
Each dimension **requires**: `assessment` (string), `evidenceClass` (enum), `evidenceRefs` (string[]), `criteriaMet` (string[]), `gaps` (string[]).

#### Optional — Risk Assessment
```json
"riskAssessment": [
  { "risk": "Requires US small business entity", "likelihood": "high", "impact": "blocking", "mitigation": "Identify/create entity now; partner with national lab" }
]
```
| Field | Values |
|-------|--------|
| `likelihood` | `low` \| `medium` \| `high` |
| `impact` | `low` \| `medium` \| `high` \| `blocking` |

#### Optional — Milestones
```json
"milestones": [
  { "id": "M1", "name": "Phase I proposal", "targetDate": "2026-12-06", "status": "pending", "dependencies": [], "workPackageIndex": 0 }
]
```

#### Optional — Submission History
```json
"submissionHistory": [
  { "date": "2026-11-06", "from": "discovered", "to": "drafting", "note": "Progress updated to drafting" }
]
```

---

### 4.5 Computed Fit Percentage

**Formula:** `Computed Fit %` = (average dimension weight / 4) × 100%

- Only dimensions with an `evidenceClass` are counted
- Missing dimensions excluded from average
- Weight mapping: `measured`=4, `observed`=3, `hypothesized`=2, `asserted`=1

**Example:** If 4 dimensions have `measured` (4), 1 has `observed` (3), 1 missing:
- Average = (4×4 + 3) / 5 = 19/5 = 3.8
- Fit % = 3.8 / 4 × 100% = **95%**

---

## 5. Key Observations & Recommendations

### 5.1 Critical Path Items

1. **DOE SBIR (Dec 16, 2026 — 27 days)**
   - `computronium--doe-sbir-2026-fall` in `drafting` but **blocked on**: US small business entity formation, national lab Co-PI, utility advisor
   - Entity formation is a hard requirement; cannot submit without it
   - **Recommendation:** Decide this week whether to pursue entity formation or mark edge `lost`

2. **NLnet PET (Mar 15, 2027 — 116 days)**
   - `notention9--nlnet-pet-2027` in `drafting` with detailed work packages
   - **Blocked on:** EU entity/partner, CRDT sync completion (critical path, 6 months)
   - **Recommendation:** Recruit EU partner now; CRDT work can proceed in parallel

3. **NSF Americas Seed Fund (Rolling, `drafting`)**
   - `computronium--nsf-americas-seed-fund`, `notention9--nsf-americas-seed-fund`, `spacegraphjs7--nsf-americas-seed-fund`
   - Also requires US small business entity
   - **Recommendation:** Same entity decision as DOE SBIR

### 5.2 Coverage Gaps

| Project | Missing High-Fit Opportunities | Reason |
|---------|--------------------------------|--------|
| Computronium | Open Philanthropy AI Safety, LTFF | Strong AI safety alignment (bounded cognition, verification) |
| Notention9 | Climate Change AI, NSF CSSI | Could frame semantic coordination for climate data collaboration |
| Senars12 | AI Grant, Mozilla MOSS, Climate Change AI | Cognitive architecture + governance fits multiple calls |
| SpaceGraphJS7 | NLnet PET, NGI Zero PET, Open Philanthropy | Spatial UI + accessibility + self-correcting = privacy/dev-tools fit |
| Sumonix | DOE SBIR, NSF SBIR, Climate Change AI | Reproducible builds + policy gates = cyberinfrastructure fit |
| TrikeShed | AI Grant, Open Philanthropy, LTFF | Causal reasoning + agent isolation = AI safety/governance fit |

### 5.3 Evidence Quality Distribution (Projects)

| Project | Total Claims | Measured | Observed | Hypothesized | Asserted | Measured % |
|---------|--------------|----------|----------|--------------|----------|------------|
| Computronium | 18 | 15 | 0 | 2 | 1 | 83% |
| Notention9 | 28 | 24 | 1 | 0 | 2 | 86% |
| OpenCode-SpaceGraph | 9 | 7 | 0 | 1 | 1 | 78% |
| Senars12 | 10 | 7 | 1 | 0 | 2 | 70% |
| SpaceGraphJS7 | 14 | 14 | 0 | 0 | 0 | 100% |
| Sumonix | 15 | 11 | 1 | 1 | 0 | 73% |
| TrikeShed | 18 | 17 | 0 | 0 | 1 | 94% |

**Overall:** High evidence quality — 84% of claims are `measured` or `observed`.

### 5.4 Edge Fit Analysis Completeness

Of 40 edges:
- **2 edges** have full fit analysis (6 dimensions populated): Computronium–DOE SBIR, Notention9–NLnet PET
- **1 edge** has partial fit analysis (template placeholders): SpaceGraphJS7–Anomaly OpenCode
- **37 edges** have no fit analysis — discovered but not yet analyzed

**Recommendation:** Prioritize fit analysis for edges with near-term deadlines and high strategic value.

---

## 6. Quick Commands Reference

```bash
# Verify workspace integrity
node bin/verify.js

# Pipeline reports
node bin/report.js --pipeline
node bin/report.js --deadlines
node bin/report.js --stale

# Edge management
node bin/edge.js show computronium--doe-sbir-2026-fall
node bin/edge.js update computronium--doe-sbir-2026-fall --progress drafting
node bin/edge.js promote computronium--doe-sbir-2026-fall

# Submission support
node bin/checklist.js computronium--doe-sbir-2026-fall
node bin/checklist.js --template nlnet

# Workflow
node bin/workflow.js next-actions
node bin/workflow.js triage-stale
node bin/workflow.js deadline-check

# Dashboard
npm start
```

---

## Appendix: File Inventory

```
projects/
├── computronium/           (active, 18 differentiators)
├── notention9/             (active, 28 differentiators)
├── opencode-spacegraph/    (active, 9 differentiators)
├── senars12/               (active, 10 differentiators)
├── spacegraphjs7/          (prototype, 14 differentiators)
├── sumonix/                (active, 15 differentiators)
└── trikeshed/              (prototype, 18 differentiators)

opportunities/ (24 total)
├── ai-grant/                    (hybrid, $250K, 2027-01-15)
├── anomaly-opencode/            (discovered)
├── block-and-other-stuff/       (discovered)
├── climate-change-ai-grants/    (cash, $150K, 2027-02-01)
├── doe-sbir-2026-fall/          (drafting, $200M, 2026-12-16)
├── fal-research-grants/         (compute, 5000 H100-hrs, rolling)
├── floss-fund/                  (discovered)
├── huggingface-gpu-grants/      (discovered)
├── hyperon-trueagi/             (discovered)
├── inference-net/               (discovered)
├── local-first-conf-2027/       (discovered)
├── long-term-future-fund/       (cash, $1M, rolling)
├── mozilla-open-source-support/ (cash, $250K, 2027-01-15)
├── ngi-zero-pet/                (cash, €50K, 2027-01-01)
├── nlnet-pet-2027/              (cash, €50K, 2027-03-15)
├── nsf-americas-seed-fund/      (drafting, $250K, rolling)
├── nsf-cyberinfrastructure/     (cash, $2M, 2027-02-15)
├── openmined/                   (discovered)
├── open-neuromorphic/           (discovered)
├── open-philanthropy-ai-safety/ (cash, $5M, rolling)
├── opensats-nostr-fund/         (discovered)
├── sloan-foundation-software/   (cash, $500K, rolling)
├── sovereign-tech-fund/         (discovered)
└── swiss-ai/                    (discovered)

project_opportunity/ (40 edges)
├── computronium--* (8)
├── notention9--* (8)
├── opencode-spacegraph--* (2)
├── senars12--* (5)
├── spacegraphjs7--* (6)
├── sumonix--* (6)
├── trikeshed--* (4)
└── _templates/ (nlnet-pet, mozilla-moss, nsf-sbir)

bin/ (CLI tools)
├── verify.js      # Workspace integrity
├── report.js      # Pipeline, heatmap, deadlines, stale
├── edge.js        # Create, show, update, promote, template
├── checklist.js   # Submission checklists
└── workflow.js    # Next-actions, triage, deadline-check
```

---

*Report generated from workspace data. Run `node bin/verify.js` to confirm integrity.*

---

## 7. Grant Writer Appendix: Narratives, Strategy & Readiness

*This section contains the human-readable context a grant writer needs: project stories, funder strategies, edge-level fit assessments, compliance checklists, and institutional knowledge. Technical details (differentiators, tech stacks, scientific programs) are in the main report and data.json files.*

### 7.1 Project Narratives

*From `projects/*/README.md` — each project's "Ultimate Potential" and recent Agent Notes.*

#### Computronium
**Ultimate Potential:** A composable physical-computation co-design platform where every learning mechanism is benchmarked against energy-aware substrates (digital, memristive, neuromorphic, photonic, quantum). The 6-axis ontology (Substrate×Geometry×StateDyn×Plasticity×Credit×Update) becomes a searchable space for discovering learning rules that thrive under real physical constraints — not just abstract ideal conditions. The experiment kernel automates campaigns across this space, publishing results with verifiable power analysis and limitation tags. Research program: systematically map which combinations actually work, publishing the "atlas of effective combinations."

**Recent Progress (Agent Notes):**
- 2026-11-18: Experiment consolidation complete — one Python entry point, simplified sequential execution, improved harness reliability. Chunked compiled settle for EnergyMinimizationDynamics with early stopping. Plan update: split P0 into inventory and identity; census as first session.
- 2026-11-10: RLSystemTrainer & GraphSystemTrainer implemented. Survey CLI consolidated. Experiment engine unified. Graph classification & CausalTransformer vision support (PHASE 1&2 complete). PHASE 3 baselines complete, fvcore dependency removed.
- 2026-11-08: Major update v1.1.0 — experiment monitoring/alerts, validation generation, wave experiment module (multi-stage campaigns with Pareto promotion), gate calibration specs, handover guide for collaborative research, generated compatibility matrices.

#### Notention
**Ultimate Potential:** Community governance for pilots — group owns their data. Local-first semantic knowledge network with privacy-by-default architecture. Nostr transport provides decentralized, censorship-resistant communication. Encrypted Nostr DMs (NIP-44) for private chat. Capability-scoped agents: browser/file/API access controlled by explicit flags checked at runtime. Meshtastic/LoRa transport enables off-grid mesh networking. MIT licensed, open governance. Local-first PWA works fully offline.

**Recent Progress (Agent Notes):**
- 2026-11-18: Degraded badge in ExtractionReview (provenance indicators). `pnpm eval:local` — offline golden/quality/match with per-case caching. `pnpm ontology:audit` — coverage audit (88 gaps, 303 unused, 39.1% coverage). CLI arg parsing fix. All verify gates pass (build, test, test:ui, verify L0+L1).
- 2026-11-10: NoteDocument schema, adapters, round-trip tests (E15.1). Chip UX on structured model (E15.2). Tiptap 3.x editor engine decision confirmed (E15.3). P2 Runtime Fixes complete — E2 experiment unblocked. E2.6 capture-flow A/B experiment executed: null verdict on autoFocus/placeholder/initialOp variants.
- 2026-11-08: Full browser support (SQLite/OPFS, IndexedDB event store). Optimizer E2 evaluation harness. Ontology audit & patch test infrastructure. Prompt variant system. Browser polyfill suite.

#### OpenCode-SpaceGraph
**Ultimate Potential:** The open agent architecture that makes AI coding auditable and extensible. Every coding session becomes a navigable graph where relationships (tool calls → file changes → test results → subtasks) are directly visible. Semantic zoom (5 investigative selectors) lets you collapse/expand across levels: overview → execution details → full output. Hybrid transcript+graph UX means you stay in the familiar log while the graph answers your question. The SpaceGraph contract (CONTRACT_VERSION=3) means any adapter can render the session graph, and framework-agnostic bindings mean it works in any host.

**Core Hypothesis:** When agent activity becomes sufficiently complex, spatial navigation through relationships is more effective than linear navigation through messages. Success criterion: measured task performance on investigative questions, not visual appeal. Stop rule: if graph doesn't beat transcript on 5 tasks (n≥5 counterbalanced), stop feature work, publish finding, keep library as deliverable.

**Recent Progress:** SpaceGraph integration stabilizing on CONTRACT_VERSION=3. Session-graph contract version negotiation removed. Upstream contribution ladder defined (4 rungs, blocker: npm publish).

#### SeNARS
**Ultimate Potential:** The auditable cognitive runtime that unites statistical and symbolic reasoning under strict governance. Every cognitive mutation is provenance-preserving — event-sourced, verifiable, replayable. The epistemic firewall (type-level separation of Beliefs vs Goals) prevents reward signals from corrupting factual confidence. The AIKR budget gate (4 dimensions: cycles/depth/LLM calls/memoryOps) ensures graceful degradation under resource pressure. Edge deployment with AIKR means bounded cognition even on constrained devices.

**Recent Progress:** TODO.core.21.md (1672 lines) — comprehensive roadmap for core architecture evolution, System 1/2 integration, governance, deployment targets. Planning commits indicate active roadmap refinement. EventLogPersistence → LogStoreGateEventLedger migration complete.

#### SpaceGraphJS
**Ultimate Potential:** Interfaces that verify their own quality, making visual design testable and self-correcting. Every graph node reports its own visual quality metrics (contrast, overlap, hierarchy, target size) and the system suggests or auto-applies patches. The vision system (heuristic + ONNX analyzers) means visual regressions are caught by CI before release. The renderer contract (CONTRACT_VERSION=3) with 6 published packages means any host can adopt the engine. 11 layout strategies mean the same graph can be rendered optimally for any use case.

**Recent Progress:** ModelAdapter refactor for cleaner host integration. Camera-facing depth modes for correct depth perception. Hierarchy layout tree traversal fix. Zero duration in reducedMotion (accessibility). Safety fallback for axis labels. P1.1 permalink/deep-link codec. P1.2 facets core (applyFacets, keepOnly, composeScopes, etc.).

#### Sumonix
**Ultimate Potential:** Semantic OS where NixOS configurations, nixpkgs derivations, CI pipelines, and runtime telemetry contribute facts to a SUMO-native knowledge base. Forward-chaining engine derives transitive closures (dependencies, vulnerabilities, capabilities). Policies are Horn rules; violations halt the build with an independently re-checkable proof. 26 application bootstraps covering supply chain security, compliance, infrastructure, and AI governance. Pure Nix, LGPL-2.1.

**Recent Progress:** Host-native walkthrough as primary deliverable (interactive demo). VM build marked optional — all milestones complete without VM dependency. README enhancements with walkthrough GIF. D1: live metavisor tour in NixOS container — three real scenes with proofs (gate, drift, violation, repair); byte-stable transcripts; CI metavisor-tour job. Honest limit stated: postgres socket attribution "unknown" with partial-completeness reason, never false pass.

#### TrikeShed
**Ultimate Potential:** A general-purpose platform for traceable reasoning over any document corpus, not limited to any single domain. Causal analytical text ingest with Rete rule engines, content-addressed storage, LCNC visual editor, and durable agent-isolation harness.

**Recent Progress:** D3M (Domain 3 Modeling) framework: causal analytical text ingest with structured evidence, checkpoint/continuation protocol. CurationIntake & LinkGrab server pipelines: 3-stage conflict resolution with comprehensive test suites. MLIR-native executable for mlnix dialects on macOS. QUIC 1.0 loss recovery (RFC 9002). CRC32C CPU instruction integration. MinGW support for Windows native compilation. Native LZ4/LZO compression. Test suite grown from ~20 tests (Feb 2026) to ~4,400 tests (Oct 2026). Daemon export via single manifest and MCP server with gated access control.

---

### 7.2 Opportunity Strategy Notes

*From `opportunities/*/README.md` — funder-specific strategy and insider knowledge for the 4 near-term opportunities.*

#### DOE SBIR Fall 2026 (Deadline: Dec 16, 2026)
**Strategy:** Emphasize physical-constraint-aware ML (Computronium) for energy systems. Focus on technical feasibility + commercial potential. Must submit pitch via DOE SBIR/STTR Application Hub by Dec 16.

**Key Insight:** Last rejection cited vague budget. **Always itemize.** Phase I ~$250K for 6-12 months, feasibility focus. Commercialization plan required — identify transition partners (labs, industry). Manage through ConnectWerx portal.

**Portfolio Fit:** Computronium's energy/substrate research is the primary alignment. Notention's semantic management could support proposal organization.

#### NLnet PET 2027 (Deadline: Mar 15, 2027)
**Strategy:** **Notention is the flagship** — local-first, Nostr transport, encrypted chat, capability-scoped agents. This is exactly what NLnet funds. Lead with the privacy architecture: no central server, user controls keys, agents have scoped capabilities.

**Key Insights:**
- Previous NLnet rejections cited vague "open source" claims without concrete community metrics. Track: stars, contributors, downstream dependents.
- NLnet values sustainability plan — emphasize MIT license, community governance, long-term maintenance.
- Notention's `pnpm` monorepo (core/agent/UI/CLI/simulator) maps well to work packages.
- EU entity or EU-based collaborator required for NGI Zero variant.

#### Mozilla Open Source Support (Deadline: Jan 15, 2027)
**Strategy:** Three-project portfolio with distinct angles:
1. **opencode-spacegraph** (strongest): AI coding agent with SpaceGraphJS integration. Key differentiator: `pnpm core:no-lm` guard blocks LM imports in core — deterministic engine, addresses AI safety. Hybrid transcript+graph UX makes agent behavior auditable. MIT licensed.
2. **spacegraphjs7** (strong): ZUI engine for spatial software. Visual quality automation (`sg fix`), developer tooling, documentation applications. Reusable library (6 published packages).
3. **notention9** (moderate): Privacy-respecting knowledge management. Decentralized Nostr transport, encrypted chat, capability-scoped agents. Aligns with Mozilla's privacy and local-first values.

**Key Insights:** MOSS has two tracks: "Foundational Technology" (core infrastructure) and "Mission Partners" (aligned mission). We fit both. MOSS values: open governance, community health, sustainability. Document: contributors, release cadence, issue response time. Budget up to $250K. Mozilla staff review applications — emphasize technical depth and mission alignment.

#### Climate Change AI Innovation Grants (Deadline: Feb 1, 2027)
**Strategy:** Three-project climate portfolio:
1. **computronium** (strongest): Physics-constrained ML, energy-aware hardware research, 6-axis composable systems. Direct alignment with "ML for energy systems" and "efficient ML" tracks. Verification taxonomy (L1-L5) ensures scientific rigor.
2. **gevcv** (strong): Real-time satellite/fire/earthquake visualization. NASA FIRMS, CelesTrak, USGS — live climate-relevant data. Local-first, open-source. Demo: wildfire tracking, emissions monitoring, infrastructure resilience.
3. **spacegraphjs7** (supporting): Spatial visualization engine for climate data exploration. Graph-based representation of energy systems, carbon flows, climate models.

**Key Insights:** CCAI favors interdisciplinary teams (ML + geospatial + visualization). Requires open-source release and reproducibility. Consider joint application vs. separate — portfolio approach may show broader impact.

---

### 7.3 Edge Fit Assessments & Progress

*From `project_opportunity/*/README.md` — fit narrative, progress, and blockers for the two active drafting edges.*

#### Computronium → DOE SBIR (Progress: `drafting`, Fit: 75%)
**Fit Assessment:** DOE SBIR/STTR Fall 2026 topics span grid innovation, nuclear detection, cybersecurity, and energy innovation. Computronium's composable laboratory for learning mechanisms directly addresses 'energy innovation' through: (1) Physics-constrained ML — EnergyMinimizationDynamics, Lyapunov stability, passivity checks, spectral radius analysis model physical constraints natively. (2) Substrate-aware search — 6-axis ontology includes Substrate (digital, memristive, neuromorphic, photonic, quantum, noisy/sparse/ternary) enabling algorithm-hardware co-design for energy-efficient computing. (3) Experiment kernel — reproducible campaigns with statistical rigor (power analysis, Pareto promotion, 48 objectives) for demonstrating technical feasibility. (4) Verification taxonomy (L1-L5) — DOE requires credible technical claims. Phase I focuses on feasibility; Computronium's experiment kernel is *designed* for feasible, controlled exploration. Commercial potential: discovered efficient algorithms + substrate pairings → licensing, hardware partnerships.

**Progress:** Edge created 2026-11-01. Strength 0.9.

**Blockers:** None recorded in edge README. *However, data.json gaps reveal: no DOE/energy-domain track record, no physical hardware validation, no commercialization partners, single-maintainer risk (requires US small business entity).*

#### Notention → NLnet PET (Progress: `drafting`, Fit: 83%)
**Fit Assessment:** Notention is a local-first semantic knowledge network with privacy-by-default architecture. Core alignment with NLnet PET pillars: (1) Nostr transport provides decentralized, censorship-resistant communication — no central server owns user data. (2) Encrypted Nostr DMs (NIP-44) for private chat. (3) Capability-scoped agents: browser/file/API access controlled by explicit flags checked at runtime. (4) Network gate enforces privacy-by-default: private notes require explicit confirmation before transmission, publication can expose semantic tags at configurable privacy levels. (5) Meshtastic/LoRa transport enables off-grid mesh networking. (6) MIT licensed, open governance. (7) Local-first PWA works fully offline.

**Progress:** Edge created 2026-11-01. Strength 0.95.

**Blockers:** None recorded in edge README. *However, data.json gaps reveal: CRDT sync for multi-device incomplete, libp2p/HTTP bindings not implemented, payment/trust note types specified but not built. EU entity/partner required.*

---

### 7.4 Submission Checklists (Auto-Generated)

*From `node bin/checklist.js <edge-id>` — compliance checklist mapped to each funder's application template.*

#### Computronium → DOE SBIR Checklist
**Deadline:** Dec 16, 2026 | **Fit:** 75% | **Progress:** drafting

**Required Sections (all unchecked):**
- Technical Volume (max 5000 words)
- Commercialization Plan (max 3000 words)
- Budget Justification [format: itemized-doe]
- Facilities & Equipment
- Team Biosketches
- Small Business Certification

**Required Attachments (all unchecked):**
- entity-registration
- cla
- export-control-review

**Funder Requirements:**
- Legal entity registration (required by funder)
- License: Open source preferred
- Budget: Personnel (required) ≤70%, Equipment ≤20%, Travel ≤5%, Subcontracting ≤33%
- Deliverables: Technical report (required), Commercialization plan (required), Code/Software, Phase II proposal

**Edge-Specific Conditions:**
- Submit via DOE SBIR/STTR Application Hub (ConnectWerx) by Dec 16, 2026
- Phase I: ~$250K for 6-12 months, feasibility focus
- Commercialization plan required — identify transition partners (labs, industry)
- Budget must itemize: personnel, equipment, travel, other direct, indirect (up to 30%)

**Known Gaps to Address:**
- No DOE/energy-domain track record or partners yet
- Physical hardware validation not done (computational models only)
- Commercialization pathway needs concrete partners (national labs, utilities, hardware cos)
- Single-maintainer risk for SBIR (requires small business entity)

**Work Packages & Milestones:**
| WP | Focus | Duration | Status | Milestone | Due |
|----|-------|----------|--------|-----------|-----|
| 1 | Phase I proposal | 1 mo | pending | M1: Phase I proposal | 2026-12-06 |
| 2 | Partner recruitment | 2 mo | pending | M2: Partner recruitment | 2027-02-06 |
| 3 | Entity formation | 1 mo | pending | M3: Entity formation | 2027-03-06 |
| 4 | Budget itemization | 1 mo | pending | M4: Budget itemization | 2027-04-06 |

#### Notention → NLnet PET Checklist
**Deadline:** Mar 15, 2027 | **Fit:** 83% | **Progress:** drafting

**Required Sections (all unchecked):**
- Executive Summary (max 300 words)
- Technical Description (max 2000 words)
- Standards Contribution (max 1000 words)
- Work Plan (max 1500 words)
- Budget [format: itemized-personnel]
- Sustainability Plan (max 1000 words)
- Team CVs
- GDPR Compliance

**Required Attachments (all unchecked):**
- letters-of-support
- entity-registration
- cla

**Funder Requirements:**
- Legal entity registration (required by funder)
- EU entity or EU-based collaborator
- License: OSI-approved
- Budget: Personnel (required) ≤70%, Travel ≤10%, Equipment ≤15%, Subcontracting ≤30%
- Deliverables: Code (MIT/BSD/Apache), Documentation, Standards proposal (NIP/IETF draft), Final report

**Edge-Specific Conditions:**
- Nostr relay infrastructure must be sustainable (community relays or self-hosted)
- Meshtastic hardware availability for LoRa mesh demo
- Demonstrate interoperability with existing Nostr clients

**Known Gaps to Address:**
- CRDT sync for multi-device not yet complete
- libp2p/HTTP bindings for transport diversity not implemented
- Payment/trust note types specified but not built

**Work Packages & Milestones:**
| WP | Focus | Duration | Status | Milestone | Due |
|----|-------|----------|--------|-----------|-----|
| 1 | Core hardening | 6 mo | pending | M1: Core hardening | 2027-05-06 |
| 2 | Transport diversity | 4 mo | pending | M2: Transport diversity | 2027-09-06 |
| 3 | Privacy UX | 3 mo | pending | M3: Privacy UX | 2027-12-06 |
| 4 | Ecosystem integration | 3 mo | pending | M4: Ecosystem integration | 2028-03-06 |

---

### 7.5 Institutional Knowledge (from STRATEGY.md)

*Cross-cutting patterns and lessons from prior submissions and funder interactions.*

**Source-Specific Patterns:**
| Funder | Key Lesson | Actionable Takeaway |
|--------|------------|---------------------|
| **NLnet PET / NGI Zero** | Value privacy-by-default, decentralized protocols (Nostr), open governance, sustainability plans. Require EU entity for NGI Zero. | Lead with architecture. Track community metrics (stars, contributors, dependents). Secure EU partner early. |
| **Mozilla MOSS** | Two tracks: Foundational Technology + Mission Partners. Values: open governance, community health, accessibility, security audit. Staff reviewers are technical. | Document contributors, release cadence, issue response time. Emphasize `core:no-lm` guard for AI safety track. |
| **Climate Change AI** | Focus on deployed tools + technical novelty. Require: problem significance, ML contribution, feasibility, impact pathway. Interdisciplinary teams favored. | Portfolio approach (ML + geospatial + visualization). All projects open-source + reproducible. |
| **Sloan Foundation** | Rolling deadline, ~$500K typical. Program officers are technical. Lead with architecture, not vision. | Emphasize sustainable maintenance, community adoption, interoperability. |
| **NSF CSSI** | ~$2M, two tracks (Framework + Elements). Require: broader impacts, sustainability, diversity/inclusion. Multi-institution preferred. | Build consortium. Articulate broader impacts explicitly. |
| **Open Philanthropy AI Safety** | Highly competitive, technical review. Theory of change must be explicit. Program officers deeply technical. | Reference relevant work: NARS, MeTTa, AIKR, capability control. Explicit theory of change. |
| **Long-Term Future Fund** | Rolling, ~$100K–$1M. Managers know AI safety landscape. Smaller awards typical but can scale. | Reference NARS, MeTTa, AIKR, capability control. Frame as bounded cognition / governance. |
| **DOE SBIR** | Phase I ~$250K for 6-12 months, feasibility focus. Submit via ConnectWerx. Commercialization plan required. | **Budget itemization critical** (last rejection cited vague budget). Identify national lab/industry partners early. |
| **NSF America's Seed Fund** | Rolling pitch submission. Project Suitability Assessment first (1-2 month turnaround). Phase I ~$250K, Phase II ~$1M. | Broader impacts must be clearly articulated. Start Suitability Assessment early. |

**Global Pattern:** "Last rejection cited vague budget. Always itemize." (2026-11-06)

---

### 7.6 License Compliance Matrix

| Project | License | DOE SBIR | NSF SBIR | NLnet PET | NGI Zero | MOSS | CCAI | Sloan | NSF CSSI | Open Phil | LTFF |
|---------|---------|----------|----------|-----------|----------|------|------|-------|----------|-----------|------|
| Computronium | MIT | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Notention9 | MIT | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| OpenCode-SpaceGraph | MIT | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Senars12 | MIT | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| SpaceGraphJS7 | MIT | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Sumonix | LGPL-2.1 | ✓* | ✓* | ✓* | ✓* | ✓* | ✓* | ✓* | ✓* | ✓ | ✓ |
| TrikeShed | MIT | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

*LGPL-2.1 may limit some commercial/SBIR paths — flagged in Sumonix differentiators. All funders accept OSI-approved licenses; LGPL-2.1 is OSI-approved but copyleft may concern commercial partners.

**Key:** ✓ = compliant, ✓* = compliant with caveat

---

### 7.7 Budget Alignment Summary

*High-level view: do the proposed work packages fit within funder budget categories and limits?*

| Edge | Funder Budget Cap | Proposed Work Packages | Alignment Assessment |
|------|-------------------|------------------------|----------------------|
| Computronium → DOE SBIR | Personnel ≤70%, Equipment ≤20%, Travel ≤5%, Subcontracting ≤33%, Indirect ≤30% | Phase I proposal (1 mo), Partner recruitment (2 mo), Entity formation (1 mo), Budget itemization (1 mo) | **Tight but feasible.** Personnel (PI + dev) fits ≤70%. GPU compute fits Equipment ≤20%. Travel for DOE meetings fits ≤5%. Entity formation + partner recruitment may need Subcontracting. Indirect 30% at DOE limit. |
| Notention → NLnet PET | Personnel ≤70%, Travel ≤10%, Equipment ≤15%, Subcontracting ≤30% | Core hardening (6 mo), Transport diversity (4 mo), Privacy UX (3 mo), Ecosystem integration (3 mo) | **Good fit.** 16 months of dev work fits Personnel ≤70%. Meshtastic hardware fits Equipment ≤15%. EU legal rep / relay hosting fits Subcontracting ≤30%. Travel for Nostr events fits ≤10%. |
| Other edges | Various | Various | **Not yet analyzed** — 38 edges in `discovered` lack work packages and budget alignment. |

---

### 7.8 Team Capacity Note

**Current State:** All 7 projects are single-maintainer (or very small core team). This is a known constraint for:
- **DOE SBIR / NSF SBIR:** Require US small business entity — entity formation in progress as work package.
- **NLnet PET / NGI Zero:** Require EU entity or EU-based collaborator — not yet secured.
- **NSF CSSI / Sloan:** Prefer multi-institution teams — would need consortium partners.

**Mitigation Strategy (documented in edge work packages):**
- Entity formation (LLC/C-corp) as explicit work package for SBIR eligibility.
- Partner recruitment (national lab Co-PI, utility advisor, hardware partner) as explicit work package.
- EU collaborator / subcontracting for NGI Zero / NLnet PET.
- Contractor budget lines included in work packages where specialized skills needed (CRDT, cryptography, NixOS).

**Grant Writer Implication:** Proposals should frame single-maintainer as "focused technical leadership with explicit partnership plan" not "resource gap." The workspace tracks partnership recruitment as funded work packages with milestones.

---

*End of Grant Writer Appendix. Technical details (differentiators, tech stacks, scientific programs, fit analysis dimensions, schema reference) are in Sections 1–4 and the data.json files.*