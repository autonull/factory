# TODO13 — Hardening & archive (P5)

Short executable plan; see `OC_TODO13.md` for briefing.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] X1 preflight checks: git, opencode binary, writable data dir, disk space, artifact path guards (tests + CLI)
- [x] X2 log/run retention and cleanup command/RPC (tests)
- [x] X3 docs + archive factory2/factory-archive as reference; single active tool note (verify/tests)
- [ ] X4 Final verification: pnpm verify + UI smoke + self-host TODO13 achieved; update README + final handoff

Notes:
- Keep preflight read-only and non-destructive; report issues clearly.
- Archive means reference-only notes, not deleting history.
