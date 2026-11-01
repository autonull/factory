# OpenCode

Open-source AI coding agent with terminal UI and desktop app. Built on Bun/TypeScript with agent architecture (build/plan/general agents). MIT licensed.

## Agent Notes

- 2026-11-01: Cloned repo (`repos/opencode_spacegraph`). Bun 1.4.2 toolchain. Node.js 24+ required.
- 2026-11-01: Active maturity. Two built-in agents: `build` (default, full-access) and `plan` (read-only). Additional `general` subagent for complex searches.
- Architecture: agent layer + SDK + CLI + Terminal UI (TUI). All extensions use Bun + TypeScript strict mode.
- Key insight: `pnpm core:no-lm` guard blocks LM imports in core — enforces deterministic engine. Event-sourced audit trail with derivation recording.
- Contribution guard: `pnpm schema:grammar` ensures fragment bounds are not spelled inline.
- Funding potential: developer-tools category; the `no-LM` guard could address AI safety concerns for enterprise adoption.