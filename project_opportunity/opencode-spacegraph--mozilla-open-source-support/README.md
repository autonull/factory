# opencode-spacegraph -- mozilla-open-source-support

## Fit Assessment

MOSS 'Foundational Technology' track funds open-source infrastructure. OpenCode is an MIT-licensed AI coding agent with terminal UI and desktop app. The SpaceGraphJS integration (this fork's contribution) adds a revolutionary graph-based session visualization that makes AI agent behavior auditable and navigable — directly addressing Mozilla's AI safety and transparency concerns. Key differentiators: (1) `pnpm core:no-lm` guard statically prevents LLM imports in the deterministic core — enforceable at CI, not just policy. (2) Event-sourced audit trail with derivation recording — every agent action traceable. (3) SpaceGraphJS hybrid UX: transcript + graph together, semantic zoom (overview→execution→detail), deterministic layout preserves spatial memory. (4) Five investigative selectors answer 'why did agent change this file?', 'which tools caused failure?', 'what did subagent contribute?', 'what changed after failing test?', 'where did agent retry?'. (5) Published as 6 SpaceGraphJS packages (CONTRACT_VERSION=3) — reusable beyond OpenCode.

## Progress

- 2026-11-01: Edge created. Strength 0.85.

## Blockers

- None recorded.
