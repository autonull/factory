#!/usr/bin/env node
/**
 * Migration: fitDimensions → fitAnalysis
 * Converts arbitrary 0-1 scores to evidence-based assessments per dimension.
 */

const fs = require('fs');
const path = require('path');

const EDGES_DIR = path.join(__dirname, 'project_opportunity');
const PROJECTS_DIR = path.join(__dirname, 'projects');
const OPPORTUNITIES_DIR = path.join(__dirname, 'opportunities');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

const VALID_EVIDENCE_CLASS = ['measured', 'observed', 'hypothesized', 'asserted'];

function validateFitAnalysis(fitAnalysis) {
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  for (const dim of dims) {
    if (!fitAnalysis[dim]) {
      throw new Error(`Missing dimension: ${dim}`);
    }
    const d = fitAnalysis[dim];
    if (!d.assessment || typeof d.assessment !== 'string') {
      throw new Error(`${dim}: missing assessment string`);
    }
    if (!d.evidenceClass || !VALID_EVIDENCE_CLASS.includes(d.evidenceClass)) {
      throw new Error(`${dim}: invalid evidenceClass "${d.evidenceClass}"`);
    }
    if (!Array.isArray(d.evidenceRefs)) {
      throw new Error(`${dim}: evidenceRefs must be array`);
    }
    if (!Array.isArray(d.criteriaMet)) {
      throw new Error(`${dim}: criteriaMet must be array`);
    }
    if (!Array.isArray(d.gaps)) {
      throw new Error(`${dim}: gaps must be array`);
    }
  }
}

// Build fitAnalysis for each edge
const FIT_ANALYSES = {

  // ============= COMPUTRONIUM =============

  'computronium--climate-change-ai-grants': {
    technicalAlignment: {
      assessment: "Strong alignment: Computronium's 6-axis ontology (Substrate×Geometry×StateDyn×Plasticity×Credit×Update) and experiment kernel with 48 objectives directly address CCAI's focus on ML for climate via energy-aware substrates and physics-constrained learning. Substrate models (digital, memristive, neuromorphic, photonic, quantum) enable hardware-aware algorithm search for climate applications.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/ontology/axes.py",
        "computronium/experiment/kernel.py:ExperimentKernel",
        "computronium/substrate/models.py",
        "CCAI call: ML for climate (grid, materials, carbon capture)"
      ],
      criteriaMet: ["physics-constrained ML", "substrate-aware search", "energy-aware substrates", "reproducible experiment campaigns"],
      gaps: ["No published climate-domain results", "Requires climate-domain collaborator", "Physical hardware validation not done"]
    },
    missionAlignment: {
      assessment: "CCAI's mission (ML for climate impact) aligns with Computronium's energy-minimization dynamics and substrate-aware search. Grid stability, renewable forecasting, and materials discovery are explicit climate-relevant applications.",
      evidenceClass: "observed",
      evidenceRefs: [
        "CCAI Innovation Grants call",
        "computronium/dynamics/energy_minimization.py",
        "computronium/substrate/models.py"
      ],
      criteriaMet: ["grid stability", "renewable forecasting", "materials discovery", "energy-aware computing"],
      gaps: ["No climate-specific demo or results yet"]
    },
    communityFit: {
      assessment: "Computronium is early-stage (single maintainer, pre-community). CCAI values open science and collaboration; the framework's open experiment kernel and verification taxonomy support this but community adoption metrics are absent.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["computronium repo: single maintainer", "CCAI evaluation criteria: open science"],
      criteriaMet: ["open experiment kernel", "verification taxonomy public"],
      gaps: ["No downstream users", "No climate-domain collaborators", "Single-maintainer risk"]
    },
    timelineFeasibility: {
      assessment: "Experiment kernel is operational (11 stages, 48 objectives). Climate benchmark suite (WP1) and efficient ML search (WP2) feasible within grant period. Critical path: climate collaborator recruitment and dataset access.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["computronium/experiment/kernel.py:ExperimentKernel.run_stages", "WP timelines: 8-12 weeks per experiment"],
      criteriaMet: ["kernel operational", "substrate models ready", "dynamics implemented"],
      gaps: ["Climate collaborator needed", "Grid dataset access pending", "Photonic simulator access pending"]
    },
    resourceMatch: {
      assessment: "Framework complete; needs climate collaborator and HPC allocation for Pareto sweeps. $150K CCAI grant covers personnel and compute. Single maintainer limits parallel work streams.",
      evidenceClass: "observed",
      evidenceRefs: ["CCAI grant amount: $150K", "computronium: single maintainer", "HPC allocation needed for E3"],
      criteriaMet: ["framework ready", "grant covers compute/personnel"],
      gaps: ["HPC allocation pending", "Single maintainer bottleneck", "No climate-domain personnel"]
    },
    differentiation: {
      assessment: "Unique: 6-axis composable ontology + 11-stage experiment kernel with Pareto promotion + 5-level verification taxonomy (CI-enforced). No existing platform combines substrate-aware search with statistical rigor and banned overclaim enforcement.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/ontology/axes.py (6-axis composition)",
        "computronium/experiment/kernel.py (48 objectives, Pareto promotion)",
        "computronium/verification/taxonomy.py (L1-L5, CI enforcement)"
      ],
      criteriaMet: ["novel ontology", "verification taxonomy", "reproducible search", "substrate diversity"],
      gaps: []
    }
  },

  'computronium--doe-sbir-2026-fall': {
    technicalAlignment: {
      assessment: "Strong alignment: Computronium's energy-minimization dynamics, Lyapunov stability, spectral radius analysis, and substrate models (digital, memristive, neuromorphic, photonic, quantum) directly address DOE's physics-constrained ML, grid resilience, and energy innovation topics. Experiment kernel enables feasibility demonstration with statistical rigor.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/dynamics/energy_minimization.py",
        "computronium/substrate/models.py",
        "DOE SBIR Fall 2026 topics: grid innovation, nuclear detection, energy innovation"
      ],
      criteriaMet: ["physics-constrained ML", "substrate-native learning", "energy-aware computing", "grid resilience", "reproducible feasibility demo"],
      gaps: ["No DOE/energy-domain track record", "Physical hardware validation not done"]
    },
    missionAlignment: {
      assessment: "DOE mission relevance is high: Fall 2026 topics explicitly include grid innovation, nuclear detection, cybersecurity, and energy innovation. Computronium's substrate-aware search for energy-efficient learning mechanisms maps directly.",
      evidenceClass: "observed",
      evidenceRefs: [
        "DOE SBIR Fall 2026 announcement",
        "computronium/ontology/axes.py (Substrate axis includes neuromorphic, photonic, quantum)",
        "computronium/dynamics/"
      ],
      criteriaMet: ["grid innovation", "energy innovation", "nuclear detection potential", "cybersecurity via verification"],
      gaps: ["No national lab or utility partners yet"]
    },
    communityFit: {
      assessment: "Single maintainer; SBIR requires small business entity. DOE values partnerships with national labs and industry. Community fit limited until entity formed and partners recruited.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["SBIR eligibility: US small business required", "computronium: single maintainer", "DOE review criteria: team capability 10%"],
      criteriaMet: ["framework technically ready"],
      gaps: ["Entity formation needed", "National lab Co-PI needed", "Utility advisor needed", "Hardware partner needed"]
    },
    timelineFeasibility: {
      assessment: "Phase I (9 months) feasible for experiment kernel demonstration on grid/materials problems. Entity formation (1 mo) and partner recruitment (2 mo) are critical path. Budget itemization straightforward.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["SBIR Phase I: 9 months max", "Work packages: 1-2 months each", "Kernel operational"],
      criteriaMet: ["kernel ready", "work packages defined"],
      gaps: ["Entity formation on critical path", "Partner recruitment on critical path", "HPC access for Pareto sweeps"]
    },
    resourceMatch: {
      assessment: "Phase I ~$250K covers personnel (PI, dev), GPU compute, travel. Single maintainer must form entity and recruit partners. Indirect costs (30%) within DOE limits.",
      evidenceClass: "observed",
      evidenceRefs: ["SBIR Phase I budget: ~$250K", "DOE budget categories: personnel ≤70%, equipment ≤20%", "computronium: single maintainer"],
      criteriaMet: ["budget scope matches", "compute needs within equipment budget"],
      gaps: ["Single-maintainer risk for SBIR", "No commercialization partners identified", "Entity not yet formed"]
    },
    differentiation: {
      assessment: "Unique: composable 6-axis ontology for algorithm-hardware co-design + experiment kernel with statistical rigor (power analysis, Pareto promotion) + 5-level verification taxonomy (CI-enforced banned overclaim phrases). No existing SBIR proposal combines these.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/ontology/axes.py (6-axis composition for co-design)",
        "computronium/experiment/kernel.py (statistical promotion, 48 objectives)",
        "computronium/verification/taxonomy.py (L1-L5, CI enforcement)"
      ],
      criteriaMet: ["novel ontology", "verification taxonomy", "reproducible search", "substrate diversity"],
      gaps: []
    }
  },

  'computronium--long-term-future-fund': {
    technicalAlignment: {
      assessment: "Moderate alignment: Computronium's verification taxonomy (L1-L5) and experiment kernel provide infrastructure for AI safety research (generalization bounds, failure mode discovery, robustness). However, the framework is general ML infrastructure, not AI-safety-specific.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/verification/taxonomy.py (L1-L5)",
        "computronium/experiment/kernel.py (statistical power, Pareto promotion)",
        "LTFF priorities: AI alignment, governance, existential risk reduction"
      ],
      criteriaMet: ["verification infrastructure", "systematic search", "statistical rigor", "bounded claims"],
      gaps: ["Not AI-safety-specific", "No alignment-relevant campaigns run", "Verification library not packaged separately"]
    },
    missionAlignment: {
      assessment: "LTFF funds existential risk reduction via AI alignment. Computronium could serve as testbed for alignment-relevant questions (generalization, failure modes, interpretability) but requires explicit connection to safety questions and alignment researcher partners.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["LTFF focus: AI alignment, interpretability, governance", "computronium: general ML infrastructure"],
      criteriaMet: ["infrastructure for safety research"],
      gaps: ["No concrete safety questions defined", "No alignment researcher partners", "No safety-relevant experiments designed"]
    },
    communityFit: {
      assessment: "Single maintainer, no alignment community presence. LTFF values track record in AI safety. Computronium's ML/physics community is distinct from alignment community.",
      evidenceClass: "observed",
      evidenceRefs: ["computronium: single maintainer", "LTFF: AI safety track record valued"],
      criteriaMet: ["open source", "verification tooling available"],
      gaps: ["No alignment community connections", "No safety publications", "Single maintainer"]
    },
    timelineFeasibility: {
      assessment: "Verification library extraction (WP1) feasible in 3-4 months. Safety-relevant campaigns (WP2) need alignment collaborator. Governance tooling (WP4) depends on adoption.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Verification library extraction", "WP2: Safety-relevant campaigns need partner"],
      criteriaMet: ["verification code exists"],
      gaps: ["Alignment collaborator needed", "Safety experiments not designed", "Long timeline for community building"]
    },
    resourceMatch: {
      assessment: "LTFF grants typically $100K-$500K. Personnel + compute fit. Single maintainer limits scope; needs alignment collaborator for credible safety work.",
      evidenceClass: "observed",
      evidenceRefs: ["LTFF typical grant: $100K-$500K", "computronium: single maintainer"],
      criteriaMet: ["budget feasible for infrastructure work"],
      gaps: ["No alignment personnel", "Safety expertise gap"]
    },
    differentiation: {
      assessment: "Unique: 5-level verification taxonomy with CI enforcement + experiment kernel with statistical power analysis + composable substrate search. Could differentiate as 'alignment testbed infrastructure' if safety connections made explicit.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/verification/taxonomy.py (L1-L5, banned phrases)",
        "computronium/experiment/kernel.py (power analysis, 63 seeds/group)",
        "computronium/ontology/axes.py (6-axis composition)"
      ],
      criteriaMet: ["verification taxonomy unique", "statistical rigor unique", "substrate search unique"],
      gaps: ["Not positioned for AI safety"]
    }
  },

  'computronium--nsf-americas-seed-fund': {
    technicalAlignment: {
      assessment: "Weak alignment: Computronium is a research framework, not a commercial product. NSF SBIR requires product-market fit, commercialization plan, and IP strategy. Substrate models and energy dynamics are technically relevant but not packaged as energy-sector product.",
      evidenceClass: "observed",
      evidenceRefs: ["computronium: research framework", "NSF SBIR: commercialization required", "computronium/substrate/models.py"],
      criteriaMet: ["energy-aware substrate models", "physics-constrained optimization"],
      gaps: ["No energy-domain product", "No pilot customers", "Framework vs. product tension", "No IP strategy for commercialization"]
    },
    missionAlignment: {
      assessment: "NSF SBIR seeks high-risk/high-reward deep tech with societal impact. Computronium's energy-efficient computing has societal relevance but lacks commercial pathway. Broader impacts (privacy, decentralization) not central to Computronium.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["NSF SBIR: commercial potential 30%, broader impacts 20%", "computronium: no commercialization plan"],
      criteriaMet: ["deep tech", "societal impact potential"],
      gaps: ["No commercialization plan", "No market definition", "No customer discovery"]
    },
    communityFit: {
      assessment: "Single maintainer, no business co-founder. NSF SBIR requires US small business entity and commercial team. Community fit very low without entity formation and business partnership.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF SBIR: US small business required", "computronium: single maintainer, no business co-founder"],
      criteriaMet: [],
      gaps: ["Entity formation needed", "Business co-founder needed", "Commercial team absent"]
    },
    timelineFeasibility: {
      assessment: "Project Suitability Assessment (1 mo) feasible. Energy product definition (WP1) and pilot data (WP2) require sector partners and real data — timeline uncertain without them.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Energy product definition", "WP2: Pilot data needs real grid/materials data"],
      criteriaMet: ["PSA can be prepared"],
      gaps: ["Energy product undefined", "No sector partners", "No real data access"]
    },
    resourceMatch: {
      assessment: "Phase I ~$250K feasible for product definition + pilot. But single maintainer lacks commercial expertise; needs business co-founder and sector advisors for credible SBIR.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF SBIR Phase I: ~$250K", "computronium: single technical maintainer"],
      criteriaMet: ["budget sufficient for technical work"],
      gaps: ["No commercial personnel", "No sector advisors", "No pilot budget"]
    },
    differentiation: {
      assessment: "Technical differentiation exists (6-axis ontology, substrate-aware search) but commercial differentiation unclear. Without product definition and IP strategy, cannot articulate competitive advantage in energy market.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["computronium/ontology/axes.py", "computronium/substrate/models.py"],
      criteriaMet: ["novel technical approach"],
      gaps: ["No product", "No IP strategy", "No market positioning"]
    }
  },

  'computronium--nsf-cyberinfrastructure': {
    technicalAlignment: {
      assessment: "Very strong alignment: Computronium provides cyberinfrastructure for physics-constrained ML research — composable experiment kernel (RunSpec, 11 stages, 48 objectives, DuckDB evidence store), 5-level verification taxonomy (CI-enforced), 6-axis ontology with compatibility matrix, and substrate models. Exactly the kind of reusable, composable infrastructure NSF CSSI seeks.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/experiment/kernel.py (RunSpec, stages, policies, objectives, DuckDB)",
        "computronium/verification/taxonomy.py (L1-L5, CI enforcement)",
        "computronium/ontology/axes.py (6 axes, compose_joint_system)",
        "NSF CSSI: cyberinfrastructure for scientific software, reproducibility, community infrastructure"
      ],
      criteriaMet: ["reproducible experiment infrastructure", "verification/reproducibility", "composable ontology", "community infrastructure", "scientific software sustainability"],
      gaps: ["No formal academic partners yet", "Physical hardware validation not done", "Broader impacts plan needs development", "Single-maintainer sustainability risk"]
    },
    missionAlignment: {
      assessment: "NSF CSSI mission: sustained scientific innovation via cyberinfrastructure. Computronium's experiment kernel + verification + ontology is purpose-built for this. Science project deployment (not just infrastructure) is required — needs domain collaborators.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF CSSI: science project deployment required", "computronium: infrastructure ready, needs science partners"],
      criteriaMet: ["cyberinfrastructure for ML/physics", "reproducibility built-in", "sustained innovation via systematic search"],
      gaps: ["No science project partners yet", "No deployed science use case"]
    },
    communityFit: {
      assessment: "Single maintainer (autonull org). NSF CSSI requires multi-institution collaboration and sustainability plan. Community fit low until Co-PIs recruited and governance established.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF CSSI: multi-institution collaboration required", "computronium: single maintainer"],
      criteriaMet: ["open source", "documentation site exists"],
      gaps: ["No Co-PIs", "No multi-institution structure", "Governance not established", "Single-maintainer bus factor"]
    },
    timelineFeasibility: {
      assessment: "Framework proposal (WP2) feasible in 3-4 months with partners. Partnership development (WP1: recruit Co-PIs from neuromorphic, photonic, neuroscience labs) is critical path. Broader impacts (WP3) and sustainability (WP4) need 6-12 months.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Partnership development (Co-PIs)", "WP2: Framework proposal", "NSF CSSI: 36 months max"],
      criteriaMet: ["infrastructure components ready"],
      gaps: ["Co-PI recruitment critical path", "Science project deployment timeline uncertain"]
    },
    resourceMatch: {
      assessment: "NSF CSSI up to $2M over 36 months. Personnel (65%), equipment (25%), travel (10%). Computronium needs Co-PIs for personnel budget; compute/HPC fits equipment. Single maintainer limits personnel capacity.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF CSSI: $2M, personnel ≤65%", "computronium: single maintainer"],
      criteriaMet: ["budget categories match needs"],
      gaps: ["Need Co-PIs for personnel budget", "HPC access for equipment budget"]
    },
    differentiation: {
      assessment: "Unique: composable 6-axis ontology for ML substrate search + 11-stage experiment kernel with statistical promotion + 5-level verification taxonomy (CI-enforced) + self-contained documentation with architecture map. No existing cyberinfrastructure combines these for physics-constrained ML.",
      evidenceClass: "measured",
      evidenceRefs: [
        "computronium/ontology/axes.py (compose_joint_system API)",
        "computronium/experiment/kernel.py (Pareto promotion, schema versioning)",
        "computronium/verification/taxonomy.py (banned overclaim phrases, CI)",
        "docs/: zoomable architecture map, cheatsheet"
      ],
      criteriaMet: ["novel ontology", "verification taxonomy", "reproducible search", "documentation excellence"],
      gaps: []
    }
  },

  'computronium--sloan-foundation-software': {
    technicalAlignment: {
      assessment: "Perfect alignment: Computronium is open-source scientific software with modular architecture (pyproject.toml extras), self-contained documentation (zoomable architecture map, cheatsheet, acceptance tests), 5-level verification taxonomy (machine-checked claims, banned phrases), and experiment kernel with statistical rigor. Exactly what Sloan's Scientific Software program funds.",
      evidenceClass: "measured",
      evidenceRefs: [
        "PURPOSE.md: 8 potential outcomes from discovery to negative-result utility",
        "pyproject.toml: modular extras, lazy imports, torchvision/dashboard optional",
        "computronium/verification/taxonomy.py: 5-level, banned phrases, machine-checked",
        "docs/: self-contained site, zoomable architecture map, cheatsheet",
        "tests/acceptance/test_demo_script.py: demo commands locked against recording"
      ],
      criteriaMet: ["open source scientific software", "modular architecture", "verification/reproducibility", "documentation excellence", "sustainability planning"],
      gaps: ["Single-maintainer risk", "Downstream adoption metrics not tracked", "Python 3.14+ limits adoption", "Hardware validation computational only"]
    },
    missionAlignment: {
      assessment: "Sloan funds sustainable, interoperable research software. Computronium's PURPOSE.md explicitly maps outcomes, verification taxonomy enforces credibility, modular extras enable interoperability. Strong mission match if governance expanded.",
      evidenceClass: "measured",
      evidenceRefs: ["Sloan: software sustainability, interoperability, open science", "computronium/PURPOSE.md", "computronium/pyproject.toml"],
      criteriaMet: ["sustainability focus", "interoperability via modular extras", "open science practices"],
      gaps: ["Governance expansion needed", "Community adoption tracking needed"]
    },
    communityFit: {
      assessment: "Single maintainer (autonull org) — Sloan emphasizes governance model, bus factor, community. Community fit currently moderate; needs steering committee, contributor pathway, CODEOWNERS, release calendar (WP1).",
      evidenceClass: "observed",
      evidenceRefs: ["Sloan: governance model, bus factor, community", "computronium: single maintainer", "WP1: Governance & community"],
      criteriaMet: ["open source", "documentation for onboarding"],
      gaps: ["No steering committee", "No contributor pathway", "No release calendar", "Bus factor = 1"]
    },
    timelineFeasibility: {
      assessment: "Governance & community (WP1: 3-4 months) and ecosystem integration (WP2: PyTorch/JAX bridges, 6 months) feasible. Documentation & onboarding (WP3: 6 months) and hardware validation partnerships (WP4: 24 months) are longer-term.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Governance & community", "WP2: Ecosystem integration", "WP3: Documentation & onboarding", "WP4: Hardware validation partnerships"],
      criteriaMet: ["framework ready for governance", "modular architecture supports integration"],
      gaps: ["Hardware validation partnerships long-term", "Community building takes time"]
    },
    resourceMatch: {
      assessment: "Sloan grants up to $500K over 24 months. Personnel (70%), equipment (20%), travel (10%), subcontracting (30%). Single maintainer limits personnel capacity; governance expansion and partnerships need funding for additional personnel.",
      evidenceClass: "observed",
      evidenceRefs: ["Sloan: $500K, personnel ≤70%", "computronium: single maintainer", "WP1-4 require additional personnel"],
      criteriaMet: ["budget categories match"],
      gaps: ["Need funding for additional maintainers", "Partnerships need travel budget"]
    },
    differentiation: {
      assessment: "Unique: PURPOSE.md outcome taxonomy + 5-level verification taxonomy (CI-enforced) + experiment kernel with statistical power analysis + modular pyproject.toml extras + self-contained docs with zoomable architecture map + acceptance-test-locked demos. No other ML framework combines all these.",
      evidenceClass: "measured",
      evidenceRefs: [
        "PURPOSE.md: outcome taxonomy",
        "computronium/verification/taxonomy.py: L1-L5, banned phrases, CI",
        "computronium/experiment/kernel.py: power analysis, 63 seeds/group",
        "pyproject.toml: modular extras",
        "docs/: zoomable map, cheatsheet",
        "tests/acceptance/: demo recording locks"
      ],
      criteriaMet: ["outcome taxonomy unique", "verification taxonomy unique", "statistical rigor unique", "docs unique", "modular architecture unique"],
      gaps: []
    }
  },

  // ============= NOTENTION =============

  'notention9--long-term-future-fund': {
    technicalAlignment: {
      assessment: "Good alignment: Notention's capability-scoped agents with runtime flag checks, privacy-by-default network gate, and semantic matching provide infrastructure for safe multi-agent coordination. Nostr transport enables decentralized, auditable communication. However, capability flags are advisory (not OS-enforced) and no formal intent alignment verification protocol exists yet.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core/src/transport/nostr.ts (publish, subscribe, encrypted DMs)",
        "@notention/agent/src/capabilities.ts (capability flags, runtime checks)",
        "@notention/core/src/network_gate.ts (privacy-by-default)",
        "@notention/core/src/matching.ts (semantic matching with scores/reasons)"
      ],
      criteriaMet: ["capability control infrastructure", "decentralized communication", "privacy-by-default", "semantic coordination"],
      gaps: ["Capability flags advisory only", "No formal alignment verification", "CRDT sync incomplete", "libp2p/HTTP bindings missing"]
    },
    missionAlignment: {
      assessment: "LTFF funds existential risk reduction. Notention's capability control at system architecture level + decentralized coordination could contribute to defense-in-depth for AI safety. Stronger with explicit alignment integration (e.g., SeNARS + Notention).",
      evidenceClass: "hypothesized",
      evidenceRefs: ["LTFF: AI alignment, governance, coordination", "Notention: capability control, decentralized coordination"],
      criteriaMet: ["capability control infrastructure", "decentralized coordination"],
      gaps: ["No explicit safety demonstration", "No alignment researcher partners", "Intent alignment protocol missing"]
    },
    communityFit: {
      assessment: "Small ecosystem, limited Nostr app interop. LTFF values track record in AI safety. Notention's community is privacy/decentralization-focused, not alignment-focused. Needs alignment community engagement.",
      evidenceClass: "observed",
      evidenceRefs: ["Notention: small Nostr ecosystem", "LTFF: AI safety track record"],
      criteriaMet: ["open source", "protocol spec public (README2.md)"],
      gaps: ["No alignment community presence", "Limited Nostr interop", "Small user base"]
    },
    timelineFeasibility: {
      assessment: "Multi-agent safety demo (WP1: 6 months) needs SeNARS integration. Protocol standardization (WP2: 4 months) via NIP proposals feasible. Cross-device sync (WP3: 5 months) needs CRDT completion. Ecosystem growth (WP4: 6 months) long-term.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Multi-agent safety demo", "WP2: Protocol standardization", "WP3: Cross-device sync", "WP4: Ecosystem growth"],
      criteriaMet: ["simulator operational", "protocol spec exists"],
      gaps: ["CRDT sync incomplete", "SeNARS integration not started", "NIP process timeline uncertain"]
    },
    resourceMatch: {
      assessment: "LTFF grants $100K-$500K. Notention team is small (core + simulator). Personnel + compute fit. Needs alignment collaborator for credible safety work.",
      evidenceClass: "observed",
      evidenceRefs: ["LTFF typical grant", "Notention: small team"],
      criteriaMet: ["budget feasible for core team"],
      gaps: ["No alignment personnel", "Limited team capacity"]
    },
    differentiation: {
      assessment: "Unique: local-first PWA + Nostr transport + capability-scoped agents with runtime checks + semantic matching (constraints vs facts with scores/reasons) + multi-agent simulator. Combines privacy, decentralization, and capability control in one stack.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core: local-first, Nostr, capability flags",
        "@notention/agent: MCP tools, browser actions, skill approvals",
        "@notention/simulator: multi-agent coordination scenarios",
        "README2.md: protocol spec (CBOR, content-addressed identity, sealed envelopes)"
      ],
      criteriaMet: ["local-first + decentralized + capability control", "semantic matching with explanations", "protocol spec complete", "simulator operational"],
      gaps: ["CRDT sync incomplete", "libp2p/HTTP missing"]
    }
  },

  'notention9--mozilla-open-source-support': {
    technicalAlignment: {
      assessment: "Good alignment: Notention's local-first PWA (works offline, no account), Nostr transport (user holds keys, no platform lock-in), encrypted DMs (NIP-44), capability-scoped agents (browser/file/API access gated), and privacy-by-default network gate directly embody Mozilla's local-first, privacy-by-default, open-protocols priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/ui: local-first PWA, map/timeline/network views, encrypted chat",
        "@notention/core: Nostr transport, encrypted DMs, privacy gates",
        "@notention/agent: MCP tools, capability-checked browser actions, skill approvals",
        "Mozilla priorities: local-first, privacy-by-default, open protocols, community health"
      ],
      criteriaMet: ["local-first PWA", "privacy-by-default", "open protocols (Nostr)", "user sovereignty (keys)", "encrypted communication"],
      gaps: ["Smaller community than major Mozilla projects", "CRDT sync incomplete", "Browser extension not built", "Mobile PWA install flow needs polish"]
    },
    missionAlignment: {
      assessment: "Strong mission alignment: user sovereignty, offline capability, encrypted communication, open governance (open issues, RFC process) directly match Mozilla's mission. Community health metrics need demonstration.",
      evidenceClass: "measured",
      evidenceRefs: ["Mozilla mission: user sovereignty, privacy, open web", "Notention: user holds keys, offline-first, Nostr, open governance"],
      criteriaMet: ["user sovereignty", "privacy-by-default", "open protocols", "open governance"],
      gaps: ["Community health metrics not demonstrated", "Accessibility compliance not verified"]
    },
    communityFit: {
      assessment: "Smaller community than OpenCode/SpaceGraphJS. Mozilla requires demonstrated community health (contributors, issue response, governance). Notention has open governance but metrics not tracked. Needs contributor growth and accessibility audit.",
      evidenceClass: "observed",
      evidenceRefs: ["Mozilla MOSS: community health metrics required", "Notention: small community, open issues/RFCs"],
      criteriaMet: ["open governance", "open issues/RFC process"],
      gaps: ["No contributor metrics", "No issue response tracking", "Accessibility not audited", "Small user base"]
    },
    timelineFeasibility: {
      assessment: "Privacy UX hardening (WP1: 3 months) and Nostr ecosystem contribution (WP2: 4 months) feasible. Cross-device sync (WP3: 5 months) needs CRDT. Mozilla integration demo (WP4: 3 months) and accessibility audit (WP5: 2 months) feasible but depend on CRDT.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Privacy UX hardening", "WP2: Nostr ecosystem contribution", "WP3: Cross-device sync", "WP4: Mozilla integration demo", "WP5: Accessibility audit"],
      criteriaMet: ["core features operational", "protocol spec exists"],
      gaps: ["CRDT sync blocks WP3", "Browser extension not started", "Accessibility audit not started"]
    },
    resourceMatch: {
      assessment: "MOSS up to $250K. Personnel (80%), contractor (40%), travel (10%), equipment (15%). Small team fits; needs accessibility contractor and potentially browser extension developer.",
      evidenceClass: "observed",
      evidenceRefs: ["MOSS: $250K, personnel ≤80%", "Notention: small team"],
      criteriaMet: ["budget fits core team"],
      gaps: ["Accessibility contractor needed", "Browser extension dev needed"]
    },
    differentiation: {
      assessment: "Unique: local-first PWA + Nostr (decentralized, user keys) + capability-scoped agents (runtime flag checks) + semantic matching (constraints vs facts) + encrypted chat + multi-agent simulator. Combines privacy, decentralization, and agent capability control in one privacy-by-default stack.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/ui: local-first PWA, encrypted chat",
        "@notention/core: Nostr transport, capability flags, privacy gates",
        "@notention/agent: MCP tools, browser actions, skill approvals",
        "@notention/simulator: multi-agent coordination"
      ],
      criteriaMet: ["local-first + decentralized + capability control", "semantic matching with explanations", "encrypted communication", "simulator for coordination"],
      gaps: ["CRDT sync incomplete", "libp2p/HTTP missing"]
    }
  },

  'notention9--ngi-zero-pet': {
    technicalAlignment: {
      assessment: "Very strong alignment: Notention's Nostr transport (publish/subscribe/discovery/profiles/NIP-44), protocol spec (canonical CBOR, content-addressed identity, sealed envelopes), privacy-by-default network gate, and Meshtastic LoRa mesh directly address NGI Zero PET's priorities: privacy, internet architecture, decentralized infrastructure, open standards, user sovereignty.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core/src/transport/nostr.ts (full Nostr stack)",
        "README2.md: protocol spec (CBOR, content-addressed identity, sealed envelopes)",
        "@notention/core/src/network_gate.ts (privacy-by-default)",
        "@notention/transport/meshtastic.ts (LoRa mesh, CBOR notes)",
        "NGI Zero priorities: privacy, internet architecture, decentralized infra, open standards"
      ],
      criteriaMet: ["Nostr transport complete", "protocol spec complete", "privacy-by-default", "Meshtastic LoRa mesh", "encrypted DMs (NIP-44)"],
      gaps: ["EU establishment required", "NIP proposals not submitted", "CRDT sync incomplete", "libp2p/HTTP bindings missing"]
    },
    missionAlignment: {
      assessment: "Perfect mission alignment: NGI Zero funds privacy-enhancing technologies for internet architecture. Notention builds decentralized, user-sovereign communication infrastructure on open standards (Nostr, CBOR, Meshtastic). Direct match.",
      evidenceClass: "measured",
      evidenceRefs: ["NGI Zero: privacy, internet architecture, decentralized infra, user sovereignty", "Notention: Nostr, CBOR, Meshtastic, user keys, privacy gates"],
      criteriaMet: ["privacy-enhancing tech", "internet architecture (Nostr)", "decentralized infrastructure", "open standards", "user sovereignty"],
      gaps: ["EU entity/partner required"]
    },
    communityFit: {
      assessment: "NGI Zero requires EU establishment and community impact. Notention has small Nostr community; needs EU partner and NIP proposals for standards-track contribution. Community fit moderate — strong tech, weak EU presence.",
      evidenceClass: "observed",
      evidenceRefs: ["NGI Zero: EU entity required, standards contribution", "Notention: small Nostr community, no NIPs yet"],
      criteriaMet: ["open standards (Nostr, CBOR)", "MIT licensed"],
      gaps: ["No EU entity/partner", "No NIP proposals submitted", "Limited community impact metrics"]
    },
    timelineFeasibility: {
      assessment: "Nostr protocol contributions (WP1: 4 months) feasible — protocol spec ready. GDPR compliance (WP2: 3 months) needs EU legal rep. Transport standardization (WP3: 4 months) needs libp2p/HTTP work. Reference deployment (WP4: 3 months) needs EU relays. EU partner recruitment critical path.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Nostr protocol contributions", "WP2: GDPR compliance package", "WP3: Transport standardization", "WP4: Reference deployment"],
      criteriaMet: ["protocol spec complete", "Nostr transport operational"],
      gaps: ["EU partner recruitment critical path", "libp2p/HTTP work needed", "EU relay hosting needed"]
    },
    resourceMatch: {
      assessment: "NGI Zero up to €50K. Personnel (70%), travel (10%), equipment (15%), subcontracting (30%). EU legal rep (subcontracting) mandatory for non-EU. Small team fits; EU partner may need subcontracting budget.",
      evidenceClass: "observed",
      evidenceRefs: ["NGI Zero: €50K, personnel ≤70%, EU legal rep mandatory", "Notention: small team"],
      criteriaMet: ["budget fits core team + EU rep"],
      gaps: ["EU legal rep cost", "EU partner subcontracting"]
    },
    differentiation: {
      assessment: "Unique: Nostr + Meshtastic LoRa mesh + semantic matching + capability-scoped agents + privacy-by-default network gate + local-first PWA. Combines internet-standard decentralized comms (Nostr) with off-grid mesh (Meshtastic) and semantic coordination — no other project spans this stack.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core: Nostr + capability flags + privacy gates",
        "@notention/transport/meshtastic.ts: LoRa mesh, CBOR",
        "@notention/core/src/matching.ts: semantic matching with scores/reasons",
        "README2.md: canonical CBOR, content-addressed identity, sealed envelopes"
      ],
      criteriaMet: ["Nostr + Meshtastic unique combo", "semantic matching on decentralized net", "capability control on mesh", "privacy-by-default architecture"],
      gaps: ["CRDT sync incomplete", "libp2p/HTTP missing"]
    }
  },

  'notention9--nlnet-pet-2027': {
    technicalAlignment: {
      assessment: "Very strong alignment: Notention's Nostr transport, encrypted DMs (NIP-44), capability-scoped agents, local-first PWA, privacy-by-default network gate, and protocol spec (CBOR, content-addressed identity, sealed envelopes) directly address NLnet PET's privacy-enhancing technologies, open standards, and decentralized infrastructure pillars.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core: note model, privacy gates, Nostr transport, encrypted chat",
        "@notention/agent: MCP tools, capability flags, runtime checks",
        "@notention/ui: local-first PWA, encrypted Nostr DMs working",
        "@notention/simulator: multi-agent decentralized coordination",
        "README2.md: protocol spec (CBOR, content-addressed identity, sealed envelopes)"
      ],
      criteriaMet: ["local-first architecture", "Nostr decentralized comms", "encrypted DMs (NIP-44)", "capability-scoped agents", "privacy-by-default", "protocol spec", "MIT licensed"],
      gaps: ["CRDT sync for multi-device incomplete", "libp2p/HTTP bindings missing", "Payment/trust note types not built"]
    },
    missionAlignment: {
      assessment: "Perfect mission alignment: NLnet PET funds privacy-enhancing technologies, open standards, decentralized infrastructure. Notention is a local-first, user-sovereign semantic coordination network on Nostr with capability control — direct match to all three pillars.",
      evidenceClass: "measured",
      evidenceRefs: ["NLnet PET: privacy, open standards, decentralized infra, internet architecture", "Notention: local-first, Nostr, capability control, MIT licensed, open governance"],
      criteriaMet: ["privacy-enhancing", "open standards (Nostr, CBOR)", "decentralized infrastructure", "internet architecture"],
      gaps: ["EU entity/partner preferred"]
    },
    communityFit: {
      assessment: "NLnet values community impact and sustainability. Notention has small but growing Nostr community; open governance (MIT, open issues/RFCs). Needs Nostr client interop and relay sustainability for stronger community fit.",
      evidenceClass: "observed",
      evidenceRefs: ["NLnet: community impact, sustainability", "Notention: small Nostr community, open governance"],
      criteriaMet: ["open source (MIT)", "open governance", "protocol spec public"],
      gaps: ["Small community", "Relay sustainability not addressed", "Nostr client interop not demonstrated"]
    },
    timelineFeasibility: {
      assessment: "Core hardening (WP1: 6 months) — CRDT sync, sealed envelopes, content-addressed identity. Transport diversity (WP2: 4 months) — libp2p, HTTP, Meshtastic. Privacy UX (WP3: 3 months). Ecosystem integration (WP4: 3 months). Feasible but CRDT is critical path.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Core hardening (6 mo)", "WP2: Transport diversity (4 mo)", "WP3: Privacy UX (3 mo)", "WP4: Ecosystem integration (3 mo)"],
      criteriaMet: ["protocol spec complete", "Nostr transport working", "encrypted DMs working"],
      gaps: ["CRDT sync critical path", "libp2p/HTTP not started", "Meshtastic stability needs work"]
    },
    resourceMatch: {
      assessment: "NLnet PET €50K. Personnel (70%), travel (10%), equipment (15%), subcontracting (30%). EU entity preferred — may need EU partner/subcontracting. Small team fits; CRDT work may need additional engineer.",
      evidenceClass: "observed",
      evidenceRefs: ["NLnet PET: €50K, personnel ≤70%, EU entity preferred", "Notention: small team"],
      criteriaMet: ["budget fits core team"],
      gaps: ["EU entity/partner may need subcontracting", "CRDT may need additional engineer"]
    },
    differentiation: {
      assessment: "Unique: semantic matching (constraints vs facts with scores/reasons) on Nostr + capability-scoped agents with runtime flag checks + local-first PWA + Meshtastic LoRa mesh + sealed envelope protocol. No other PET project combines semantic coordination, capability control, and off-grid mesh.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core/src/matching.ts: semantic matching with scores/reasons",
        "@notention/agent/src/capabilities.ts: capability flags, runtime checks",
        "@notention/ui: local-first PWA",
        "@notention/transport/meshtastic.ts: LoRa mesh",
        "README2.md: sealed envelopes, content-addressed identity"
      ],
      criteriaMet: ["semantic matching on Nostr unique", "capability control on decentralized net", "off-grid mesh (Meshtastic)", "sealed envelope protocol"],
      gaps: ["CRDT sync incomplete", "libp2p/HTTP missing"]
    }
  },

  'notention9--nsf-americas-seed-fund': {
    technicalAlignment: {
      assessment: "Strong technical alignment: Notention's semantic kernel (facts/constraints/attestations/transitions), matching, ontology, Nostr transport, MCP tools with capability flags, and local-first PWA demonstrate deep-tech innovation. However, commercial product definition needed for SBIR.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core: semantic kernel, matching, ontology, Nostr",
        "@notention/agent: MCP tools, capability flags, browser/API actions",
        "@notention/ui: local-first PWA, map/timeline/network views, encrypted chat",
        "README2.md: protocol spec (CBOR, content-addressed identity, sealed envelopes)"
      ],
      criteriaMet: ["deep-tech innovation", "semantic kernel", "capability control", "decentralized protocol"],
      gaps: ["No commercial product defined", "No pilot customers", "CRDT sync incomplete", "libp2p bindings incomplete"]
    },
    missionAlignment: {
      assessment: "NSF SBIR seeks commercialization + broader impacts. Notention's privacy-compliant knowledge management has broader impacts (privacy, decentralization, open-source). Commercial pathway needs dual-license strategy (MIT + commercial hosted/enterprise).",
      evidenceClass: "hypothesized",
      evidenceRefs: ["NSF SBIR: commercial potential 30%, broader impacts 20%", "Notention: MIT licensed, privacy-compliant KM"],
      criteriaMet: ["broader impacts (privacy, decentralization)", "open-source sustainability"],
      gaps: ["No commercialization plan", "IP strategy undefined", "No market validation"]
    },
    communityFit: {
      assessment: "NSF SBIR requires US small business entity. Notention team primarily technical; may need business co-founder. Early-stage commercial traction — need pilot customers. Community fit low without entity and commercial team.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF SBIR: US small business required", "Notention: technical team, no business co-founder"],
      criteriaMet: ["technical team in place"],
      gaps: ["No US entity", "No business co-founder", "No pilot customers", "No commercial team"]
    },
    timelineFeasibility: {
      assessment: "Project Suitability Assessment (WP1: 1 month) feasible. Commercial pilot (WP2: 4 months) needs design partners. IP & business model (WP3: 2 months) needs legal. Phase I proposal (WP4: 1 month) feasible after pilot. Timeline tight without partners.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Project Suitability Assessment", "WP2: Commercial pilot", "WP3: IP & business model", "WP4: Phase I proposal"],
      criteriaMet: ["PSA can be prepared", "technical feasibility demonstrable"],
      gaps: ["Commercial pilot partners not identified", "IP strategy not defined", "US entity not formed"]
    },
    resourceMatch: {
      assessment: "Phase I ~$250K for 6-12 months. Personnel (70%), equipment (20%), travel (5%), subcontracting (33%). Small technical team fits; needs business co-founder and potentially IP legal budget.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF SBIR Phase I: ~$250K", "Notention: small technical team"],
      criteriaMet: ["budget fits technical team"],
      gaps: ["Business co-founder not budgeted", "IP legal not budgeted", "Pilot customer budget unclear"]
    },
    differentiation: {
      assessment: "Unique: semantic kernel (facts/constraints/attestations/transitions) + Nostr decentralized sync + capability-scoped agents + local-first PWA + encrypted chat. Privacy-compliant knowledge management with user sovereignty — differentiated from cloud-based Notion/Obsidian competitors.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core: semantic kernel, Nostr, matching",
        "@notention/agent: MCP tools, capability flags",
        "@notention/ui: local-first PWA, encrypted chat",
        "README2.md: CBOR, content-addressed identity, sealed envelopes"
      ],
      criteriaMet: ["semantic kernel unique", "Nostr sync unique", "capability control unique", "local-first + encrypted unique"],
      gaps: ["CRDT sync incomplete", "libp2p/HTTP missing", "commercial differentiation unproven"]
    }
  },

  'notention9--open-philanthropy-ai-safety': {
    technicalAlignment: {
      assessment: "Moderate alignment: Notention provides capability control infrastructure (capability flags, network gate, privacy levels) which could contribute to AI safety via defense-in-depth. However, flags are advisory (not OS-enforced), no formal capability calculus, and browser automation (Playwright) grants full browser access if flag enabled. Better framed as capability control layer, not alignment solution.",
      evidenceClass: "observed",
      evidenceRefs: [
        "@notention/core: capability flags, network gate, privacy levels, Nostr transport",
        "@notention/agent: MCP tools, browser capability check, skill approvals, API actions",
        "@notention/ui: local-first PWA, encrypted chat, capability settings"
      ],
      criteriaMet: ["capability flags", "network gate (privacy-by-default)", "MCP tool capability checks", "skill approvals"],
      gaps: ["Flags advisory, not enforced", "No capability calculus", "Playwright = full browser if enabled", "No formal composition theory"]
    },
    missionAlignment: {
      assessment: "OpenPhil funds AI risk reduction. Notention's capability control could be a layer in defense-in-depth (SeNARS alignment + Notention capability control). But alone, not an alignment solution. Must frame as infrastructure enabling safer agent deployment.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["OpenPhil: AI alignment, control, evals, scalable oversight", "Notention: capability control infrastructure"],
      criteriaMet: ["capability control infrastructure"],
      gaps: ["Not an alignment solution", "No theory of change for risk reduction", "No red-team evaluation"]
    },
    communityFit: {
      assessment: "Small community, limited adoption. OpenPhil values track record in AI safety. Notention has no safety track record. Needs integration with alignment architectures (SeNARS) and agent frameworks (MCP, LangChain, OpenCode) for credibility.",
      evidenceClass: "observed",
      evidenceRefs: ["OpenPhil: team capability & track record 20%", "Notention: no AI safety track record"],
      criteriaMet: ["open source", "protocol spec public"],
      gaps: ["No safety track record", "Small community", "No alignment integrations yet"]
    },
    timelineFeasibility: {
      assessment: "Capability enforcement (WP1: 5 months) needs OS-level sandbox (Firejail, gVisor). Integration layer (WP2: 4 months) for MCP/OpenCode/LangChain feasible. Formal model (WP3: 6 months) for capability calculus is research project. Timeline aggressive for WP1/WP3.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Capability enforcement (OS sandbox)", "WP2: Integration layer", "WP3: Formal model"],
      criteriaMet: ["MCP tools exist", "capability flags exist"],
      gaps: ["OS sandbox not implemented", "Formal calculus research needed", "Integration with frameworks not started"]
    },
    resourceMatch: {
      assessment: "OpenPhil grants up to $5M over 36 months. Personnel (90%), compute (60%), travel (10%), contractor (50%). Notention team too small for this scale; would need significant team expansion and safety researchers.",
      evidenceClass: "observed",
      evidenceRefs: ["OpenPhil: up to $5M, large teams", "Notention: small team"],
      criteriaMet: ["budget categories flexible"],
      gaps: ["Team too small for OpenPhil scale", "No safety researchers", "Team expansion needed"]
    },
    differentiation: {
      assessment: "Unique: local-first PWA + Nostr decentralized sync + capability-scoped agents (runtime flag checks) + semantic matching + encrypted chat. As capability control layer for agent frameworks, differentiated from pure alignment approaches. But capability enforcement gap limits differentiation.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@notention/core: capability flags, network gate, Nostr",
        "@notention/agent: MCP tools, browser capability check, skill approvals",
        "@notention/ui: local-first PWA, capability settings"
      ],
      criteriaMet: ["local-first + decentralized + capability control", "semantic matching", "MCP integration ready"],
      gaps: ["No OS enforcement", "No formal calculus", "Playwright full access if enabled"]
    }
  },

  // ============= OPENCODE (SPACEGRAPH FORK) =============

  'opencode-spacegraph--mozilla-open-source-support': {
    technicalAlignment: {
      assessment: "Strong alignment: OpenCode+SpaceGraphJS provides auditable AI agent infrastructure — event-sourced session model (turn diffs, tool provenance, subagent delegation), pure model with 5-question selectors (proven against canonical fixture), SpaceGraphJS 6 published packages with contract-negotiated adapters (3 renderers), accessibility module (roving tabindex, ARIA), and security-auditable tool execution sandbox. Directly addresses Mozilla's AI transparency, developer tools, and community health priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "SPACEGRAPH.md: full design, 123 model tests, 491 renderer tests, 100 host tests, 26 e2e",
        "packages/session-ui/src/graph: pure model, 5 selectors proven against canonical fixture",
        "spacegraphjs packages: 6 published, contract-negotiated adapters, 3 renderers",
        "packages/session-graph: GraphView, toolbar, inspector, breadcrumbs, search, minimap, a11y",
        "pnpm core:no-lm guard in opencode repo (CI-enforced)"
      ],
      criteriaMet: ["auditable agent infrastructure", "event-sourced provenance", "SpaceGraphJS reusable viz", "accessibility compliance", "security-auditable sandbox", "open governance (fork contribution ladder)"],
      gaps: ["Upstream OpenCode acceptance not guaranteed", "T2.2 user study not executed", "Mobile graph mode desktop-gated", "Renderer selector not in toolbar"]
    },
    missionAlignment: {
      assessment: "Mozilla mission: AI transparency, developer tools, open protocols, community health. OpenCode+SpaceGraphJS provides transparent agent execution (event-sourced), developer tooling (OpenCode fork), and reusable visualization (SpaceGraphJS). Community health needs metrics demonstration.",
      evidenceClass: "measured",
      evidenceRefs: ["Mozilla: AI transparency, developer tools, community health", "OpenCode+SpaceGraph: event-sourced transparency, OpenCode fork, SpaceGraphJS packages"],
      criteriaMet: ["AI transparency (event-sourced)", "developer tools (OpenCode fork)", "open protocols (SpaceGraphJS contract)"],
      gaps: ["Community health metrics not demonstrated", "Accessibility audit not complete"]
    },
    communityFit: {
      assessment: "OpenCode has growing community; SpaceGraphJS has 6 published packages with external adopters (OpenCode fork, second host). Fork contribution ladder documented. Needs community adoption metrics (stars, contributors, downstream users) for MOSS.",
      evidenceClass: "observed",
      evidenceRefs: ["OpenCode: growing community", "SpaceGraphJS: 6 packages, 2+ hosts", "Fork contribution ladder documented"],
      criteriaMet: ["OpenCode community", "SpaceGraphJS adopters", "contribution ladder"],
      gaps: ["Metrics not quantified", "Downstream users not tracked", "Governance not formalized"]
    },
    timelineFeasibility: {
      assessment: "T2.2 user study (WP1: 3 months) critical — product claim depends on measured superiority over transcript. Upstream contribution (WP2: 4 months) via 4-rung ladder. Accessibility hardening (WP3: 2 months). Security audit (WP4: 3 months). Community growth (WP5: 6 months). Feasible if T2.2 completes.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: User study (T2.2)", "WP2: Upstream contribution", "WP3: Accessibility hardening", "WP4: Security audit", "WP5: Community growth"],
      criteriaMet: ["SpaceGraphJS a11y module exists", "contribution ladder documented", "CI-enforced no-lm guard"],
      gaps: ["T2.2 not executed — stop rule if negative", "Upstream acceptance uncertain", "Security audit not started"]
    },
    resourceMatch: {
      assessment: "MOSS up to $250K. Personnel (80%), contractor (40%), travel (10%), equipment (15%). OpenCode team + SpaceGraphJS maintainer fit. Needs accessibility contractor, security audit budget, user study participant compensation.",
      evidenceClass: "observed",
      evidenceRefs: ["MOSS: $250K", "OpenCode team + SpaceGraphJS maintainer"],
      criteriaMet: ["core team in place", "budget fits"],
      gaps: ["Accessibility contractor needed", "Security audit budget", "User study compensation"]
    },
    differentiation: {
      assessment: "Unique: event-sourced session model (turn boundaries, tool calls, file reads/writes, subagent delegation) + pure graph model with 5-question selectors (proven against fixture) + SpaceGraphJS contract-negotiated renderers (3 backends) + hybrid UX (turn-map overlay, split view, inline SVG) + pnpm core:no-lm guard. No other agent infrastructure combines auditable provenance with spatial visualization.",
      evidenceClass: "measured",
      evidenceRefs: [
        "SPACEGRAPH.md: event-sourced model, 5 selectors, hybrid UX",
        "packages/session-ui/src/graph: pure model, proven selectors",
        "spacegraphjs: 6 packages, CONTRACT_VERSION=3, 3 renderers",
        "pnpm core:no-lm guard: CI-enforced"
      ],
      criteriaMet: ["event-sourced provenance unique", "pure graph model unique", "contract-negotiated renderers unique", "hybrid UX unique", "no-lm guard unique"],
      gaps: ["Upstream acceptance uncertain"]
    }
  },

  'opencode-spacegraph--open-philanthropy-ai-safety': {
    technicalAlignment: {
      assessment: "Strong alignment: OpenCode+SpaceGraphJS provides auditable AI agent infrastructure critical for AI safety — event-sourced session model with full provenance (turn diffs, tool calls, file reads/writes, subagent delegation), pure model with verified selectors, SpaceGraphJS transparency layer (3 renderers, contract-negotiated), and security-auditable sandbox. Enables oversight, interpretability, and scalable supervision.",
      evidenceClass: "measured",
      evidenceRefs: [
        "SPACEGRAPH.md: full design, test counts",
        "packages/session-ui/src/graph: pure model, 5 selectors proven",
        "pnpm core:no-lm guard (CI-enforced)",
        "Event-sourced session: turn boundaries, tool calls, file reads/writes, subagent delegation",
        "SpaceGraphJS: 6 packages, 3 renderers, contract-negotiated, capability flags"
      ],
      criteriaMet: ["auditable agent infrastructure", "event-sourced provenance", "transparent visualization", "security-auditable sandbox", "capability flags"],
      gaps: ["T2.2 user study not executed", "Upstream acceptance uncertain", "Mobile graph mode desktop-gated", "Renderer selector not in toolbar"]
    },
    missionAlignment: {
      assessment: "OpenPhil: AI alignment, interpretability, governance, evals, scalable oversight. OpenCode+SpaceGraphJS provides infrastructure for oversight (event-sourced provenance), interpretability (SpaceGraphJS visualization), and scalable supervision (capability flags, no-lm guard). Theory of change: transparent agent execution enables safety research.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["OpenPhil: oversight, interpretability, scalable oversight", "OpenCode+SpaceGraph: provenance, visualization, capability control"],
      criteriaMet: ["oversight infrastructure", "interpretability via visualization", "capability control"],
      gaps: ["No explicit safety theory of change", "No red-team evaluation", "No scaling demonstration"]
    },
    communityFit: {
      assessment: "OpenCode community growing; SpaceGraphJS has external adopters. OpenPhil values track record in AI safety. OpenCode+SpaceGraphJS has no safety track record. Needs safety researcher adoption and generalization demo (SpaceGraphJS on other agents).",
      evidenceClass: "observed",
      evidenceRefs: ["OpenPhil: team capability & track record 20%", "OpenCode: growing community", "SpaceGraphJS: 2+ hosts"],
      criteriaMet: ["open source", "external adopters", "contribution ladder"],
      gaps: ["No AI safety track record", "No safety researcher adoption", "Generalization not demonstrated"]
    },
    timelineFeasibility: {
      assessment: "T2.2 user study (WP1: 3 months) critical — stop rule if graph doesn't beat transcript. Upstream contribution (WP2: 4 months). Security audit (WP3: 2 months). Generalization demo (WP4: 4 months) — SpaceGraphJS on 2+ other agents (Hermes, Claude Code). Feasible but T2.2 is go/no-go.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: User study (T2.2)", "WP2: Upstream contribution", "WP3: Security audit", "WP4: Generalization demo"],
      criteriaMet: ["SpaceGraphJS adapters exist", "contribution ladder documented"],
      gaps: ["T2.2 stop rule risk", "Upstream acceptance uncertain", "Generalization not started"]
    },
    resourceMatch: {
      assessment: "OpenPhil up to $5M over 36 months. Personnel (90%), compute (60%), travel (10%), contractor (50%). OpenCode team + SpaceGraphJS maintainer small for this scale; would need team expansion for safety research program.",
      evidenceClass: "observed",
      evidenceRefs: ["OpenPhil: large grants, large teams", "OpenCode+SpaceGraph: small core team"],
      criteriaMet: ["budget flexible"],
      gaps: ["Team too small for OpenPhil scale", "No safety researchers", "Expansion needed"]
    },
    differentiation: {
      assessment: "Unique: event-sourced session model (full provenance) + pure graph model (verified selectors) + SpaceGraphJS contract-negotiated renderers (3 backends) + hybrid UX (turn-map, split view, inline SVG) + pnpm core:no-lm guard. As transparency layer for AI agents, differentiated from pure alignment approaches. Enables 'show me what the agent did' at spatial+provenance level.",
      evidenceClass: "measured",
      evidenceRefs: [
        "SPACEGRAPH.md: event-sourced, 5 selectors, hybrid UX",
        "packages/session-ui/src/graph: pure model, proven selectors",
        "spacegraphjs: CONTRACT_VERSION=3, 3 renderers",
        "pnpm core:no-lm guard"
      ],
      criteriaMet: ["event-sourced provenance unique", "pure graph model unique", "contract renderers unique", "hybrid UX unique", "no-lm guard unique"],
      gaps: ["Upstream acceptance uncertain"]
    }
  },

  // ============= SENARS =============

  'senars12--long-term-future-fund': {
    technicalAlignment: {
      assessment: "Perfect alignment: SeNARS implements a complete AI safety architecture — epistemic firewall (type-level separation of Beliefs vs Goals, RewardGate rejects Truth mutation), System 1/System 2 (LLM proposers + NAL/MeTTa exact derivation), Kernel Gates (Perception/Action/Reward/Budget mediate all mutations), event-sourced provenance (append-only, DerivationRecorder, evidenceLineage), AIKR bounded cognition (4-dimension BudgetGate, TerminationReason enums), source quality grounding (reputation clamping), and autonomy mode state machine (5 levels, NAL veto registry). Directly addresses LTFF's AI alignment, governance, and existential risk priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "README.md: System 1/2/Gates architecture, epistemic firewall, AIKR budget",
        "Kernel gates: Perception/Action/Reward/Budget — RewardGate rejects Truth mutation",
        "Event log: append-only JSONL/SQLite, DerivationRecorder, evidenceLineage, independence",
        "@senars/core/verify-derivation: standalone checker, transcribed truth table, CI drift test",
        "Source quality: PRIMARY 0.9 → LLM_PRIOR 0.5, reputation multipliers (floor 0.5)",
        "BudgetGate: 4 dimensions, TerminationReason enums, scopeId budgets",
        "Autonomy modes: 5 levels, NAL veto registry, operation allow-list"
      ],
      criteriaMet: ["epistemic firewall", "System 1/2 architecture", "kernel gates", "event-sourced provenance", "bounded cognition (AIKR)", "source quality grounding", "autonomy modes with veto"],
      gaps: ["MeTTa subprocess gap", "No peer-reviewed publication", "Scaling untested", "Red-team evaluation pending"]
    },
    missionAlignment: {
      assessment: "LTFF funds existential risk reduction via AI alignment. SeNARS's epistemic firewall (reward cannot mutate truth), bounded cognition (explicit budgets), and verifiable derivation directly target specification gaming, reward hacking, and unbounded optimization — core alignment problems. Strong mission match.",
      evidenceClass: "measured",
      evidenceRefs: ["LTFF: AI alignment, governance, existential risk", "SeNARS: epistemic firewall, AIKR, verifiable derivation, autonomy modes"],
      criteriaMet: ["reward hacking prevention", "specification gaming prevention", "bounded optimization", "verifiable derivation", "corrigibility via veto"],
      gaps: ["No published safety results", "No risk model published"]
    },
    communityFit: {
      assessment: "Single maintainer (senars org), small community. LTFF values track record in AI safety. SeNARS has no peer-reviewed safety publications yet. Needs alignment community engagement, architecture publication, and governance model.",
      evidenceClass: "observed",
      evidenceRefs: ["LTFF: AI safety track record", "SeNARS: single maintainer, no safety publications"],
      criteriaMet: ["open source (MIT)", "architecture documented", "verification tooling standalone"],
      gaps: ["No safety publications", "Small community", "Single maintainer", "No alignment community presence"]
    },
    timelineFeasibility: {
      assessment: "Alignment paper (WP1: 6 months) feasible — architecture complete. MeTTa native (WP2: 6 months) needs Rust/WASM/TS port. Scaling & red-team (WP3: 8 months) needs compute. Benchmark suite (WP4: 6 months) long-term. Feasible with team expansion.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Alignment paper", "WP2: MeTTa native", "WP3: Scaling & red-team", "WP4: Benchmark suite"],
      criteriaMet: ["architecture complete", "verification tooling exists", "derivation recorder operational"],
      gaps: ["MeTTa port effort uncertain", "Scaling compute needs", "Red-team expertise needed"]
    },
    resourceMatch: {
      assessment: "LTFF $100K-$500K. Personnel + compute fit. Single maintainer limits parallel work; MeTTa native and scaling need additional engineers. OpenPhil-scale would be better fit for full program.",
      evidenceClass: "observed",
      evidenceRefs: ["LTFF typical grant", "SeNARS: single maintainer"],
      criteriaMet: ["budget feasible for core work"],
      gaps: ["Need additional engineers for MeTTa port", "Scaling needs compute budget"]
    },
    differentiation: {
      assessment: "Unique: epistemic firewall (type-level Beliefs/Goals separation, RewardGate) + System 1 (LLM/Manifold/Reflexes) + System 2 (NAL/MeTTa exact) + Kernel Gates (4 gates) + event-sourced provenance (evidenceLineage, independence) + AIKR bounded cognition (4-dim BudgetGate) + source quality grounding (reputation clamping) + autonomy modes (5 levels, NAL veto). No other architecture combines all these with standalone verifier.",
      evidenceClass: "measured",
      evidenceRefs: [
        "Kernel gates: RewardGate rejects Truth mutation (epistemic firewall)",
        "System 1: LLM proposers + Judgment Manifold + reflexes",
        "System 2: NAL inference + MeTTa exact computation",
        "Event log: DerivationRecorder, evidenceLineage, independence flags",
        "@senars/core/verify-derivation: standalone, transcribed truth table, CI drift test",
        "BudgetGate: 4 dimensions, single arithmetic, TerminationReason enums",
        "Source quality: reputation clamping (floor 0.5)",
        "Autonomy modes: 5 levels, NAL veto registry"
      ],
      criteriaMet: ["epistemic firewall unique", "System 1/2 unique", "4 gates unique", "event-sourced provenance unique", "AIKR unique", "source quality unique", "autonomy modes unique", "standalone verifier unique"],
      gaps: ["MeTTa subprocess not native"]
    }
  },

  'senars12--nsf-cyberinfrastructure': {
    technicalAlignment: {
      assessment: "Good alignment: SeNARS provides cyberinfrastructure for scientific workflows — event-sourced cognitive event log (append-only JSONL/SQLite, typed events, pure reducers for replay), DerivationRecorder (bounded, evidenceLineage, independence), BudgetGate (4 dimensions, TerminationReason enums, scopeId budgets), source quality grounding (reputation multipliers), and kernel gates (Perception/Action/Reward/Budget mediate all mutations). Addresses NSF CSSI's reproducibility, community infrastructure, and scientific software priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "Event log: append-only JSONL/SQLite, typed CognitiveEvents, pure reducers replay",
        "DerivationRecorder: bounded, evidenceLineage, independence, standalone verifyRecord",
        "BudgetGate: 4 dimensions, single arithmetic, TerminationReason enums, scopeId budgets",
        "Source quality: PRIMARY 0.9 → LLM_PRIOR 0.5, reputation multipliers persisted",
        "Kernel gates: Perception/Action/Reward/Budget, NAL veto registry",
        "Epistemic firewall: Beliefs (NAL/MeTTa) vs Goals type-level separation"
      ],
      criteriaMet: ["reproducible event log", "derivation recording", "bounded cognition budgets", "source quality tracking", "kernel mediation", "epistemic separation"],
      gaps: ["No science project deployment yet", "MeTTa subprocess performance", "CLI/TUI only, no graphical workspace", "Small community, single maintainer"]
    },
    missionAlignment: {
      assessment: "NSF CSSI: sustained scientific innovation via cyberinfrastructure. SeNARS provides auditable cognitive runtime for scientific workflows. Needs science project deployment (not just infrastructure) and multi-institution collaboration.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["NSF CSSI: science project deployment required, multi-institution", "SeNARS: infrastructure ready, needs science partners"],
      criteriaMet: ["cyberinfrastructure for cognitive workflows", "reproducibility built-in", "auditable derivation"],
      gaps: ["No science project partners", "No deployed science use case", "Multi-institution not established"]
    },
    communityFit: {
      assessment: "Single maintainer, small community. NSF CSSI requires multi-institution collaboration and sustainability plan. Community fit low until Co-PIs recruited and governance established.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF CSSI: multi-institution required", "SeNARS: single maintainer"],
      criteriaMet: ["open source", "verification library standalone"],
      gaps: ["No Co-PIs", "No multi-institution structure", "Governance not established", "Single maintainer"]
    },
    timelineFeasibility: {
      assessment: "Science project pilot (WP1: 6 months) needs NSF project partners. Workflow integrations (WP2: 6 months) — Jupyter, Globus, Parsl, CWL, VS Code. MeTTa native (WP3: 6 months) — Rust/WASM/TS port. Verification library (WP4: 3 months) — publish @senars/verify-derivation. Feasible with partners.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Science project pilot", "WP2: Workflow integrations", "WP3: MeTTa native", "WP4: Verification library"],
      criteriaMet: ["event log operational", "verification tooling exists", "Jupyter/VS Code integration feasible"],
      gaps: ["Science partners critical path", "MeTTa port effort", "Integration scope large"]
    },
    resourceMatch: {
      assessment: "NSF CSSI up to $2M over 36 months. Personnel (65%), equipment (25%), travel (10%), subcontracting (33%). Single maintainer limits personnel; needs Co-PIs for budget. MeTTa port may need subcontracting.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF CSSI: $2M, personnel ≤65%", "SeNARS: single maintainer"],
      criteriaMet: ["budget categories match"],
      gaps: ["Need Co-PIs for personnel budget", "MeTTa port may need subcontracting"]
    },
    differentiation: {
      assessment: "Unique: event-sourced cognitive event log + DerivationRecorder (evidenceLineage, independence) + BudgetGate (4-dim, TerminationReason) + source quality grounding (reputation clamping) + kernel gates (4 gates, NAL veto) + epistemic firewall (Beliefs vs Goals type separation). No other scientific cyberinfrastructure provides auditable cognitive runtime with bounded cognition.",
      evidenceClass: "measured",
      evidenceRefs: [
        "Event log: typed CognitiveEvents, pure reducers",
        "DerivationRecorder: evidenceLineage, independence, standalone verifyRecord",
        "BudgetGate: 4 dimensions, TerminationReason enums, scopeId budgets",
        "Source quality: reputation multipliers, floor 0.5",
        "Kernel gates: 4 gates, NAL veto registry",
        "Epistemic firewall: Beliefs (NAL/MeTTa) vs Goals type separation"
      ],
      criteriaMet: ["cognitive event log unique", "derivation recording unique", "bounded cognition budgets unique", "source quality tracking unique", "kernel gates unique", "epistemic firewall unique"],
      gaps: ["MeTTa subprocess not native"]
    }
  },

  'senars12--open-philanthropy-ai-safety': {
    technicalAlignment: {
      assessment: "Perfect alignment: SeNARS implements a complete AI safety architecture — (1) Epistemic firewall: structural and type-level separation between Beliefs (NAL/MeTTa epistemic truth) and Goals (teleological desire). RewardGate rejects Truth mutation — directly solves reward hacking/specification gaming. (2) System 1/System 2: LLM proposers + Judgment Manifold + reflexes propose; NAL inference + MeTTa exact computation derives; Kernel Gates admit and record. (3) Event-sourced provenance: every cognitive mutation is append-only event with derivation traces. Standalone verifier re-computes NAL truth algebra independently. (4) AIKR bounded cognition: priority bags, cooperative yielding, anytime algorithms, BudgetGate (4 dimensions: cycles, depth, LLM calls, memoryOps) with TerminationReason enums. (5) Source quality grounding: reputation clamping (floor 0.5). (6) Autonomy modes (5 levels) with NAL veto registry. This is a publishable, comprehensive alignment architecture.",
      evidenceClass: "measured",
      evidenceRefs: [
        "README.md: System 1/2/Gates architecture diagram, epistemic firewall, AIKR budget",
        "Kernel gates: Perception/Action/Reward/Budget — all mutations pass through, RewardGate rejects Truth mutation",
        "Event log: append-only JSONL/SQLite, DerivationRecorder (200 steps/record), evidenceLineage, independence",
        "@senars/core/verify-derivation: standalone checker, transcribed truth table, CI drift test",
        "Source quality table: PRIMARY 0.9 → LLM_PRIOR 0.5, reputation multipliers (floor 0.5)",
        "BudgetGate: 4 dimensions, single arithmetic, TerminationReason enums, scopeId budgets",
        "Autonomy modes: 5 levels, NAL veto registry, operation allow-list"
      ],
      criteriaMet: ["epistemic firewall (reward hacking)", "System 1/2 architecture", "4 kernel gates", "event-sourced provenance", "standalone verifier", "AIKR bounded cognition", "source quality grounding", "autonomy modes with veto"],
      gaps: ["MeTTa subprocess gap", "No peer-reviewed publication", "Scaling untested", "Red-team evaluation pending"]
    },
    missionAlignment: {
      assessment: "OpenPhil: AI alignment, interpretability, governance, evals, scalable oversight, foundational theory. SeNARS directly addresses: epistemic firewall (alignment), verifiable derivation (interpretability), kernel gates (governance/oversight), AIKR (scalable oversight), source quality (evals), autonomy modes (control). Theory of change: architecture prevents reward hacking, enables oversight, bounds cognition — reducing existential risk from specification gaming and unbounded optimization.",
      evidenceClass: "measured",
      evidenceRefs: ["OpenPhil: alignment, interpretability, governance, evals, scalable oversight", "SeNARS: epistemic firewall, verifiable derivation, 4 gates, AIKR, source quality, autonomy modes"],
      criteriaMet: ["reward hacking prevention", "verifiable derivation", "oversight infrastructure", "bounded cognition", "evals via source quality", "control via autonomy modes"],
      gaps: ["Theory of change not explicitly published", "No risk model published"]
    },
    communityFit: {
      assessment: "Single maintainer, no peer-reviewed safety publications. OpenPhil values track record in AI safety. SeNARS needs architecture publication, alignment community engagement, and governance model. Community fit currently low but architecture is publication-ready.",
      evidenceClass: "observed",
      evidenceRefs: ["OpenPhil: team capability & track record 20%", "SeNARS: single maintainer, no safety publications"],
      criteriaMet: ["open source (MIT)", "architecture documented", "verification tooling standalone"],
      gaps: ["No safety publications", "No alignment community presence", "Single maintainer", "Governance not established"]
    },
    timelineFeasibility: {
      assessment: "Architecture publication (WP1: 6 months) — submit to NeurIPS Safety, ICML, Alignment Forum. MeTTa native (WP2: 6 months) — Rust/WASM/TS for verified derivation path. Scaling experiments (WP3: 8 months) — larger contexts, longer horizons. Red-team evaluation (WP4: 6 months) — injection veto, NAL veto, autonomy escapes. Community building (WP5: 12 months). Feasible with team expansion.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Architecture publication", "WP2: MeTTa native integration", "WP3: Scaling experiments", "WP4: Red-team evaluation", "WP5: Community building"],
      criteriaMet: ["architecture complete", "verification tooling exists", "derivation recorder operational"],
      gaps: ["MeTTa port effort", "Scaling compute", "Red-team expertise", "Publication timeline"]
    },
    resourceMatch: {
      assessment: "OpenPhil up to $5M over 36 months. Personnel (90%), compute (60%), travel (10%), contractor (50%). Single maintainer too small; needs team of safety researchers, engineers for MeTTa port, and community builders. Better suited for multi-year program grant.",
      evidenceClass: "observed",
      evidenceRefs: ["OpenPhil: large grants, large teams", "SeNARS: single maintainer"],
      criteriaMet: ["budget categories flexible"],
      gaps: ["Team too small for OpenPhil scale", "Need safety researchers", "Need MeTTa port engineers", "Need community builders"]
    },
    differentiation: {
      assessment: "Unique: epistemic firewall (type-level Beliefs/Goals, RewardGate) + System 1 (LLM/Manifold/Reflexes) + System 2 (NAL/MeTTa exact) + 4 Kernel Gates + event-sourced provenance (evidenceLineage, independence) + standalone verifier (transcribed truth table) + AIKR (4-dim BudgetGate, TerminationReason) + source quality (reputation clamping) + autonomy modes (5 levels, NAL veto). No other architecture combines all with standalone verification.",
      evidenceClass: "measured",
      evidenceRefs: [
        "Kernel gates: RewardGate rejects Truth mutation",
        "System 1: LLM proposers + Judgment Manifold + reflexes",
        "System 2: NAL inference + MeTTa exact computation",
        "Event log: DerivationRecorder, evidenceLineage, independence",
        "@senars/core/verify-derivation: standalone, transcribed truth table",
        "BudgetGate: 4 dimensions, TerminationReason enums",
        "Source quality: reputation clamping floor 0.5",
        "Autonomy modes: 5 levels, NAL veto registry"
      ],
      criteriaMet: ["epistemic firewall unique", "System 1/2 unique", "4 gates unique", "event-sourced provenance unique", "standalone verifier unique", "AIKR unique", "source quality unique", "autonomy modes unique"],
      gaps: ["MeTTa subprocess not native"]
    }
  },

  'senars12--sloan-foundation-software': {
    technicalAlignment: {
      assessment: "Moderate alignment: SeNARS provides auditable cognitive runtime for scientific workflows — System 1 (LLM/Manifold/Reflexes) + System 2 (NAL/MeTTa) + Kernel Gates architecture, event-sourced event log (append-only JSONL/SQLite, typed events, pure reducers), DerivationRecorder (bounded, evidenceLineage, independence), standalone verification library (@senars/verify-derivation), BudgetGate (4 dimensions, TerminationReason enums), and source quality table with reputation multipliers. Addresses Sloan's reproducibility, software sustainability, and scientific software priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "README.md: System 1/2/Gates architecture diagram",
        "Event log: append-only JSONL/SQLite, typed CognitiveEvents, pure reducers",
        "DerivationRecorder: bounded (200 steps/record), evidenceLineage, independence",
        "@senars/core/verify-derivation: standalone checker, transcribed truth table",
        "BudgetGate: 4 dimensions (cycles, depth, LLM calls, memoryOps), TerminationReason enums",
        "Source quality table: PRIMARY/SECONDARY/GENERAL/TERTIARY/LLM_PRIOR with reputation multipliers",
        "pnpm bot: CLI-first agent, IRC/WS/HTTP/MCP transports, arcade games for System 1 eval"
      ],
      criteriaMet: ["auditable cognitive runtime", "event-sourced reproducibility", "derivation recording", "standalone verification lib", "bounded cognition budgets", "source quality tracking"],
      gaps: ["No scientific workflow integration published", "MeTTa subprocess performance unclear", "Single maintainer", "CLI/TUI only, no graphical workspace"]
    },
    missionAlignment: {
      assessment: "Sloan: scientific software sustainability, open science, reproducibility, community infrastructure. SeNARS provides reproducible cognitive runtime with standalone verification. Needs research workflow integration (Jupyter, LabStream), community building, and governance model.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["Sloan: sustainability, reproducibility, community", "SeNARS: verification lib, event log, but no workflow integration yet"],
      criteriaMet: ["reproducibility built-in", "verification library standalone", "open source (MIT)"],
      gaps: ["No workflow integration", "No community", "No governance model", "No scientific use case deployed"]
    },
    communityFit: {
      assessment: "Single maintainer (senars org), small community. Sloan emphasizes governance model, bus factor, contributor community. Community fit low — needs steering model, contributor guide, release process, scientific advisory board (WP4).",
      evidenceClass: "observed",
      evidenceRefs: ["Sloan: governance model, bus factor, community", "SeNARS: single maintainer, small community"],
      criteriaMet: ["open source", "verification lib publishable"],
      gaps: ["Bus factor = 1", "No governance model", "No contributor guide", "No release process", "No scientific advisory board"]
    },
    timelineFeasibility: {
      assessment: "Research workflow integration (WP1: 5 months) — Jupyter kernel, VS Code extension, LabStream connector. MeTTa native (WP2: 6 months) — Rust/WASM/TS for performance. Verification library (WP3: 3 months) — publish @senars/verify-derivation npm package. Governance & community (WP4: 3 months). Feasible but MeTTa port is technical risk.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Research workflow integration", "WP2: MeTTa native integration", "WP3: Verification library", "WP4: Governance & community"],
      criteriaMet: ["Jupyter/VS Code integration feasible", "verification lib ready to publish"],
      gaps: ["MeTTa port technical risk", "Workflow integration scope large", "Community building takes time"]
    },
    resourceMatch: {
      assessment: "Sloan up to $500K over 24 months. Personnel (70%), equipment (20%), travel (10%), subcontracting (30%). Single maintainer limits personnel; MeTTa port may need subcontracting. Verification library publishing fits budget.",
      evidenceClass: "observed",
      evidenceRefs: ["Sloan: $500K, personnel ≤70%", "SeNARS: single maintainer"],
      criteriaMet: ["budget fits core + verification lib"],
      gaps: ["Need additional personnel for workflow integration", "MeTTa port may need subcontracting"]
    },
    differentiation: {
      assessment: "Unique: auditable cognitive runtime (System 1/2 + Gates) + event-sourced event log (typed events, pure reducers) + DerivationRecorder (evidenceLineage, independence) + standalone verification library + BudgetGate (4-dim, TerminationReason) + source quality (reputation clamping). No other scientific software provides auditable cognitive runtime with bounded cognition and verifiable derivation.",
      evidenceClass: "measured",
      evidenceRefs: [
        "System 1/2/Gates architecture",
        "Event log: typed CognitiveEvents, pure reducers",
        "DerivationRecorder: evidenceLineage, independence",
        "@senars/core/verify-derivation: standalone, transcribed truth table",
        "BudgetGate: 4 dimensions, TerminationReason enums",
        "Source quality: reputation multipliers"
      ],
      criteriaMet: ["cognitive runtime unique", "event-sourced log unique", "derivation recording unique", "verification lib unique", "AIKR unique", "source quality unique"],
      gaps: ["MeTTa subprocess not native", "No graphical workspace"]
    }
  },

  // ============= SPACEGRAPHJS =============

  'spacegraphjs7--climate-change-ai-grants': {
    technicalAlignment: {
      assessment: "Moderate alignment: SpaceGraphJS provides 11 layout strategies (force, hierarchical, tree, radial, geo, timeline), vision system (heuristic + ONNX analyzers, `sg fix` auto-fix for contrast/overlap/hierarchy/ergonomics), and ribbon/matrix views for dense graphs. Could serve climate visualization (IPCC scenarios, energy topology, carbon flow) but no climate-domain demo or data integration exists. Geo layout needs real-world projections (Web Mercator, WGS84).",
      evidenceClass: "observed",
      evidenceRefs: [
        "spacegraphjs/layout: force, hierarchical, tree, radial, geo, timeline",
        "spacegraphjs/vision: legibility, overlap, hierarchy, ergonomics analyzers + auto-fix",
        "spacegraphjs/representations: ribbon, matrix views",
        "CCAI: climate-specific demo required, NetCDF/Zarr/HDF5/GRIB integration"
      ],
      criteriaMet: ["11 layout strategies", "vision auto-fix", "geo/timeline layouts", "ribbon/matrix for dense graphs"],
      gaps: ["No climate demo", "No climate data format adapters", "Geo projection abstract", "ONNX models not finalized"]
    },
    missionAlignment: {
      assessment: "CCAI funds ML for climate impact. SpaceGraphJS is visualization infrastructure, not ML. Mission alignment indirect — enables climate data exploration and communication. Needs scientific collaborator for domain validation.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["CCAI: ML for climate", "SpaceGraphJS: visualization infrastructure"],
      criteriaMet: ["enables climate data exploration", "scientific communication"],
      gaps: ["Not ML for climate", "No climate collaborator", "No domain validation"]
    },
    communityFit: {
      assessment: "SpaceGraphJS has 6 published packages, 2+ hosts (OpenCode fork, second host), but pre-1.0 alpha. CCAI requires scientific collaborator. Community fit moderate — infrastructure ready, domain partnership missing.",
      evidenceClass: "observed",
      evidenceRefs: ["SpaceGraphJS: 6 packages, 2+ hosts", "CCAI: scientific collaborator needed"],
      criteriaMet: ["published packages", "external adopters", "demo/second-host"],
      gaps: ["Pre-1.0 alpha", "No climate community", "No scientific collaborator"]
    },
    timelineFeasibility: {
      assessment: "Climate demo suite (WP1: 3 months) — IPCC scenario graph, energy topology, carbon flow. Geo projection support (WP2: 3 months) — Web Mercator, WGS84, custom projections. Vision on climate viz (WP3: 2 months) — test auto-fix on real climate graphs. Feasible with scientific collaborator.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Climate demo suite", "WP2: Geo projection support", "WP3: Vision on climate viz"],
      criteriaMet: ["layouts implemented", "vision system operational", "second host proves reusability"],
      gaps: ["Scientific collaborator critical path", "Climate data access", "ONNX models not finalized"]
    },
    resourceMatch: {
      assessment: "CCAI $150K. Personnel + travel + equipment. SpaceGraphJS maintainer solo; needs climate collaborator (subcontracting) and potentially geo projection developer. Budget tight for collaborator + development.",
      evidenceClass: "observed",
      evidenceRefs: ["CCAI: $150K", "SpaceGraphJS: solo maintainer"],
      criteriaMet: ["budget fits solo dev"],
      gaps: ["Collaborator budget needed", "Geo projection dev needed"]
    },
    differentiation: {
      assessment: "Unique: 11 layout strategies (including geo, timeline) + vision system with auto-fix (`sg fix`) + ribbon/matrix representations + 3 renderer backends (SpaceGraph 2D/3D, Cytoscape, SVG) + framework-agnostic contract (CONTRACT_VERSION=3) + accessibility (DOM mirror, roving tabindex). No other viz library combines auto-fix, geo/timeline layouts, and contract-negotiated renderers.",
      evidenceClass: "measured",
      evidenceRefs: [
        "spacegraphjs/layout: 11 strategies including geo, timeline",
        "spacegraphjs/vision: heuristic + ONNX, `sg fix` CLI",
        "spacegraphjs/representations: ribbon, matrix",
        "spacegraphjs: 3 renderers, CONTRACT_VERSION=3",
        "spacegraphjs/a11y: DOM mirror, roving tabindex, keyboard traversal"
      ],
      criteriaMet: ["11 layouts unique", "vision auto-fix unique", "ribbon/matrix unique", "3 renderers + contract unique", "a11y unique"],
      gaps: ["ONNX models not finalized", "Geo projection abstract"]
    }
  },

  'spacegraphjs7--mozilla-open-source-support': {
    technicalAlignment: {
      assessment: "Strong alignment: SpaceGraphJS is a reusable zoomable UI engine (6 published packages, CONTRACT_VERSION=3) with framework-agnostic renderer contract, 11 layout strategies, vision system (heuristic + ONNX, `sg fix` auto-fix), accessibility (DOM mirror, roving tabindex, keyboard traversal, live announcements, RTL), and 3 renderer backends. Demo/second-host proves reusability. OpenCode integration is largest real-world host. Directly addresses Mozilla's developer tools, AI transparency (via OpenCode), and web standards priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "spacegraphjs/README.md: 9 pillars, package map, host contract pattern",
        "@spacegraphjs/renderer: dependency-free contract, capability negotiation, CONTRACT_VERSION=3",
        "@spacegraphjs/adapter: model→RenderModel pipeline, conformance suite",
        "spacegraphjs/vision: heuristic analyzers + ONNX path, `sg fix` CLI",
        "spacegraphjs/a11y: DOM mirror, roving tabindex, keyboard traversal, announcements",
        "demo/second-host/: framework-free host exercising every generic capability",
        "OpenCode integration: largest real-world host, 31-frame capture matrix"
      ],
      criteriaMet: ["reusable UI engine", "framework-agnostic contract", "vision auto-fix", "accessibility", "3 renderers", "proven reusability (2+ hosts)", "OpenCode integration"],
      gaps: ["Pre-1.0 alpha", "ONNX vision models not finalized", "vue-spacegraph deprecated", "Mobile/gesture support limited"]
    },
    missionAlignment: {
      assessment: "Mozilla: developer tools, AI transparency, web standards, local-first, community health. SpaceGraphJS provides developer tooling (viz engine), enables AI transparency (OpenCode integration), follows web standards (contract, accessibility), and has open governance. Community health metrics need demonstration.",
      evidenceClass: "measured",
      evidenceRefs: ["Mozilla: developer tools, AI transparency, web standards, community health", "SpaceGraphJS: viz engine, OpenCode transparency, CONTRACT_VERSION=3, a11y, open governance"],
      criteriaMet: ["developer tools", "AI transparency enabler", "web standards (contract, a11y)", "open governance"],
      gaps: ["Community health metrics not demonstrated", "Accessibility audit not complete"]
    },
    communityFit: {
      assessment: "SpaceGraphJS has 6 published packages, 2+ external hosts (OpenCode fork, second host), but pre-1.0. Mozilla requires demonstrated adoption beyond primary host. Community fit moderate — needs adoption metrics, API stability commitment, and documentation site.",
      evidenceClass: "observed",
      evidenceRefs: ["Mozilla MOSS: community adoption metrics required", "SpaceGraphJS: 6 packages, 2+ hosts, pre-1.0"],
      criteriaMet: ["published packages", "external adopters", "open governance"],
      gaps: ["Pre-1.0 alpha", "Adoption metrics not quantified", "API stability not committed", "Documentation site not built"]
    },
    timelineFeasibility: {
      assessment: "1.0 stabilization (WP1: 3 months) — API freeze, semver, migration guides. Vision models (WP2: 3 months) — ONNX weights, license verification, WASM bundle. Documentation site (WP3: 3 months) — interactive API explorer, pattern gallery. Ecosystem adoption (WP4: 6 months) — React/Solid bindings, new framework adapters, showcase hosts. Feasible but 1.0 commitment needed.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: 1.0 stabilization", "WP2: Vision models", "WP3: Documentation site", "WP4: Ecosystem adoption"],
      criteriaMet: ["contract stable (v3)", "vision heuristics operational", "adapters conformance suite", "2+ hosts prove reusability"],
      gaps: ["1.0 commitment needed", "ONNX licensing uncertain", "WASM bundle size", "Framework bindings maintenance"]
    },
    resourceMatch: {
      assessment: "MOSS up to $250K. Personnel (80%), contractor (40%), travel (10%), equipment (15%). Solo maintainer fits; needs documentation contractor, ONNX licensing legal, WASM optimization. Budget fits core work.",
      evidenceClass: "observed",
      evidenceRefs: ["MOSS: $250K", "SpaceGraphJS: solo maintainer"],
      criteriaMet: ["budget fits solo dev + contractors"],
      gaps: ["Documentation contractor needed", "ONNX licensing legal", "WASM optimization"]
    },
    differentiation: {
      assessment: "Unique: framework-agnostic renderer contract (CONTRACT_VERSION=3, capability negotiation) + 11 layout strategies + vision system with auto-fix (`sg fix`) + 3 renderer backends (SpaceGraph 2D/3D, Cytoscape, SVG) + accessibility (DOM mirror, roving tabindex, keyboard, RTL) + proven reusability (OpenCode fork, second host, framework bindings). No other viz library combines contract-negotiated renderers, auto-fix, and accessibility in one package.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@spacegraphjs/renderer: CONTRACT_VERSION=3, capability negotiation",
        "spacegraphjs/layout: 11 strategies",
        "spacegraphjs/vision: heuristic + ONNX, `sg fix`",
        "spacegraphjs: 3 renderers (2D, 3D, Cytoscape, SVG)",
        "spacegraphjs/a11y: DOM mirror, roving tabindex, keyboard, RTL",
        "demo/second-host: framework-free host",
        "OpenCode integration: 31-frame capture matrix"
      ],
      criteriaMet: ["contract-negotiated renderers unique", "vision auto-fix unique", "11 layouts unique", "3 renderers unique", "a11y unique", "proven reusability unique"],
      gaps: ["ONNX not finalized", "vue-spacegraph deprecated"]
    }
  },

  'spacegraphjs7--nsf-americas-seed-fund': {
    technicalAlignment: {
      assessment: "Weak alignment: SpaceGraphJS is developer tooling / visualization infrastructure, not an energy-sector product. NSF SBIR requires commercial product with market. Layout strategies (geo, timeline, hierarchical) could support energy dashboards but no energy-sector product, customers, or market definition exists. Pre-1.0 alpha adds commercial risk.",
      evidenceClass: "observed",
      evidenceRefs: ["SpaceGraphJS: developer tools, pre-1.0", "NSF SBIR: commercial product required", "Layout: geo, timeline, hierarchical for energy graphs"],
      criteriaMet: ["geo/timeline/hierarchical layouts", "vision auto-fix for dashboards"],
      gaps: ["No energy-sector product", "No energy customers", "Pre-1.0 commercial risk", "Primary market is dev tools"]
    },
    missionAlignment: {
      assessment: "NSF SBIR: deep tech + commercialization + broader impacts. SpaceGraphJS has technical novelty but no commercial pathway for energy sector. Broader impacts (privacy, decentralization) not applicable. Only viable as supporting infrastructure in multi-project portfolio.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["NSF SBIR: commercial potential 30%", "SpaceGraphJS: no energy product"],
      criteriaMet: ["technical novelty"],
      gaps: ["No commercialization plan", "No energy market", "No broader impacts for energy"]
    },
    communityFit: {
      assessment: "NSF SBIR requires US small business entity. SpaceGraphJS solo maintainer, no business entity. Community fit very low for SBIR.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF SBIR: US small business required", "SpaceGraphJS: solo maintainer"],
      criteriaMet: [],
      gaps: ["No US entity", "No business co-founder", "No commercial team"]
    },
    timelineFeasibility: {
      assessment: "Energy viz demo (WP1: 1 month) feasible but without product definition and customers, SBIR not viable. Only include as supporting infrastructure in multi-project portfolio.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Energy viz demo"],
      criteriaMet: ["demo feasible"],
      gaps: ["Product undefined", "Customers absent", "Entity not formed"]
    },
    resourceMatch: {
      assessment: "Phase I ~$250K. Solo maintainer fits personnel budget but no commercial team. Equipment budget for viz dev. Not viable as standalone SBIR.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF SBIR Phase I: ~$250K", "SpaceGraphJS: solo maintainer"],
      criteriaMet: ["budget fits solo dev"],
      gaps: ["No commercial personnel", "No market budget"]
    },
    differentiation: {
      assessment: "Technical differentiation: 11 layouts (geo, timeline) + vision auto-fix + 3 renderers + contract-negotiated. But commercial differentiation absent — no energy product, no customers, no market. Only viable as infrastructure component.",
      evidenceClass: "measured",
      evidenceRefs: ["spacegraphjs/layout: geo, timeline, hierarchical", "spacegraphjs/vision: auto-fix", "spacegraphjs: 3 renderers, CONTRACT_VERSION=3"],
      criteriaMet: ["technical differentiation"],
      gaps: ["No commercial differentiation", "No energy product", "No market position"]
    }
  },

  'spacegraphjs7--nsf-cyberinfrastructure': {
    technicalAlignment: {
      assessment: "Strong alignment: SpaceGraphJS provides scientific visualization cyberinfrastructure — 11 layout strategies (force, hierarchical, tree, radial, circular, grid, spectral, cluster, timeline, geo, lane), vision system (heuristic + ONNX, `sg fix` auto-fix), framework-agnostic renderer contract (CONTRACT_VERSION=3, 3 adapters: SpaceGraph, Cytoscape, SVG), accessibility (DOM mirror, roving tabindex, keyboard, live announcements, RTL), demo/second-host proving reusability, and OpenCode integration (largest host). Addresses NSF CSSI's scientific software, reproducibility, community infrastructure, and workforce development priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "spacegraphjs/layout: 11 strategies",
        "spacegraphjs/vision: heuristic + ONNX, `sg fix` CLI",
        "@spacegraphjs/renderer: contract, capability negotiation, 3 adapters",
        "spacegraphjs/a11y: DOM mirror, roving tabindex, keyboard, live announcements, RTL",
        "demo/second-host: framework-free host proving reusability",
        "OpenCode integration: largest real-world host, semantic zoom, 31-frame capture matrix"
      ],
      criteriaMet: ["11 layout strategies", "vision auto-fix", "contract-negotiated renderers", "3 adapters", "accessibility (Section 508/WCAG)", "proven reusability", "OpenCode integration"],
      gaps: ["Pre-1.0 alpha (API stability)", "No scientific data format adapters (HDF5, NetCDF, Zarr, NWB)", "Geo layout needs real projections", "ONNX models not finalized/licensed"]
    },
    missionAlignment: {
      assessment: "NSF CSSI: cyberinfrastructure for sustained scientific innovation. SpaceGraphJS provides visualization infrastructure for scientific software. Needs science project deployment (not just infrastructure) and scientific data format adapters. Multi-institution collaboration required.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["NSF CSSI: science project deployment required, multi-institution", "SpaceGraphJS: infra ready, needs science partners + data adapters"],
      criteriaMet: ["visualization cyberinfrastructure", "reproducibility via contract", "community infrastructure via packages"],
      gaps: ["No science project partners", "No data format adapters", "Multi-institution not established"]
    },
    communityFit: {
      assessment: "Solo maintainer, pre-1.0. NSF CSSI requires multi-institution collaboration and sustainability plan. Community fit low until Co-PIs recruited, API stabilized (1.0), and governance established.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF CSSI: multi-institution required", "SpaceGraphJS: solo maintainer, pre-1.0"],
      criteriaMet: ["published packages", "external adopters", "open governance"],
      gaps: ["No Co-PIs", "Pre-1.0 API unstable", "No multi-institution structure", "Governance not established"]
    },
    timelineFeasibility: {
      assessment: "Scientific data adapters (WP1: 5 months) — HDF5/NetCDF/Zarr/NWB → RenderModel pipelines. Domain deployments (WP2: 8 months) — partner with 2+ labs (connectomics, climate, genomics, power). 1.0 stabilization (WP3: 4 months) — API freeze, semver, LTS. Accessibility compliance (WP4: 3 months) — Section 508/WCAG 2.1 AA audit. Feasible with partners and 1.0 commitment.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Scientific data adapters", "WP2: Domain deployments", "WP3: 1.0 stabilization", "WP4: Accessibility compliance"],
      criteriaMet: ["adapter pipeline architecture ready", "conformance suite exists", "a11y module exists"],
      gaps: ["Science partners critical path", "Data adapter scope large", "1.0 commitment needed", "Accessibility audit scope"]
    },
    resourceMatch: {
      assessment: "NSF CSSI up to $2M over 36 months. Personnel (65%), equipment (25%), travel (10%), subcontracting (33%). Solo maintainer limits personnel; needs Co-PIs for budget. Data adapters may need subcontracting. 1.0 stabilization fits equipment/personnel.",
      evidenceClass: "observed",
      evidenceRefs: ["NSF CSSI: $2M, personnel ≤65%", "SpaceGraphJS: solo maintainer"],
      criteriaMet: ["budget categories match"],
      gaps: ["Need Co-PIs for personnel budget", "Data adapters may need subcontracting"]
    },
    differentiation: {
      assessment: "Unique: framework-agnostic renderer contract (CONTRACT_VERSION=3, capability negotiation) + 11 layouts + vision auto-fix (`sg fix`) + 3 renderer backends + accessibility (DOM mirror, roving tabindex, keyboard, RTL) + proven reusability (OpenCode fork, second host) + conformance suite for adapters. No other scientific viz library combines contract-negotiated renderers, auto-fix, and accessibility.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@spacegraphjs/renderer: CONTRACT_VERSION=3, capability negotiation",
        "spacegraphjs/layout: 11 strategies",
        "spacegraphjs/vision: heuristic + ONNX, `sg fix`",
        "spacegraphjs: 3 renderers",
        "spacegraphjs/a11y: DOM mirror, roving tabindex, keyboard, RTL",
        "demo/second-host: framework-free host",
        "OpenCode: 31-frame capture matrix"
      ],
      criteriaMet: ["contract-negotiated renderers unique", "vision auto-fix unique", "11 layouts unique", "3 renderers unique", "a11y unique", "proven reusability unique"],
      gaps: ["ONNX not finalized", "Data adapters missing", "Geo projection abstract"]
    }
  },

  'spacegraphjs7--sloan-foundation-software': {
    technicalAlignment: {
      assessment: "Good alignment: SpaceGraphJS is reusable spatial interface engine for scientific software — framework-agnostic renderer contract (CONTRACT_VERSION=3, capability negotiation), model→RenderModel pipeline with conformance suite (shared across 3 renderers), vision system (heuristic + ONNX, `sg fix` CLI), 11 layout strategies, demo/second-host proving reusability, and React/Solid bindings. Addresses Sloan's scientific software, open science, reproducibility, and software sustainability priorities.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@spacegraphjs/renderer: dependency-free contract, CONTRACT_VERSION=3, capability negotiation",
        "@spacegraphjs/adapter: model→RenderModel pipeline, conformance suite across 3 renderers",
        "spacegraphjs/vision: heuristic + ONNX, `sg fix` CLI",
        "spacegraphjs/layout: 11 strategies including geo, timeline, hierarchical",
        "demo/second-host: plain TS host exercising every generic capability",
        "react-spacegraph, solid-spacegraph: framework bindings over contract"
      ],
      criteriaMet: ["reusable spatial engine", "framework-agnostic contract", "conformance suite", "vision auto-fix", "11 layouts", "proven reusability", "framework bindings"],
      gaps: ["Pre-1.0 alpha (breaking changes possible)", "ONNX vision weights not finalized/licensed", "vue-spacegraph deprecated", "Limited scientific-domain demonstrations"]
    },
    missionAlignment: {
      assessment: "Sloan: scientific software sustainability, open science, reproducibility, community infrastructure. SpaceGraphJS provides reusable viz infrastructure with contract-based reproducibility. Needs 1.0 stability commitment, scientific demos with real data, and community/governance model.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["Sloan: sustainability, reproducibility, community", "SpaceGraphJS: contract reproducibility, but pre-1.0, no governance"],
      criteriaMet: ["reproducibility via contract", "open source", "framework bindings"],
      gaps: ["No 1.0 stability commitment", "No scientific demos with real data", "No governance model", "No community plan"]
    },
    communityFit: {
      assessment: "Solo maintainer, pre-1.0. Sloan emphasizes governance model, bus factor, long-term maintenance, community. Community fit moderate — needs 1.0 release with semver/LTS, steering committee, contributor guide, release calendar.",
      evidenceClass: "observed",
      evidenceRefs: ["Sloan: governance, bus factor, community", "SpaceGraphJS: solo maintainer, pre-1.0"],
      criteriaMet: ["published packages", "external adopters", "framework bindings maintained"],
      gaps: ["Bus factor = 1", "Pre-1.0 breaking changes", "No governance model", "No contributor guide", "No release calendar"]
    },
    timelineFeasibility: {
      assessment: "1.0 release (WP1: 3 months) — API freeze, semver, migration guide, LTS plan. Scientific demos (WP2: 4 months) — molecular graph, neural architecture, knowledge graph, phylogeny with real data. Vision licensing (WP3: 3 months) — ONNX weights, redistribution rights, WASM optimization. Accessibility audit (WP4: 2 months) — screen-reader testing, WCAG 2.1 AA. Feasible with 1.0 commitment.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: 1.0 release", "WP2: Scientific demos", "WP3: Vision licensing", "WP4: Accessibility audit"],
      criteriaMet: ["contract stable (v3)", "conformance suite", "framework bindings", "a11y module"],
      gaps: ["1.0 commitment needed", "Real scientific data access", "ONNX licensing uncertain", "WASM optimization"]
    },
    resourceMatch: {
      assessment: "Sloan up to $500K over 24 months. Personnel (70%), equipment (20%), travel (10%), subcontracting (30%). Solo maintainer fits; needs scientific collaborator for demos (subcontracting), ONNX licensing legal, WASM optimization. Budget fits core + collaborators.",
      evidenceClass: "observed",
      evidenceRefs: ["Sloan: $500K, personnel ≤70%", "SpaceGraphJS: solo maintainer"],
      criteriaMet: ["budget fits solo + collaborators"],
      gaps: ["Scientific collaborator budget", "ONNX licensing legal", "WASM optimization budget"]
    },
    differentiation: {
      assessment: "Unique: framework-agnostic renderer contract (CONTRACT_VERSION=3, capability negotiation) + model→RenderModel pipeline with shared conformance suite (3 renderers) + vision auto-fix (`sg fix`) + 11 layouts (geo, timeline, hierarchical) + proven reusability (plain TS host, OpenCode, React/Solid bindings). No other scientific viz library combines contract-negotiated renderers, shared conformance, and auto-fix.",
      evidenceClass: "measured",
      evidenceRefs: [
        "@spacegraphjs/renderer: CONTRACT_VERSION=3, capability negotiation",
        "@spacegraphjs/adapter: conformance suite across 3 renderers",
        "spacegraphjs/vision: heuristic + ONNX, `sg fix`",
        "spacegraphjs/layout: 11 strategies",
        "demo/second-host: plain TS host",
        "react-spacegraph, solid-spacegraph: bindings over contract"
      ],
      criteriaMet: ["contract-negotiated renderers unique", "shared conformance unique", "vision auto-fix unique", "11 layouts unique", "proven reusability unique"],
      gaps: ["ONNX not finalized", "vue-spacegraph deprecated", "Limited scientific demos"]
    }
  },

  // ============= SUMONIX =============

  'sumonix--mozilla-open-source-support': {
    technicalAlignment: {
      assessment: "Sumonix provides local-first semantic OS with decentralized data fusion via SUMO ontology. Technical details not fully documented in edge. Alignment with Mozilla's local-first, privacy-by-default, open-protocols priorities claimed but evidence not provided in edge data.",
      evidenceClass: "asserted",
      evidenceRefs: ["Edge evidence not provided", "Sumonix: local-first semantic OS, SUMO ontology"],
      criteriaMet: ["local-first claimed", "privacy-by-default claimed", "decentralized claimed"],
      gaps: ["No evidence provided in edge", "Technical architecture not documented", "Community health metrics not shown", "Accessibility not addressed", "Security audit not mentioned"]
    },
    missionAlignment: {
      assessment: "Mission alignment claimed (local-first, privacy, open protocols) but not evidenced in edge data.",
      evidenceClass: "asserted",
      evidenceRefs: ["Edge conditions reference Mozilla MOSS requirements"],
      criteriaMet: ["Mozilla priorities referenced in conditions"],
      gaps: ["No technical evidence", "No mission alignment demonstration"]
    },
    communityFit: {
      assessment: "Community fit unknown — no evidence provided in edge.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No community metrics", "No governance info", "No contributor data"]
    },
    timelineFeasibility: {
      assessment: "Timeline feasibility unknown — no work packages or milestones in edge.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones", "No timeline"]
    },
    resourceMatch: {
      assessment: "Resource match unknown — no budget or team info in edge.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No team info", "No budget breakdown"]
    },
    differentiation: {
      assessment: "Differentiation claimed (SUMO ontology, decentralized data fusion) but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: ["Sumonix: SUMO ontology, 26 application bootstraps"],
      criteriaMet: ["SUMO ontology mentioned"],
      gaps: ["No technical evidence", "No differentiation demonstration"]
    }
  },

  'sumonix--ngi-zero-pet': {
    technicalAlignment: {
      assessment: "Sumonix claims alignment with NGI Zero PET (EU legal entity, interoperability with eIDAS/EU Wallet, open governance). Technical evidence not provided in edge.",
      evidenceClass: "asserted",
      evidenceRefs: ["Edge conditions reference NGI Zero requirements"],
      criteriaMet: ["NGI Zero requirements referenced in conditions"],
      gaps: ["No technical evidence", "No EU entity demonstration", "No eIDAS/EU Wallet interop shown", "No governance model shown"]
    },
    missionAlignment: {
      assessment: "Mission alignment claimed but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No mission alignment evidence"]
    },
    communityFit: {
      assessment: "Community fit unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No community evidence"]
    },
    timelineFeasibility: {
      assessment: "Timeline feasibility unknown — no work packages.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones"]
    },
    resourceMatch: {
      assessment: "Resource match unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No resource evidence"]
    },
    differentiation: {
      assessment: "Differentiation unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No differentiation evidence"]
    }
  },

  'sumonix--nlnet-pet-2027': {
    technicalAlignment: {
      assessment: "Sumonix claims strong alignment with NLnet PET (privacy-enhancing policy engine, provable compliance, SUMO-native knowledge base, Horn-rule policies, model checking). Technical evidence not provided in edge.",
      evidenceClass: "asserted",
      evidenceRefs: ["Edge justification mentions policy engine, Horn rules, model checking"],
      criteriaMet: ["Policy engine claimed", "Horn rules claimed", "Model checking claimed"],
      gaps: ["No technical evidence", "No policy engine demonstration", "No model checking results", "No EU entity/collaboration shown", "No interoperability with OPA/Rego shown"]
    },
    missionAlignment: {
      assessment: "Mission alignment claimed (privacy-enhancing, open standards) but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No mission alignment evidence"]
    },
    communityFit: {
      assessment: "Community fit unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No community evidence"]
    },
    timelineFeasibility: {
      assessment: "Timeline feasibility unknown — no work packages.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones"]
    },
    resourceMatch: {
      assessment: "Resource match unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No resource evidence"]
    },
    differentiation: {
      assessment: "Differentiation claimed (policy engine, Horn rules, SUMO) but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No differentiation evidence"]
    }
  },

  'sumonix--open-philanthropy-ai-safety': {
    technicalAlignment: {
      assessment: "Sumonix claims architectural AI safety via provable policy enforcement (Horn-rule policies, model checking). Technical evidence not provided in edge.",
      evidenceClass: "asserted",
      evidenceRefs: ["Edge justification mentions Horn rules, model checking, provable enforcement"],
      criteriaMet: ["Horn rules claimed", "Model checking claimed"],
      gaps: ["No technical evidence", "No policy enforcement demonstration", "No model checking results", "No theory of change for AI safety", "No red-team evaluation", "No scaling demonstration"]
    },
    missionAlignment: {
      assessment: "Mission alignment claimed but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No mission alignment evidence", "No theory of change"]
    },
    communityFit: {
      assessment: "Community fit unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No community evidence"]
    },
    timelineFeasibility: {
      assessment: "Timeline feasibility unknown — no work packages.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones"]
    },
    resourceMatch: {
      assessment: "Resource match unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No resource evidence"]
    },
    differentiation: {
      assessment: "Differentiation claimed but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No differentiation evidence"]
    }
  },

  'sumonix--sloan-foundation-software': {
    technicalAlignment: {
      assessment: "Sumonix claims sustainable interoperable research infrastructure (26 application bootstraps spanning domains). Technical evidence not provided in edge.",
      evidenceClass: "asserted",
      evidenceRefs: ["Edge justification mentions 26 application bootstraps"],
      criteriaMet: ["26 bootstraps claimed"],
      gaps: ["No technical evidence", "No bootstraps demonstrated", "No sustainability plan shown", "No governance model", "No community evidence", "No interoperability demonstration"]
    },
    missionAlignment: {
      assessment: "Mission alignment claimed but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No mission alignment evidence"]
    },
    communityFit: {
      assessment: "Community fit unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No community evidence"]
    },
    timelineFeasibility: {
      assessment: "Timeline feasibility unknown — no work packages.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones"]
    },
    resourceMatch: {
      assessment: "Resource match unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No resource evidence"]
    },
    differentiation: {
      assessment: "Differentiation unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No differentiation evidence"]
    }
  },

  // ============= TRIKESHED =============

  'trikeshed--mozilla-open-source-support': {
    technicalAlignment: {
      assessment: "TrikeShed provides local-first causal analysis platform with content-addressed peer-replicable history (Ouroboros daemon), decentralized causal analysis, and agent isolation harness. Alignment with Mozilla's local-first, privacy-by-default, developer tools priorities claimed. Technical evidence partially provided (Kotlin Multiplatform, Rete engine, content-addressed store, agent isolation).",
      evidenceClass: "observed",
      evidenceRefs: ["Kotlin Multiplatform targeting JDK 25 and GraalVM", "Rete production-rule engine with agenda, salience, refraction", "Content-addressed store with WAL and copy-on-write B+tree", "Agent isolation harness: revocable guest processes, model council seats", "Test suite: ~20 → ~4,400 tests (Feb→Oct 2026)", "Ouroboros daemon: content-addressed peer-replicable history"],
      criteriaMet: ["local-first (Kotlin Multiplatform)", "content-addressed store", "agent isolation", "test suite growth", "peer-replicable history"],
      gaps: ["No accessibility info", "No community health metrics", "No security audit", "Mobile support not available"]
    },
    missionAlignment: {
      assessment: "Mission alignment with Mozilla's local-first, privacy-by-default, developer tools claimed. Agent isolation harness and content-addressed history support privacy and user sovereignty.",
      evidenceClass: "observed",
      evidenceRefs: ["Agent isolation: revocable guests, model council seats", "Content-addressed peer-replicable history", "Local-first Kotlin Multiplatform"],
      criteriaMet: ["local-first", "agent isolation", "peer-replicable history"],
      gaps: ["Privacy-by-default not explicitly demonstrated", "Open protocols not shown"]
    },
    communityFit: {
      assessment: "Community fit unknown — test suite growth (20→4,400) suggests active development but no community metrics provided.",
      evidenceClass: "observed",
      evidenceRefs: ["Test suite: ~20 @Test cases (Feb 2026) → ~4,400 (Oct 2026)"],
      criteriaMet: ["active development (test growth)"],
      gaps: ["No contributor metrics", "No issue response data", "No governance info", "No downstream users"]
    },
    timelineFeasibility: {
      assessment: "No work packages or milestones in edge for this opportunity. Timeline feasibility unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones"]
    },
    resourceMatch: {
      assessment: "Resource match unknown — no budget or team info.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No team info", "No budget"]
    },
    differentiation: {
      assessment: "Differentiation: Kotlin Multiplatform (JDK 25/GraalVM) + Rete production-rule engine + content-addressed store (WAL, copy-on-write B+tree) + agent isolation harness (revocable guests, council seats) + Ouroboros daemon (peer-replicable history). Unique combination for causal analysis platform.",
      evidenceClass: "observed",
      evidenceRefs: ["Kotlin Multiplatform JDK 25/GraalVM", "Rete engine with agenda/salience/refraction", "Content-addressed store: WAL, copy-on-write B+tree", "Agent isolation: revocable guests, council seats", "Ouroboros daemon: peer-replicable history"],
      criteriaMet: ["Kotlin Multiplatform unique", "Rete engine unique", "Content-addressed store unique", "Agent isolation unique", "Ouroboros daemon unique"],
      gaps: ["Mobile support missing", "Documentation needs expansion"]
    }
  },

  'trikeshed--ngi-zero-pet': {
    technicalAlignment: {
      assessment: "TrikeShed's content-addressed peer-replicable history (Ouroboros daemon), decentralized causal analysis, and agent isolation harness align with NGI Zero's privacy, decentralized infrastructure, and internet architecture priorities. Kotlin Multiplatform enables cross-platform deployment. Technical evidence partially provided.",
      evidenceClass: "observed",
      evidenceRefs: ["Ouroboros daemon: content-addressed peer-replicable history", "Decentralized causal analysis platform", "Agent isolation harness", "Kotlin Multiplatform (JDK 25, GraalVM)", "Rete production-rule engine", "Content-addressed store: WAL, copy-on-write B+tree"],
      criteriaMet: ["peer-replicable history", "decentralized causal analysis", "agent isolation", "cross-platform (Kotlin Multiplatform)"],
      gaps: ["EU entity not established", "No standards-track contributions shown", "CRDT sync incomplete", "Mobile support missing", "GDPR compliance not shown"]
    },
    missionAlignment: {
      assessment: "NGI Zero: privacy, internet architecture, decentralized infrastructure, open standards. TrikeShed's peer-replicable history and decentralized causal analysis align. Needs EU entity and standards contributions.",
      evidenceClass: "observed",
      evidenceRefs: ["NGI Zero priorities", "TrikeShed: Ouroboros daemon, decentralized analysis"],
      criteriaMet: ["decentralized infrastructure", "peer-replicable history"],
      gaps: ["EU entity missing", "Standards contributions missing", "Open standards not demonstrated"]
    },
    communityFit: {
      assessment: "Community fit unknown — active test suite growth but no community metrics. NGI Zero requires EU establishment and community impact.",
      evidenceClass: "observed",
      evidenceRefs: ["Test suite growth: 20→4,400"],
      criteriaMet: ["active development"],
      gaps: ["No EU entity", "No community metrics", "No EU community impact"]
    },
    timelineFeasibility: {
      assessment: "No work packages in edge for this opportunity. Timeline feasibility unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones"]
    },
    resourceMatch: {
      assessment: "Resource match unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No resource evidence"]
    },
    differentiation: {
      assessment: "Differentiation: Kotlin Multiplatform + Rete engine + content-addressed peer-replicable history (Ouroboros) + agent isolation. Unique for decentralized causal analysis.",
      evidenceClass: "observed",
      evidenceRefs: ["Kotlin Multiplatform", "Rete engine", "Ouroboros daemon", "Agent isolation"],
      criteriaMet: ["Kotlin + Rete + Ouroboros unique combo"],
      gaps: ["CRDT sync incomplete", "Mobile missing", "Documentation needs expansion"]
    }
  },

  'trikeshed--nlnet-pet-2027': {
    technicalAlignment: {
      assessment: "Good alignment: TrikeShed provides general-purpose local-first causal analytical platform — content-addressed storage (WAL, copy-on-write B+tree), Ouroboros daemon (peer-replicable history), Rete production-rule engine, agent isolation harness (revocable guests, council seats). Addresses NLnet PET's privacy-enhancing technologies, decentralized infrastructure, and open standards. Technical evidence provided for core platform.",
      evidenceClass: "measured",
      evidenceRefs: [
        "Kotlin Multiplatform targeting JDK 25 and GraalVM",
        "Rete production-rule engine with agenda, salience, refraction",
        "Content-addressed store with WAL and copy-on-write B+tree",
        "Agent isolation harness: revocable guest processes, model council seats",
        "Test suite rebuilt: ~20 @Test cases (Feb 2026) → ~4,400 (Oct 2026)",
        "Ouroboros daemon with content-addressed peer-replicable history"
      ],
      criteriaMet: ["content-addressed storage", "peer-replicable history (Ouroboros)", "Rete engine", "agent isolation", "local-first (Kotlin Multiplatform)", "test suite growth"],
      gaps: ["CRDT sync for multi-device incomplete", "No formal NLnet PET privacy protocol integration", "Mobile support not available", "Documentation needs expansion for non-legal use cases"]
    },
    missionAlignment: {
      assessment: "NLnet PET: privacy, open standards, decentralized infrastructure, internet architecture. TrikeShed's local-first causal platform with peer-replicable history and agent isolation aligns. Needs EU entity/collaboration and standards-track contributions.",
      evidenceClass: "observed",
      evidenceRefs: ["NLnet PET priorities", "TrikeShed: Ouroboros, agent isolation, content-addressed store"],
      criteriaMet: ["decentralized infrastructure", "peer-replicable history", "local-first"],
      gaps: ["EU entity/collaboration missing", "Privacy protocol integration missing", "Standards contributions missing"]
    },
    communityFit: {
      assessment: "Community fit moderate — active development (test suite 20→4,400) but small community. NLnet values community impact and sustainability. Needs EU partner, CRDT sync, and general-domain demonstrations.",
      evidenceClass: "observed",
      evidenceRefs: ["Test suite growth: 20→4,400", "NLnet: community impact, sustainability"],
      criteriaMet: ["active development", "open source implied"],
      gaps: ["Small community", "No EU partner", "No general-domain demos", "Sustainability plan not shown"]
    },
    timelineFeasibility: {
      assessment: "Content-addressed storage hardening (WP1: 3 months) — WAL recovery, B+tree optimization. Agent isolation governance (WP2: 3 months) — council seats, refusal tracking. General-domain demonstration (WP3: 4 months) — scientific paper corpus, financial documents. Feasible but CRDT sync and EU partner are external dependencies.",
      evidenceClass: "hypothesized",
      evidenceRefs: ["WP1: Content-addressed storage hardening", "WP2: Agent isolation governance", "WP3: General-domain demonstration"],
      criteriaMet: ["core platform operational", "test suite comprehensive", "WPs defined"],
      gaps: ["CRDT sync external dependency", "EU partner external dependency", "Mobile support missing"]
    },
    resourceMatch: {
      assessment: "NLnet PET €50K. Personnel (70%), travel (10%), equipment (15%), subcontracting (30%). EU entity preferred — may need EU partner/subcontracting. Active development suggests team exists. Budget fits core work.",
      evidenceClass: "observed",
      evidenceRefs: ["NLnet PET: €50K, EU entity preferred", "TrikeShed: active development (test growth)"],
      criteriaMet: ["budget fits active development"],
      gaps: ["EU partner may need subcontracting", "CRDT sync may need additional engineer"]
    },
    differentiation: {
      assessment: "Unique: Kotlin Multiplatform (JDK 25/GraalVM) + Rete production-rule engine + content-addressed peer-replicable history (Ouroboros daemon) + agent isolation harness (revocable guests, council seats) + test suite growth (20→4,400 in 8 months). No other causal analysis platform combines these.",
      evidenceClass: "measured",
      evidenceRefs: [
        "Kotlin Multiplatform JDK 25/GraalVM",
        "Rete engine with agenda/salience/refraction",
        "Content-addressed store: WAL, copy-on-write B+tree",
        "Agent isolation: revocable guests, council seats",
        "Ouroboros daemon: peer-replicable history",
        "Test suite: 20→4,400 in 8 months"
      ],
      criteriaMet: ["Kotlin + Rete + Ouroboros unique", "agent isolation unique", "test growth unique", "peer-replicable history unique"],
      gaps: ["CRDT sync incomplete", "Mobile missing", "Documentation needs expansion"]
    }
  },

  'trikeshed--sloan-foundation-software': {
    technicalAlignment: {
      assessment: "TrikeShed provides causal reasoning over scientific corpora with traceable conclusions and content-addressed storage. Technical evidence partially provided (Kotlin Multiplatform, Rete engine, content-addressed store, Ouroboros daemon). Alignment with Sloan's scientific software, reproducibility, sustainability priorities claimed.",
      evidenceClass: "observed",
      evidenceRefs: ["Kotlin Multiplatform JDK 25/GraalVM", "Rete production-rule engine", "Content-addressed store with WAL and copy-on-write B+tree", "Ouroboros daemon: peer-replicable history", "Test suite: 20→4,400"],
      criteriaMet: ["content-addressed storage", "Rete engine", "peer-replicable history", "test suite growth"],
      gaps: ["No scientific workflow integration shown", "No reproducibility demonstration", "No sustainability plan", "No governance model", "No community evidence", "Documentation needs expansion"]
    },
    missionAlignment: {
      assessment: "Mission alignment claimed but not evidenced.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No mission alignment evidence"]
    },
    communityFit: {
      assessment: "Community fit unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No community evidence"]
    },
    timelineFeasibility: {
      assessment: "Timeline feasibility unknown — no work packages.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No work packages", "No milestones"]
    },
    resourceMatch: {
      assessment: "Resource match unknown.",
      evidenceClass: "asserted",
      evidenceRefs: [],
      criteriaMet: [],
      gaps: ["No resource evidence"]
    },
    differentiation: {
      assessment: "Differentiation: Kotlin Multiplatform + Rete engine + content-addressed peer-replicable history. Unique for causal reasoning platform.",
      evidenceClass: "observed",
      evidenceRefs: ["Kotlin Multiplatform", "Rete engine", "Ouroboros daemon"],
      criteriaMet: ["Kotlin + Rete + Ouroboros unique"],
      gaps: ["No scientific differentiation shown", "CRDT incomplete", "Mobile missing"]
    }
  }
};

// Main migration
const edges = fs.readdirSync(EDGES_DIR, { withFileTypes: true })
  .filter(d => d.isDirectory() && d.name !== '_templates')
  .map(d => d.name);

let migrated = 0;
let skipped = 0;
let errors = 0;

for (const edgeName of edges) {
  const dataPath = path.join(EDGES_DIR, edgeName, 'data.json');
  const data = readJson(dataPath);
  
  if (!FIT_ANALYSES[edgeName]) {
    console.warn(`⚠ No fitAnalysis defined for ${edgeName}, skipping`);
    skipped++;
    continue;
  }

  // Remove fitDimensions, add fitAnalysis
  delete data.fitDimensions;
  data.fitAnalysis = FIT_ANALYSES[edgeName];
  data.updated = new Date().toISOString().split('T')[0];
  data.schemaVersion = 2;

  try {
    validateFitAnalysis(data.fitAnalysis);
    writeJson(dataPath, data);
    console.log(`✓ Migrated ${edgeName}`);
    migrated++;
  } catch (e) {
    console.error(`✗ ${edgeName}: ${e.message}`);
    errors++;
  }
}

console.log(`\n=== Migration Complete ===`);
console.log(`Migrated: ${migrated}`);
console.log(`Skipped: ${skipped}`);
console.log(`Errors: ${errors}`);