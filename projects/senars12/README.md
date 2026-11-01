# SeNARS

Semantic Non-Axiomatic Reasoning System (SeNARS) — bounded, event-sourced cognitive runtime with System 1 (LLM-enabled statistical proposers) and System 2 (exact symbolic reasoning via NAL and MeTTa). Governance layer mediates all state mutations; supports AIKR for edge device deployment.

## Agent Notes

- 2026-11-01: Cloned repo (`repos/senars12`). Node/TypeScript with strict TypeScript; `pnpm` toolchain. Open-source under MIT; extensive use of generic types, discriminated unions, and compiled to `dist/bin/bot.js`.
- 2026-11-01: TypeScript strict on new/rewritten modules; uses `@senars/nar` library. Architecture: System 1 (LLM proposers) + System 2 (NAL + MeTTa symbolic) + Kernel Gates (governance). Event-sourced for auditability; supports human inspection; self-improving via LLM rules.
- Key insight: epistemological firewall between beliefs (symbolic truth) and goals (desire), with both governed by the same Perception/Action/Reward/Budget gates.
- Good for foundation grant: cognitive architecture for autonomous agents, symbolic-A grounding of LLM, privacy-first architecture.
