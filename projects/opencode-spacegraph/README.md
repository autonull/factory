# OpenCode (SpaceGraph Fork)

SpaceGraphJS-integrated fork of OpenCode — open-source AI coding agent where every session becomes a navigable graph with semantic zoom, 5 investigative selectors, hybrid transcript+graph UX, and a framework-agnostic renderer contract (CONTRACT_VERSION=3).

## Agent Notes (updated)

- 2026-11-01: Cloned repo (`repos/opencode_spacegraph`). Bun 1.4.2 toolchain. Node.js 24+ required.
- 2026-11-01: Active maturity. Two built-in agents: `build` (default, full-access) and `plan` (read-only). Additional `general` subagent for complex searches.
- 2026-11-02: **Ultimate potential**: The open agent architecture that makes AI coding auditable and extensible. With SpaceGraph integration, every coding session becomes a navigable graph where relationships (tool calls → file changes → test results → subtasks) are directly visible. The semantic zoom (5 investigative selectors) lets you collapse/expand across levels: overview of session goal → execution details → full output. The hybrid transcript+graph UX means you stay in the familiar log while the graph answers your question. This becomes the standard by which AI coding agents are judged: not just "did it work?" but "why did it change this file? what else was affected? what was the provenance?" The SpaceGraph contract (CONTRACT_VERSION=3) means any adapter (2D, 3D, Cytoscape, SVG) can render the session graph, and the framework-agnostic bindings mean it works in any host. The ultimate potential is an ecosystem where every agentic coding session is auditable, explorable, and reusable — the transcript is the record, the graph is the map.
- 2026-11-01: Architecture: agent layer + SDK + CLI + Terminal UI (TUI). All extensions use Bun + TypeScript strict mode.
- 2026-11-01: Key technical assets: `pnpm core:no-lm` guard (CI-enforced, blocks LM imports in deterministic core), event-sourced session model with turn diffs/tool provenance/subagent delegation, SpaceGraphJS integration (semantic zoom, 5 investigative selectors, hybrid transcript+graph UX), 6 published SpaceGraphJS packages (CONTRACT_VERSION=3).
- 2026-11-06: Recent fix: session-graph contract version negotiation removed (Slice L1 follow-up). SpaceGraph integration stabilizing.
- 2026-11-06: **Key technical detail from SPACEGRAPH.md**: This is an experimental fork proving the hypothesis that spatial navigation beats linear transcripts for complex agent sessions. Not an upstream feature. Pure graph model (123 unit tests, fixture-driven), 3 renderer backends (SpaceGraph 2D/3D, Cytoscape, SVG), deterministic append-only layout, hybrid split-view mode, turn-map overlay (mod+alt+t), permalinks (#graph:<nodeID>). Evidence gap remains: T2.2 requires n≥5 counterbalanced users on 5 investigative tasks — if graph doesn't beat transcript, stop feature work and publish finding.
- 2026-11-06: **Upstream contribution ladder**: 4 rungs — (1) pure model package, (2) host UI package, (3) app wiring, (4) hybrid affordance. Blocker: library packages must be published to npm before upstream can adopt.

## Scientific / Product Hypothesis

**Core claim**: When agent activity becomes sufficiently complex, spatial navigation through relationships is more effective than linear navigation through messages.

**Success criterion**: Measured task performance on investigative questions, not visual appeal.

**Five investigative questions the graph answers**:
1. Why did the agent change this file? (`why` selector)
2. Which tool calls led to this failure? (`forwardChain` selector)
3. What did the subagent contribute? (`ancestors` selector)
4. What changed after the failing test? (`search` + `forwardChain`)
5. Where did the agent retry/change direction? (`retry`/`error` kind filter)

**Stop rule**: If the graph does not beat the transcript on the five tasks, stop feature work, publish the finding, keep the library as the deliverable.- 2026-11-10: Verified repo up to date (origin/dev). No new commits since 2026-11-06. SpaceGraph integration stable on CONTRACT_VERSION=3.
- 2026-12-08: **Archived** — This experimental fork has been consolidated into SpaceGraphJS (spacegraphjs7). The SpaceGraph integration, session-graph model, and renderer contract are now part of the core SpaceGraphJS library packages. This project remains as a reference implementation of the OpenCode integration pattern.
