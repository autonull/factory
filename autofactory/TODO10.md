# TODO10 — Gates, proposals, per-project Inbox (P2)

Short executable plan; see `OC_TODO10.md` for briefing and deferred roadmap.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [ ] U1 human/async gate step: pause objective/flow awaiting, pending item, resume RPC/UI, runner continues other objectives (tests)
- [ ] U2 proposal store lifecycle: pending/accepted/rejected + accept/reject RPC + actor/reason audit + rejection feedback (tests)
- [ ] U3 per-project Inbox UI (scoped, markers, tests)
- [ ] U4 contract locks/ceilings: project maxAutonomy / push:false / reject weakening agent writes (tests)
- [ ] U5 Verification: pnpm verify + UI smoke + self-host TODO10 achieved; update README + OC_TODO11

Notes:
- `Proposal`/`Feedback`/`Artifact` schemas already exist in `types.ts`.
- Gates must pause without blocking the runner; no auto-decide or auto-expire.
