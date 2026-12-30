# TODO11 — Artifacts, reports, feedback (P3)

Short executable plan; see `OC_TODO11.md` for briefing and deferred roadmap.
One verified slice per commit (`pnpm verify` green, checkbox ticked).

- [x] V1 artifact registry: metadata, durable vs scratch paths, keep/discard curation, video-never-committed guard, retention (tests)
- [x] V2 report packet improvements: probe before/after, diffstat, budget/usage, artifacts (tests)
- [x] V3 feedback lifecycle: review cards/verdicts, implicit signals, feedback into prompt context (tests)
- [x] V4 UI artifacts/report rendering and feedback/verdict controls (markers/tests)
- [ ] V5 Verification: pnpm verify + UI smoke + self-host TODO11 achieved; update README + OC_TODO12

Notes:
- `Artifact` and `Feedback` schemas and `artifacts.jsonl`/`feedback.jsonl` store
  helpers already exist in `types.ts`/`store.ts`.
- Keep video artifacts out of git; prefer metadata + workspace-local paths.
