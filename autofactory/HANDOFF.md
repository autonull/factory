# Autofactory — Final Handoff

**Status:** roadmap TODO5–TODO13 complete. Autofactory is the single active
tool; `factory2/` and `factory-archive/` are reference only.

## Completed plans
- `TODO5.md` — factory2 parity + metamodel (14/14)
- `TODO6.md` — loop hardening (4/4)
- `TODO7.md` — acceptance + dashboard Models (3/3)
- `TODO8.md` — cutover + prompt objectives/presets/model edit (5/5)
- `TODO9.md` — autonomy dials/routing/rigor/context threshold (5/5)
- `TODO10.md` — gates/proposals/Inbox/contracts (5/5)
- `TODO11.md` — artifacts/reports/feedback (5/5)
- `TODO12.md` — trajectory/supervise/experiments (5/5)
- `TODO13.md` — hardening & archive (4/4)

Self-host objectives `complete-todo7` ... `complete-todo13` in
`data/projects/autofactory/objectives/` reached `achieved` (gitignored runtime
data; reports live there).

## Commands
```bash
cd /home/me/bizagent/autofactory
pnpm verify                    # tsc --noEmit && vitest run (the gate)
pnpm factory preflight <repo>  # environment + artifact-path checks
pnpm factory serve --port 8093 # HTTP + WS dashboard
pnpm factory cleanup [proj]    # bounded retention cleanup
```
Root workspace shortcuts: `pnpm factory`, `pnpm factory:serve`,
`pnpm factory:verify`, `pnpm factory:test`, `pnpm factory:typecheck`.

## Key capabilities
- Metamodel: projects (ceilings), objectives (plan/prompt/routing/autonomy
  preset), flows/runs/steps, observations/decisions/usage, proposals,
  artifacts, feedback; policy snapshots with L0–L5 grants/dials/gates.
- Flows: verify, prompt, continue-plan-loop, supervisor (`run <proj> <id>
  supervise`), human gates (pause/awaiting/resume via `gate.resume`).
- Autonomy: thrift routing modes, rigor required probes, oversight gates,
  context-threshold fresh sessions, contract locks/ceilings.
- Governance: per-project Inbox (`proposal.list/accept/reject`), rejection
  feedback, trajectory summary (`trajectory.get`), worktree experiments.
- Artifacts/reports: durable vs scratch paths, curation, retention, video
  never durable; report.md includes probes before/after, diffstat, usage and
  artifacts.
- Hardening: preflight and bounded cleanup; dashboard tabs Projects/Inbox/
  Activity/Models + objective Runs/Observations/Report/Decisions/Artifacts/
  Feedback, live runner/queue status, step statuses/errors/output, trajectory
  summary, autonomy-level/project-ceiling controls, model context/price edit.

## Notes for future work
- All plans keep `pnpm verify` green; never weaken tests or acceptance.
- Model policy: `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`.
- Cleanup never deletes active objective state, durable artifacts, or JSONL
  audit logs. Preflight never mutates the repo.
- `factory2/TODO4.md` remains the full-vision reference for anything beyond
  this roadmap.
