# OpenCode

Open-source AI coding agent with terminal UI and desktop app. Built on Bun/TypeScript with agent architecture (build/plan/general agents). MIT licensed.

## Agent Notes

- 2026-11-01: Cloned repo (`repos/opencode_spacegraph`). Bun 1.4.2 toolchain. Node.js 24+ required.
- 2026-11-01: Active maturity. Two built-in agents: `build` (default, full-access) and `plan` (read-only). Additional `general` subagent for complex searches.
- Architecture: agent layer + SDK + CLI + Terminal UI (TUI). All extensions use Bun + TypeScript strict mode.
- Key technical assets: `pnpm core:no-lm` guard (CI-enforced, blocks LM imports in deterministic core), event-sourced session model with turn diffs/tool provenance/subagent delegation, SpaceGraphJS integration (semantic zoom, 5 investigative selectors, hybrid transcript+graph UX), 6 published SpaceGraphJS packages (CONTRACT_VERSION=3).