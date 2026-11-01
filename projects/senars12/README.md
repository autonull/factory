# SeNARS

Semantic Non-Axiomatic Reasoning System (SeNARS) — bounded, event-sourced cognitive runtime with System 1 (LLM-enabled statistical proposers) and System 2 (exact symbolic reasoning via NAL and MeTTa). Governance layer mediates all state mutations; supports AIKR for edge device deployment.

## Agent Notes

- 2026-11-01: Cloned repo (`repos/senars12`). Node/TypeScript with strict TypeScript; `pnpm` toolchain. Open-source under MIT; extensive use of generic types, discriminated unions, compiled to `dist/bin/bot.js`.
- 2026-11-01: TypeScript strict on new/rewritten modules; uses `@senars/nar` library. Architecture: System 1 (LLM proposers, Judgment Manifold, Reflexes) + System 2 (NAL inference, MeTTa exact computation) + Kernel Gates (Perception/Action/Reward/Budget governance).
- Key technical assets: epistemic firewall (type-level separation of Beliefs vs Goals), event-sourced provenance (append-only JSONL/SQLite, DerivationRecorder, standalone `verifyRecord`), AIKR budget gate (4 dimensions: cycles/depth/LLM calls/memoryOps with TerminationReason enums), source quality grounding (PRIMARY 0.9 → LLM_PRIOR 0.5 with reputation clamping), autonomy mode state machine (5 levels with NAL veto registry), MeTTa integration (e-graphs, rewriting, dependent types).
