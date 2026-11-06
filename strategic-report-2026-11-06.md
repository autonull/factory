# Strategic Portfolio Report — 2026-11-06

## Executive Summary

**7 projects, 10 opportunities, 32 project-opportunity edges.** The portfolio spans three interconnected themes: **privacy-preserving infrastructure** (Notention, Sumonix, TrikeShed), **auditable AI/cognitive systems** (SeNARS, OpenCode-SpaceGraph, Computronium), and **spatial/visualization infrastructure** (SpaceGraphJS, Sumonix). Three near-term deadlines demand action: **DOE SBIR (Dec 16, 2026)**, **NGI Zero PET (Jan 1, 2027)**, and **Mozilla MOSS (Jan 15, 2027)**. Three projects (Computronium, Notention, SeNARS) have deep technical differentiation but remain single-maintainer risks. Two projects (Sumonix, TrikeShed) are newly articulated with strong funder fit but need community proof. One project (OpenCode-SpaceGraph) is a fork with an explicit upstream contribution ladder and a testable hypothesis (T2.2 user study) that must pass or the fork rationale collapses.

**Pipeline State**: 32 `drafting`, 0 `submitted`, 0 `discovered`. All edges have been enriched with conditions, evidence, gaps, and work packages. Notention→NLnet PET was previously marked `submitted` but corrected to `drafting` (no application submitted yet).

---

## Project-by-Project Analysis

### 1. Computronium — *Physics-constrained ML research platform*

**Maturity:** Prototype | **Language:** Python | **Org:** autonull | **Edges:** 6

**Honest Progress:**
- Clear architecture: `computronium/experiment` (policy-interchangeable runs, statistical promotion), `computronium/verification` (5-level taxonomy, banned phrases, machine-checked claims), `computronium/manifold` (geometry-aware layers).
- Strong documentation site with zoomable architecture map and acceptance tests locked against recordings.
- **Critical risk:** Single maintainer. Python 3.14+ free-threaded requirement limits adoption. Hardware validation (memristive/photonic/quantum) is computational models only — no physical substrate partnerships yet.
- All 6 edges now `drafting` (promoted from `discovered`). Strengths: DOE SBIR 0.9, Sloan 0.9, CCAI 0.85, NSF CSSI 0.85, LTFF 0.7, NSF SBIR 0.5.

**Aspirational Opportunities:**
- **DOE SBIR Phase I (Dec 16, 40 days)** — Best fit: physics-constrained ML, energy-aware computing, commercialization path. Requires US small business entity. *Action: Confirm entity eligibility or find partner THIS WEEK.*
- **NSF CSSI ($2M, Feb 15, 101 days)** — Cyberinfrastructure for scientific software. Needs multi-institution collaboration. *Action: Identify science project partners.*
- **Sloan Foundation ($500K, rolling)** — Scientific software sustainability. Strong fit if governance expands.
- **CCAI ($150K, Feb 1, 87 days)** — ML for climate. Requires climate-specific demo (currently absent).
- **LTFF (rolling, 0.7)** — Verification infrastructure for AI safety. Needs alignment-relevant campaigns.
- **NSF SBIR (0.5)** — Weak fit alone; only as supporting infrastructure in multi-project portfolio.

**Decomposition/Reassembly Potential:**
- **Extract `computronium/verification`** → Standalone verification library (5-level taxonomy, banned phrases, CI drift tests). Reusable across SeNARS, Sumonix, TrikeShed for "machine-checked claims" infrastructure.
- **Extract `computronium/experiment` policy framework** → General experiment orchestration with fail-closed schema versioning. Could become the execution backbone for SeNARS budget-gated runs.
- **Combine with SeNARS** → Physics-constrained cognitive runtime: SeNARS provides epistemic firewall + AIKR budget; Computronium provides manifold geometry + substrate-aware learning. Joint DOE/NSF proposal.

---

### 2. Notention (notention9) — *Decentralized semantic coordination network*

**Maturity:** Prototype | **Language:** TypeScript | **Org:** notention | **Edges:** 6

**Honest Progress:**
- Full stack: `@notention/core` (semantic kernel, Nostr transport, encrypted DMs), `@notention/ui` (local-first PWA, map/timeline/network views), `@notention/agent` (MCP tools, capability flags, browser actions).
- Protocol spec in `README2.md`: canonical CBOR, content-addressed identity, sealed envelopes, transition notes.
- Meshtastic LoRa mesh transport for off-grid.
- Simulator for multi-agent coordination observation.
- **Critical gaps:** CRDT sync incomplete, libp2p/HTTP bindings missing, no formal intent alignment verification, small ecosystem.
- All 6 edges `drafting` except NLnet PET (`submitted`). Strengths: NLnet 0.95, NGI Zero 0.9, NSF SBIR 0.85, LTFF 0.75, Mozilla 0.7, OpenPhil 0.7.

**Aspirational Opportunities:**
- **NLnet PET (Mar 15, 129 days, `drafting`)** — Strongest edge. NLnet values standards contributions (NIPs). Protocol spec ready for NIP proposals. Previously marked `submitted` but corrected — no application submitted yet.
- **NGI Zero PET (Jan 1, 56 days, 0.9)** — Requires EU entity. *Action: Confirm EU partner or establishment path THIS WEEK.*
- **NSF SBIR (0.85)** — Commercialization plan needed. IP strategy: MIT licensed → value capture via hosted offering, enterprise features, dual licensing.
- **LTFF (0.75)** — Capability control infrastructure for safe multi-agent coordination.
- **Mozilla MOSS (Jan 15, 70 days, 0.7)** — Mission alignment on privacy/local-first. Needs community health metrics.
- **OpenPhil (0.7)** — Capability control at system architecture level for AI governance.

**Decomposition/Reassembly Potential:**
- **Extract `@notention/core` semantic kernel** → Reusable "semantic matching engine" for any domain needing constraint/fact matching with privacy gates. Could serve SeNARS (belief matching), Sumonix (policy matching), TrikeShed (document clause matching).
- **Extract Nostr transport + Meshtastic** → Decentralized comms library. Reusable by TrikeShed (peer-replicable history), SpaceGraphJS (collaborative graph editing).
- **Combine with SeNARS** → SeNARS agents coordinating via Notention Nostr = defense in depth (epistemic firewall + capability control). Joint LTFF/OpenPhil proposal.
- **Combine with TrikeShed** → TrikeShed's causal text analysis feeding Notention's semantic network. Joint NLnet PET proposal.

---

### 3. SeNARS (senars12) — *Bounded cognitive runtime with epistemic firewall*

**Maturity:** Prototype | **Language:** TypeScript | **Org:** senars | **Edges:** 4

**Honest Progress:**
- Unique architecture: System 1 (LLM/Manifold/Reflexes) + System 2 (NAL inference + MeTTa exact computation) + Kernel Gates (Perception/Action/Reward/Budget).
- **Epistemic firewall**: Structural/type-level separation between Beliefs (NAL/MeTTa) and Goals. RewardGate *rejects* Truth mutation — reward signals cannot hack belief confidence.
- **AIKR BudgetGate**: 4 dimensions (cycles, depth, LLM calls, memoryOps), single arithmetic, `TerminationReason` enums, scopeId budgets → graceful degradation under pressure.
- Event log: append-only JSONL/SQLite, `DerivationRecorder` (bounded 200 steps/record), `evidenceLineage`, independence flags, standalone `verifyRecord` (zero-engine-deps, CI drift test).
- Source quality grounding: PRIMARY 0.9 → LLM_PRIOR 0.5, reputation clamping (floor 0.5).
- Autonomy mode state machine (5 levels) with NAL veto registry.
- pnpm bot with CLI/IRC/WS/HTTP/MCP transports, arcade games for System 1 eval.
- **Critical gaps:** MeTTa via subprocess (not native), no peer-reviewed alignment paper, scaling untested, red-team evaluation pending, single maintainer.
- All 4 edges `drafting`. Strengths: OpenPhil 0.95, LTFF 0.9, NSF CSSI 0.7, Sloan 0.65.

**Aspirational Opportunities:**
- **OpenPhil AI Safety (0.95)** — Best fit: epistemic firewall + AIKR budget directly address alignment. Requires theory of change, peer-reviewed paper, scaling demo, red-team results.
- **LTFF (0.9, rolling)** — Similar profile, smaller checks, faster review. Good for seeding the architecture publication.
- **NSF CSSI (Feb 15, 101 days, 0.7)** — Needs science project deployment. *Action: Find NSF-funded science collaborators.*
- **Sloan (0.65)** — Needs research workflow integration (Jupyter, VS Code) and community.

**Decomposition/Reassembly Potential:**
- **Extract `@senars/core/verify-derivation`** → Standalone derivation verification library. Reusable by Computronium (experiment verification), Sumonix (policy proof checking), TrikeShed (Rete rule trace verification).
- **Extract BudgetGate + Autonomy modes** → General "bounded execution runtime" for any LLM agent system. Could wrap OpenCode, LangChain, etc.
- **Extract event log + DerivationRecorder** → Universal audit trail for AI systems. Reusable across portfolio.
- **Combine with Computronium** → Physics-constrained cognitive runtime (see Computronium section).
- **Combine with Notention** → SeNARS (alignment) + Notention (capability control) = defense in depth. Joint OpenPhil/LTFF proposal.

---

### 4. Sumonix — *Local-first semantic OS with provable policy enforcement*

**Maturity:** Prototype | **Language:** Nix | **Org:** sumonix | **Edges:** 5

**Honest Progress:**
- Pure Nix implementation (LGPL-2.1), zero external dependencies, offline-capable.
- SUMO-native knowledge base: NixOS configs, nixpkgs derivations, CI pipelines, runtime telemetry → forward-chaining engine derives transitive deps, vulnerabilities, capabilities.
- Policy-as-Horn-rules with **proof-of-violation certificates** and **independent re-checker** → verifiable compliance without telemetry.
- **Relaxation menu**: single flips, size-2 flips, minimal supports → transparent, auditable exception handling.
- Extension architecture: 14 capabilities (disjunction, negation, aggregates, temporal logic, higher-order, modal, probabilistic, default, meta-reasoning, constraint, distributed, streaming, neural-symbolic, self-modifying).
- 26 application bootstraps: Nixpkgs ontology, lockfile+OSV vuln scanning, Terraform/K8s/OpenAPI/RBAC/CI policy enforcement, Git+CODEOWNERS, CI pipeline optimizer, env validator, Git hygiene.
- **Newly articulated** (edges created 2026-11-06): 5 edges all `drafting` with strengths 0.8–0.9.
- **Risk:** No community yet. Nix expertise niche. MIT/LGPL licensing.

**Aspirational Opportunities:**
- **NLnet PET (Mar 15, 129 days, 0.9)** — Direct alignment: local-first, data sovereignty, policy-as-code, open standards.
- **NGI Zero PET (Jan 1, 56 days, 0.85)** — Internet architecture via semantic OS. Requires EU entity.
- **Mozilla MOSS (Jan 15, 70 days, 0.8)** — Foundational technology, privacy-respecting, useful for Mozilla's own workflows (26 bootstraps include Git hygiene, CI optimizer).
- **OpenPhil (0.8)** — Architectural safety: provable policy enforcement as primitive.
- **Sloan (0.85)** — Research infrastructure: semantic OS for reproducible builds.

**Decomposition/Reassembly Potential:**
- **Extract forward-chaining engine + proof-of-violation checker** → General "provable policy engine" embeddable in any system (SeNARS RewardGate, TrikeShed Rete, Computronium experiment policy).
- **Extract SUMO ontology + Nixpkgs mapping** → Knowledge base of software supply chain. Reusable by TrikeShed (document corpus → structured facts), Computronium (experiment metadata).
- **Extract relaxation menu** → General "auditable exception handling" primitive for AI safety (SeNARS autonomy modes), governance (Notention capability flags).
- **Combine with Notention** → Sumonix (policy enforcement) + Notention (decentralized coordination) = privacy-preserving policy mesh.
- **Combine with TrikeShed** → TrikeShed causal analysis feeds Sumonix policy facts; Sumonix enforces policies on TrikeShed conclusions.

---

### 5. TrikeShed — *Causal analytical text ingest with Rete + content-addressed storage*

**Maturity:** Prototype | **Language:** Kotlin | **Org:** trikeshed | **Edges:** 4

**Honest Progress:**
- Kotlin Multiplatform (JDK 25, GraalVM), Rete production-rule engine, content-addressed storage (WAL + copy-on-write B+tree).
- **Agent isolation harness**: revocable guest processes, model council seats with identity preservation/refusal tracking.
- **Ouroboros daemon**: content-addressed peer-replicable history, hot-swapping code while running.
- Test suite: ~20 tests (Feb 2026) → ~4,400 tests (Oct 2026) — impressive rigor.
- Userspace Btrfs operations, MLIR integration, QUIC 1.0 loss recovery (RFC 9002).
- 4 edges all `drafting`: NLnet PET (0.85), Mozilla (0.8), NGI Zero (0.75), Sloan (0.7).

**Aspirational Opportunities:**
- **NLnet PET (Mar 15, 129 days, 0.85)** — Needs reframing: emphasize general-purpose platform (not legal-only), traceable conclusions, --airgap mode.
- **Mozilla MOSS (Jan 15, 70 days, 0.8)** — Local-first, privacy-by-default, auditable AI (agent isolation harness).
- **NGI Zero PET (Jan 1, 56 days, 0.75)** — Decentralized infrastructure, content-addressed peer replication. Requires EU entity.
- **Sloan (0.7)** — Scientific software: causal reasoning over scientific corpora.

**Decomposition/Reassembly Potential:**
- **Extract Rete engine + content-addressed store** → General "causal reasoning over documents" library. Reusable by Sumonix (policy fact derivation), SeNARS (belief derivation), Computronium (experiment hypothesis derivation).
- **Extract agent isolation harness** → Universal "revocable guest process" sandbox. Reusable by OpenCode-SpaceGraph (agent sandbox), SeNARS (autonomy mode execution), Notention (browser capability execution).
- **Extract Ouroboros daemon** → Hot-swappable, content-addressed peer-replicable runtime. Reusable by Notention (CRDT sync backend), SpaceGraphJS (collaborative editing).
- **Combine with Notention** → TrikeShed (causal analysis) → Notention (semantic network) → Sumonix (policy enforcement). Full pipeline: ingest → structure → coordinate → govern.
- **Combine with SeNARS** → TrikeShed extracts causal claims from papers; SeNARS verifies epistemic status (belief vs goal) and budgets inference.

---

### 6. OpenCode-SpaceGraph (opencode-spacegraph) — *Auditable AI agent infrastructure (fork)*

**Maturity:** Prototype | **Language:** TypeScript | **Org:** opencode-spacegraph (fork of OpenCode) | **Edges:** 2

**Honest Progress:**
- **Fork with explicit hypothesis**: SpaceGraphJS graph-based session visualization makes AI agent behavior auditable through semantic zoom, 5 investigative selectors, hybrid transcript+graph UX.
- **Testable hypothesis (T2.2)**: n≥5 counterbalanced user study on 5 investigative tasks vs transcript baseline. **Stop rule: if graph doesn't beat transcript, publish negative result.**
- **Upstream contribution ladder (4 rungs)**: pure model → host package → app wiring → hybrid affordance.
- Evidence: 123 model tests, 491 renderer tests, 100 host tests, 26 e2e. `pnpm core:no-lm` guard in CI.
- Event-sourced session model: turn diffs, tool provenance, file change relationships, subagent delegation.
- SpaceGraphJS: 6 published packages, contract-negotiated adapters, 3 renderers, capability flags.
- **Critical gaps**: Upstream acceptance not guaranteed. T2.2 user study not executed. Mobile graph mode desktop-gated. Renderer selector not in app toolbar.
- 2 edges `drafting`: Mozilla (0.85), OpenPhil (0.85).

**Aspirational Opportunities:**
- **Mozilla MOSS (Jan 15, 70 days, 0.85)** — Auditable AI = developer tools + transparency. Needs community metrics, accessibility, security audit. **T2.2 user study is hard blocker.**
- **OpenPhil (0.85)** — AI safety building block: traceable agent reasoning. Requires T2.2 execution, upstream contribution, security audit, generalization demo.

**Decomposition/Reassembly Potential:**
- **Extract SpaceGraphJS session-graph model** → Universal "session visualization engine" for any AI agent (not just OpenCode). Reusable by SeNARS (cognitive event visualization), TrikeShed (agent council visualization), Sumonix (policy derivation visualization).
- **Extract event-sourced session model** → Standardized agent session format. Could become portfolio-wide interchange format.
- **Extract `core:no-lm` guard** → CI-enforced "no LLM in core" pattern. Reusable across portfolio for auditability.
- **Combine with SeNARS** → SeNARS event log + SpaceGraphJS visualization = auditable cognitive runtime.
- **Combine with Notention** → Notention multi-agent simulator + SpaceGraphJS = visible decentralized coordination.

---

### 7. SpaceGraphJS (spacegraphjs7) — *Spatial interface engine for scientific cyberinfrastructure*

**Maturity:** Prototype | **Language:** TypeScript | **Org:** spacegraphjs | **Edges:** 5

**Honest Progress:**
- 6 published packages, framework-agnostic renderer contract (`CONTRACT_VERSION=3`, capability negotiation).
- 11 layout strategies (force, hierarchical, tree, radial, geo, timeline, lane, cluster, spectral, grid, circular).
- Vision system: heuristic + ONNX analyzers (legibility, overlap, hierarchy, ergonomics) + auto-fix (`sg fix` CLI).
- Accessibility: DOM mirror, roving tabindex, keyboard traversal, live announcements, RTL.
- `demo/second-host`: framework-free host proving reusability.
- OpenCode integration: largest real-world host, semantic zoom, 31-frame capture matrix.
- **Critical gaps**: Pre-1.0 alpha (API instability). ONNX vision models not finalized/licensed. No scientific data format adapters (HDF5, NetCDF, Zarr, NWB). Geo layout needs real projections. vue-spacegraph deprecated.
- 5 edges `drafting`: Mozilla (0.8), NSF CSSI (0.8), Sloan (0.75), CCAI (0.65), NSF SBIR (0.4).

**Aspirational Opportunities:**
- **NSF CSSI (Feb 15, 101 days, 0.8)** — Strongest fit: "visualization" explicitly called out in CSSI. Needs scientific data adapters, domain deployments, 1.0 stabilization, accessibility compliance.
- **Mozilla MOSS (Jan 15, 70 days, 0.8)** — Foundational technology. Needs adoption beyond OpenCode, API stability, vision licensing.
- **Sloan (0.75)** — Cross-cutting scientific infrastructure. Needs 1.0, scientific demos, vision licensing.
- **CCAI (Feb 1, 87 days, 0.65)** — Requires climate-specific demo (IPCC scenarios, carbon flow, grid topology).
- **NSF SBIR (0.4)** — Weak fit alone; only as supporting infrastructure in multi-project portfolio.

**Decomposition/Reassembly Potential:**
- **Extract renderer contract + capability negotiation** → Universal "UI component contract" pattern. Reusable by Notention (UI components), TrikeShed (visual editor), Sumonix (policy visualization).
- **Extract vision system (heuristic + ONNX + auto-fix)** → Self-diagnosing visualization quality. Reusable by any project generating graphs/charts.
- **Extract layout strategies** → Standalone layout library. Reusable by SeNARS (cognitive graph layout), Computronium (manifold visualization).
- **Combine with SeNARS** → SeNARS cognitive event log → SpaceGraphJS semantic zoom = visible reasoning.
- **Combine with Computronium** → Computronium experiment manifold → SpaceGraphJS geo/timeline layouts = visible learning dynamics.
- **Combine with TrikeShed** → TrikeShed causal graph → SpaceGraphJS ribbon/matrix views = dense causal graph exploration.

---

## Cross-Project Synthesis: Decomposition & Reassembly Opportunities

### High-Value Recombinations

| New Composite | Components | Target Opportunity | Rationale |
|---|---|---|---|
| **Provable Policy Mesh** | Sumonix (policy engine) + Notention (decentralized sync) + TrikeShed (causal extraction) | NLnet PET, NGI Zero, OpenPhil | Local-first policy enforcement over decentralized semantic network with traceable evidence |
| **Auditable Cognitive Runtime** | SeNARS (epistemic firewall + budget) + SpaceGraphJS (visualization) + OpenCode-SpaceGraph (session model) | OpenPhil, LTFF, NSF CSSI | Bounded cognition + visible reasoning + standardized audit trail |
| **Physics-Constrained Learning Platform** | Computronium (manifold + verification) + SeNARS (AIKR budget) + SpaceGraphJS (geo/timeline viz) | DOE SBIR, NSF CSSI, CCAI | Substrate-aware learning with epistemic guarantees and visible dynamics |
| **Scientific Knowledge Pipeline** | TrikeShed (causal ingest) → Sumonix (policy facts) → Notention (semantic network) → SpaceGraphJS (exploration) | Sloan, NSF CSSI, CCAI | End-to-end: document → structured facts → coordinated knowledge → visual interface |
| **Agent Isolation Stack** | TrikeShed (revocable guests) + OpenCode-SpaceGraph (sandbox) + SeNARS (autonomy modes) | Mozilla, OpenPhil, DOE | Universal sandboxing for AI agents at OS, runtime, and cognitive levels |

### Shared Infrastructure to Extract & Standardize

1. **Verification/Proof Infrastructure**: Computronium (5-level taxonomy), SeNARS (verifyRecord), Sumonix (proof-of-violation), TrikeShed (Rete trace) → **`@portfolio/verify`** unified verification library.
2. **Event Sourcing / Audit Trail**: SeNARS (CognitiveEvents), OpenCode-SpaceGraph (session events), TrikeShed (Ouroboros history) → **`@portfolio/eventlog`** standardized append-only log with derivation tracking.
3. **Budget/Gating Runtime**: SeNARS (BudgetGate), Computronium (experiment policy), Sumonix (relaxation menu) → **`@portfolio/budgetgate`** resource-aware execution with graceful degradation.
4. **Decentralized Sync/Transport**: Notention (Nostr + Meshtastic), TrikeShed (Ouroboros peer replication) → **`@portfolio/sync`** content-addressed peer-replicable sync layer.
5. **Spatial Visualization Contract**: SpaceGraphJS (renderer contract), OpenCode-SpaceGraph (session graph model) → **`@portfolio/spatial-ui`** framework-agnostic graph visualization standard.

---

## Opportunity Pipeline & Urgency

### Immediate (≤30 days)

| Deadline | Opportunity | Best Edges | Action Required |
|---|---|---|---|
| **Dec 16, 2026** | DOE SBIR Phase I | Computronium (0.9, `drafting`) | **Confirm US small business entity THIS WEEK**. Draft technical + commercialization volumes. |
| **Jan 1, 2027** | NGI Zero PET | Notention (0.9), Sumonix (0.85), TrikeShed (0.75) | **Confirm EU entity/partner THIS WEEK**. Prepare NIP proposals, GDPR package. |
| **Jan 15, 2027** | Mozilla MOSS | 5 projects (all `drafting`) | **Execute T2.2 user study** (OpenCode-SpaceGraph blocker). Gather community metrics for all. |

### Near-Term (30-90 days)

| Deadline | Opportunity | Best Edges | Action Required |
|---|---|---|---|
| **Feb 1, 2027** | CCAI | Computronium (0.85), SpaceGraphJS (0.65) | Build climate demos (Computronium: energy-aware ML; SpaceGraphJS: IPCC viz). |
| **Feb 15, 2027** | NSF CSSI | SpaceGraphJS (0.8), Computronium (0.85), SeNARS (0.7) | **Find science project partners**. Prepare scientific data adapters for SpaceGraphJS. |
| **Mar 15, 2027** | NLnet PET | Notention (0.95, `submitted`), Sumonix (0.9), TrikeShed (0.85) | Advance Notention to final submission. Convert Sumonix/TrikeShed to complete packages. |

### Rolling / No Hard Deadline

- **LTFF** — SeNARS (0.9), Notention (0.75), Computronium (0.7). Seed architecture publication.
- **OpenPhil** — SeNARS (0.95), OpenCode-SpaceGraph (0.85), Sumonix (0.8), Notention (0.7). Requires theory of change + red-team results.
- **NSF SBIR** — Notention (0.85), Computronium (0.5), SpaceGraphJS (0.4). Requires Project Suitability Assessment.
- **Sloan** — Sumonix (0.85), Computronium (0.9), SpaceGraphJS (0.75), SeNARS (0.65), TrikeShed (0.7). Needs community/governance evidence.

---

## Strategic Recommendations

### 1. **Execute the T2.2 User Study Now (OpenCode-SpaceGraph)**
- This is a **hard blocker** for the fork's entire rationale. If SpaceGraphJS doesn't measurably beat transcript baseline, the fork should pivot to upstream contribution + negative result publication.
- Timeline: 3 months. Must complete before Mozilla MOSS (Jan 15) and OpenPhil submissions.

### 2. **Resolve Entity Eligibility for Federal/ EU Grants**
- **DOE SBIR / NSF SBIR**: Require US small business. *Action: Confirm autonull/senars/notention entity status or identify partner THIS WEEK.*
- **NGI Zero PET**: Requires EU entity. *Action: Identify EU collaborator or establish EU entity THIS WEEK.*
- **NLnet PET**: Prefers EU entity. *Action: Same as above.*

### 3. **Publish SeNARS Architecture Paper (Q1 2027)**
- The epistemic firewall + AIKR budget is a genuine alignment contribution. Peer-reviewed publication unlocks OpenPhil, LTFF, and NSF CSSI credibility.
- Target: NeurIPS Safety, ICML, or Alignment Forum. 6-month work package already defined in edges.

### 4. **Extract & Standardize Shared Infrastructure (Q1-Q2 2027)**
- Start with **`@portfolio/verify`** (unified verification) and **`@portfolio/eventlog`** (standardized audit trail).
- These become portfolio-wide dependencies, reducing duplication and strengthening "ecosystem" narrative for Sloan, NSF CSSI, Mozilla.

### 5. **Advance Notention→NLnet PET to Final Submission**
- Strength 0.95, progress `submitted`. Closest to submission-ready.
- Complete: NIP proposals, GDPR package, CRDT sync (or credible plan), EU entity confirmation.
- Target: Final submission by **Jan 2027** (well before Mar 15 deadline).

### 6. **Create Missing High-Fit Edges**
- **SeNARS → DOE SBIR** (physics-constrained cognitive runtime with Computronium)
- **Computronium → OpenPhil** (verification infrastructure for AI safety)
- **SpaceGraphJS → OpenPhil** (auditable AI visualization primitive)

### 7. **Governance & Bus Factor Mitigation**
- **Computronium, SeNARS, Notention, TrikeShed, Sumonix**: All single-maintainer.
- *Action: Define steering committees, contributor pathways, CODEOWNERS for each. Document in Sloan/NSF CSSI sustainability plans.*

### 8. **Portfolio Narrative: "Verifiable Local-First Intelligence"**
- Unifying theme across projects: **local-first** (Notention, Sumonix, TrikeShed, SpaceGraphJS), **verifiable/auditable** (SeNARS, OpenCode-SpaceGraph, Computronium, Sumonix), **intelligence infrastructure** (all).
- Use this narrative in multi-project proposals (NSF CSSI, Sloan, DOE SBIR Phase II).

---

## Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| T2.2 user study fails (graph ≯ transcript) | Medium | High (OpenCode-SpaceGraph rationale collapses) | Execute early; have pivot plan (upstream contribution + negative result) |
| No US entity for DOE/NSF SBIR | High | High (ineligible) | Confirm entity status this week; identify fallback partner |
| No EU entity for NGI Zero / NLnet | High | Medium (Notention/Sumonix/TrikeShed blocked) | Identify EU collaborator; consider EU establishment |
| Single-maintainer bus factor (5/7 projects) | High | High | Formalize governance in Q1; recruit co-maintainers |
| MeTTa subprocess gap (SeNARS) | High | Medium | Prioritize native integration (6-month work package) |
| SpaceGraphJS pre-1.0 API instability | High | Medium (adoption blocker) | Target 1.0 in 4 months; semantic versioning + migration guides |
| Sumonix/TrikeShed community building from zero | Medium | Medium | Invest in documentation, tutorials, governance now |

---

## Next Actions (This Week)

1. **Entity eligibility**: Confirm US/EU entity status for DOE, NSF, NGI Zero.
2. **T2.2 user study**: Kick off recruitment/protocol for OpenCode-SpaceGraph.
3. **DOE SBIR proposal**: Draft technical + commercialization volumes for Computronium.
4. **NGI Zero packages**: Prepare NIP proposals, GDPR packages for Notention, Sumonix, TrikeShed.
5. **Mozilla MOSS metrics**: Gather community health metrics for all 5 projects.
6. **Science partners**: Begin outreach for NSF CSSI multi-institution collaboration.
7. **Governance docs**: Draft CODEOWNERS, steering committee charters for all 5 single-maintainer projects.

---

*Generated 2026-11-06. Portfolio state: 7 projects, 10 opportunities, 32 edges (32 drafting, 0 submitted). Next review: 2026-11-13 (weekly rhythm).*