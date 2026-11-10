# Notention

Decentralized semantic matching network for free-form notes with structured intent. Everything is a note: memory, queries, and an interface to automation.

## Agent Notes (updated)

- 2026-10-31: Cloned repo (`repos/notention9`). Node/TypeScript project using `pnpm`. Monorepo with core, agent, UI, CLI, and simulator packages.
- 2026-11-01: Active maturity. Core semantic engine works and tested. Multi-agent simulator operational. MCP agent tools available.
- 2026-11-02: **Ultimate potential**: Decentralized semantic coordination replacing platform-controlled knowledge. Notention becomes the local-first, Nostr-mesh transport layer where identity is keys and transport is interchangeable. Anyone can run a semantic mesh node, publish ontologies, and match constraints against facts without platform gatekeepers. The privacy-by-default network gate and capability-scoped agents mean notes and automation move across transports (Nostr, LoRa, mesh) without losing integrity. This is the coordination layer for a knowledge commons — not a note-taking app, but the protocol by which distributed agents, individuals, and communities create, share, and match structured intent at planetary scale.
- 2026-10-31: Key technical assets: local-first architecture, decentralized Nostr transport (publish/subscribe/discovery/profiles/encrypted DMs), capability-scoped agents (browser/file/API flags checked at runtime), privacy-by-default network gate, semantic matching (request constraints vs offer facts), Meshtastic/LoRa mesh transport, multi-agent simulator.
- 2026-11-06: Recent fix: `eval:verify-manifest` script import path corrected. Simulator and MCP agent tooling continue to mature.
- 2026-11-08: Major browser support update. Full local-first PWA now runs entirely in browser: SQLite/OPFS storage, IndexedDB event store, browser-compatible telemetry journal, ProfileRegistry for browser UI. Optimizer E2 evaluation harness with intent case runner, calibration, golden gate for prompt evaluation. Ontology audit & patch test infrastructure for automated revision quality gates. Prompt variant system with parameterized templates and versioned registry. Browser polyfill suite (fs, process, url, name) for Node API compatibility. 101 files changed, ~9500 insertions. Docs restructured from `docs/` to `doc/`.
- 2026-11-10: Update pulled (ca72260). NoteDocument schema, adapters, and round-trip tests complete (E15.1). Chip UX on structured model complete (E15.2). Tiptap 3.x editor engine decision confirmed (E15.3). P2 Runtime Fixes complete — all dev-mode runtime blockers resolved, E2 experiment unblocked. E2.6 capture-flow A/B experiment executed with null verdict on autoFocus/placeholder/initialOp variants.

## Scientific Program: Measured Coordination for Human-Scale Cooperation

**From TODO.science.md** — Notention is not just a coordination tool; it embeds a complete measurement science to answer: *Can a decentralized, user-owned coordination network demonstrably make human cooperation cheaper, safer, and more dignified — and can it improve itself without betraying the people it serves?*

### Evidence Classes (strict ordering)
| Class | Definition | Example | Used For |
|-------|-----------|---------|----------|
| `measured` | Controlled comparison, powered, reproducible | Paired completion on 10 intent cases ×3 reps, MDE-gated | Auto-propose revision; "reproducibly better on benchmark" |
| `observed` | Real user behavior, aggregates only | Journal counts of `capture_abandoned` this week | Prioritize work; "occurs N times/week locally" |
| `hypothesized` | Simulation/estimation | Simulator match relevance | Generate hypotheses; **never** auto-deliver |
| `asserted` | Claim without evidence | "The ontology covers need" | Rejected at the gate |

**Critical lesson learned**: The optimizer once treated browser-completed UI captures (hypothesized, n=2) as decision-grade — a class confusion. The codebase now enforces minimum-detectable-effect (MDE) floors and power checks before any verdict.

### Research Questions (11 hypotheses)

| RQ | Hypothesis | Status |
|----|-----------|--------|
| **RQ1** | Ontology drift is measurable and steerable | E7 audit designed |
| **RQ2** | Semantic capture can be nearly free (30% faster) | E2 A/B harness ready |
| **RQ3** | Small models of intent suffice locally (ECE ≤ 0.1) | E4 calibration designed |
| **RQ4** | Human consent scales trust, not friction | E10 comprehension gate mandatory |
| **RQ5** | Coordination loops complete (commitment lifecycle) | E5 simulator + E6 field |
| **RQ6** | Mesh degrades gracefully (20% loss / 500ms RTT) | E9 toxiproxy bench designed |
| **RQ7** | Friction evidence beats engineer intuition | E3 field loop ongoing |
| **RQ8** | Synthetic proposals + human selection + measured delivery > unmeasured | E6 correction-flow closure |
| **RQ9** | Extraction prompts are measurable, revisable artifacts | E13 prompt ablation battery |
| **RQ10** | Ontology patches generalize out-of-sample | E14 holdout + simulator test |
| **RQ11** | The Gardener (LLM ontology evolution) earns its keep | E15 synthetic ground truth |

### Three Optimization Surfaces (first-class research objects)

| Surface | What's Optimized | Delivery | Evaluation | Blast Radius |
|---------|-----------------|----------|------------|--------------|
| **S-UI** | Capture/match/elicit/layout params (`ParamSpec`) | Revision with `ParamPatch` | `ui/eval` browser harness (sec/case) | Render layer only; rollback = status flip |
| **S-ONT** | Keys, operators, defaults, enums, hierarchies | Ontology revision via Suggestions queue → consent | Quality cases + holdout + simulator | Global semantic interpretation of all notes |
| **S-PROMPT** | LM prompts (`property-extraction@vN`, Gardener) | Prompt revision (id@version) → agent registry | Quality cases + E4 calibration + golden gate | Extraction fidelity everywhere agent runs |

**Current state, honestly**:
- UI: instrumented (ParamSpecs, candidate cache, halving — power is the blocker, n=2 was insufficient)
- Ontology: **only an audit exists** (E7). No revision path delivers changes, no held-out evaluation, no deprecation workflow. Gardener emits proposals shown nowhere and measured never.
- Prompts: registry exists but v1 prompt is stale (pre-ontology keys). Golden gate (`optimize/src/prompts/evaluate.ts` + `property-extraction.golden.json`) exists but unwired to CI.

### Key Experiments (from TODO.science.md)

| Experiment | Focus | Class | Timeline |
|------------|-------|-------|----------|
| **E1** | Simulator relevance calibration (AUROC, threshold) | measured | 2 days |
| **E2** | Capture-flow A/B (autoFocus, placeholder, initialOp) | measured | 1 week |
| **E3** | Friction→fix→remeasure field loop | observed | 4 weeks |
| **E4** | LLM-judge calibration & selective deferral (ECE per family) | measured | 2 days |
| **E5** | Time-to-first-match distribution | hypothesized | 3 days |
| **E6** | Correction-flow closure (complete evidence chain) | measured → observed | 1 week |
| **E7** | Ontology drift & co-occurrence audit | observed/hypothesized | 3 days |
| **E8** | Optimizer sample-efficiency: halving vs grid | measured | 2 days |
| **E9** | Mesh degradation bench (toxiproxy) | measured | 3 days |
| **E10** | Consent comprehension (think-aloud, 8-12 users) | observed | 1 week — **mandatory gate** |
| **E11** | Benchmark fairness audit (non-market coverage) | measured | 2 days |
| **E12** | Reproducibility drill (byte-identical on clean clones) | measured | 1 day — release gate |

### Ethics & Governance (non-negotiable)
- Local-only by default — journal never leaves disk
- No ranking of persons — match confidence is not rationing
- Explanation or nothing — every match ships with reasons
- Right to exit — export/delete anytime, Nostr portability
- Opt-out of study, keep the tool (`VITE_FRICTION=off`)
- Community governance for pilots — group owns their data
- No dark patterns — consent UI must not nudge

### Pilot Protocol (2026 Q1 target)
- Partner: one mutual-aid group or community land trust
- Scope: rides, tool lending, meal delivery, skill-shares
- Governance: group names owner, can pull plug any day
- Measurement: 90 days, monthly review with group
- Exit criteria: if benefits don't move, say so and fix or stop

---

*See `TODO.science.md` in repo for full experiment catalog, procedure discipline, and civilizational framing.*