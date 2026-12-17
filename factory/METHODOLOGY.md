# Factory Reliability Methodology

The goal is a Factory that can run real plans on real repos without silent stalls,
lost work, or unexplained failures. Reliability is earned by observing real
failures, turning each into a deterministic test, fixing it, and only then
widening the real-run exposure.

## 1. What real runs have taught us

| # | Failure class | Lesson |
|---|---------------|--------|
| 1 | Config drift | Plan docs said a default changed; `config.ts` still had the old model. Old project rows lacked new fields (`maxTurnsPerRun: undefined`), disabling generator limits. Effective config must be healed on load, not only at registration. |
| 2 | Wrong / unavailable model | Lightning forgot to commit and did too much per run. Kilo free-hits credits quota. A timeout puts the only model in cooldown; the lane then blocks on `no_available_model` instead of waiting. |
| 3 | Mysterious timeout | A 30 min timeout reported only `timeout`; the work tree had 48 KB of output and progress 70%. A timeout must say: duration, last activity age, event type, last output tail, model. |
| 4 | Post-stop linger | `step_finish reason=stop` can arrive while the CLI lingers. Waiting for `close` burns the timeout. A short exit grace should settle `completed` and kill the process group. |
| 5 | Uncommitted slices | The agent rarely commits. Partial runs accumulated uncommitted work. `trunk` must commit each completed slice, scoped to the slice, with no stale dirty warning. |
| 6 | Preflight global pause | A dirty repo was a critical preflight failure, so one interrupted lane paused every lane. A preflight blocker must be per-project; dirty is a warning, the per-turn clean-tree gate is the enforcer. |
| 7 | Dead-end interventions | Resolving `commit_missing` left the active turn active and stranded. Resolve must requeue both blocked and active turns. |
| 8 | Unreliable progress | Fresh sessions moved progress 100%→50%→60%→70%, re-explored, and ran the full e2e suite. Progress is not proof; plan structure + completion gate + session continuation decide. |
| 9 | First-output stall | Nemotron Ultra via NVIDIA had 0 bytes after 15 min on the real prompt (direct tiny probe was fast). Long silent steps need a first-output budget and a fallback provider, not a longer total timeout. |
| 10 | Unsafe test surface | These real runs happened on the live SpaceGraphJS worktree with pre-existing dirty files. Testing must use a disposable clone/worktree; the live repo is for approved canaries only. |

## 2. What the Factory must be able to do

### Reliability contract

1. **Terminate.** Every run ends in `completed | failed | stopped | crashed` within
   a declared total timeout. No unbounded loop, no silent wait.
2. **Explain.** Every timeout/failure records: model, session, duration, last
   activity age, last event type, last output tail, exit code. Timeouts are
   never just `timeout`.
3. **Preserve work.** Each completed slice is committed (scoped paths) or the
   lane blocks with details. The tree is clean between slices; no destructive git.
4. **Recover.** Crash, restart, kill -9, rate limit, cooldown, missing commit,
   dirty tree, and config drift each have a deterministic recovery path.
   Cooldown is a timed wait (with ETA), not a permanent block.
5. **Verify progress.** Plan checkboxes and markers follow a schema version.
   Completion needs evidence (markers/checkboxes) and is not a single percentage.
   Multi-run plans continue the lane session when allowed.
6. **Route models.** Per-project model preference, provider multiplicity,
   health probes, rate-limit cooldown, and fallback to the next enabled model or
   provider. One bad provider must not block the lane while a fallback works.
7. **Expose state.** Live status shows the current step, last event, elapsed,
   silent time, and model. Structured JSONL logs correlate project, turn,
   execution, model and duration.
8. **Stay safe.** No push, no external messages, no branch gymnastics. Human
   stop/resume, interventions and a kill switch work. Tests never edit a live
   worktree without review.

### Priorities

- **P0 (reliability):** timeouts with evidence; first-output/stall budget; per-slice
  commits; config defaults merged; per-project preflight; cooldown waits/fallback;
  recovery from restart/kill; sandbox test harness.
- **P1 (work quality):** session continuation, plan schema version, completion
  gate, generator limits, structured logs, metrics, live step display.
- **P2 (features):** review/verification gates, provider multiplicity, job
  composition, gate plugins, session export/import, dashboard extras.

Do not start P2 while a P0 item is open.

## 3. Development methodology

**Failure-driven reliability loops.** One failure class per cycle.

1. **Capture.** Record DB row, execution output, structured log, opencode log,
   model, duration and repo state. Name the failure class.
2. **Reproduce deterministically.** Lowest layer possible: fake CLI + temp repo
   + real DB/state machine. It must fail before the fix.
3. **Fix.** Keep the regression test. Run typecheck and the full fast suite.
4. **Replay.** Where possible, save raw `--format json` lines from the real run
   and replay them into the adapter (no model, deterministic).
5. **Safe real-run.** Disposable clone/worktree of the repo (never the live
   tree), one bounded plan item, explicit model and timeout, human watching.
   Stop at the first anomaly.
6. **Measure and record.** Duration, first output, step count, commits, outcome,
   intervention. Update `TODO.factory.12.md` and `STRATEGY.md`.
7. **Promote.** Only after the sandbox passes: a canary run on the real lane
   with a human gate. Never make the live repo the first test.

### Test ladder

| Layer | What | Speed | Use for |
|-------|------|-------|---------|
| L0 | Pure unit tests | ms | parsers, selector, classify, prompts, config merge |
| L1 | Fake CLI + real DB/state + temp git | s | every failure knob: timeout silent/active, stop-linger, kill, rate limit, cooldown, missing commit, dirty tree, config drift, generator limit, restart |
| L2 | Raw JSONL replay fixtures | ms | adapter parsing, session/usage, timeout diagnostics |
| L3 | Toy/pilot harness with real CLI | min | spawn, stream, args, env, commit on tiny repo |
| L4 | Sandbox real repo (clone/worktree) | 5–20 min | one real plan item, watched, with budget |
| L5 | Canary live lane | watched | only after L4 passes; human reviews the diff/commit |

### Rules

- Never test on the live worktree while it has user/agent changes.
- One failure class per change; no feature work mixed with a reliability fix.
- Every real anomaly becomes at least one deterministic test before it is fixed.
- Every timeout must have a budget and an explanation; no `timeout` without
  last-activity context.
- A model that is silent past its first-output budget is a provider failure:
  fail over or block with the measured latency, not a longer wait.
- Record what happened; the plan is live only when a real run proves it.

## 4. Definition of reliable

A Factory release candidate is reliable when:

1. Three consecutive **sandbox** runs on a disposable repo each: commit lands,
   turn completes, project finishes, tree clean, no unexplained timeout, within
   the declared budget.
2. The fault matrix passes deterministically: silent timeout, active timeout,
   stop-linger, kill -9 mid-run, restart recovery, rate limit, cooldown expiry,
   missing commit, dirty tree, config drift, generator limit, model fallback.
3. One **canary** run on the real lane with human review of the commit/diff.
4. Metrics recorded: first-output latency, total duration, commit count,
   timeout count/reasons, intervention count, retries.

Until 1–3 hold, the Factory is a prototype, not reliable.
