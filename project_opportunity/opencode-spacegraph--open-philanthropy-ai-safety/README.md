# opencode-spacegraph -- open-philanthropy-ai-safety

## Fit Assessment

OpenCode + SpaceGraphJS integration provides *auditable AI agent infrastructure* — a critical AI safety building block. Key safety features: (1) `pnpm core:no-lm` guard — statically prevents LLM imports in deterministic core, enforced at CI. The agent's decision-making engine cannot silently depend on LLMs. (2) Event-sourced session model with turn diffs, tool provenance, subagent delegation — complete audit trail. (3) SpaceGraphJS visualization makes agent reasoning transparent: semantic zoom (overview→execution→detail), 5 investigative selectors answer 'why this file change?', 'which tools caused failure?', 'what did subagent contribute?', 'what changed after failing test?', 'where did agent retry?'. (4) Hybrid UX: transcript + graph together — log stays primary, graph answers questions. (5) Deterministic layout preserves spatial memory across sessions. (6) Published SpaceGraphJS packages (CONTRACT_VERSION=3) — reusable transparency layer for any agent. This addresses 'interpretability' and 'oversight' — making agent behavior legible to humans.

## Progress

- 2026-11-01: Edge created. Strength 0.8.

## Blockers

- None recorded.
