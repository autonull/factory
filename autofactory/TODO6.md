# TODO6.md — Autofactory: Hardening the Plan Loop (from self-build observations)

**Status:** follow-up to `TODO5.md`; queue after TODO5's 14 slices complete.
**Date:** 2026-12-30
**Target:** `autofactory/` (factory3).
**Progress:** `<!-- factory:progress: 100% -->` (4/4 slices: all slices done)

---

## 1. Why this exists

Observed while factory2 + nemotron built TODO5 M1.1–M5.1 in two sessions:
6 slices, 27→118 tests, every commit verified, ~30 min, one model.

- **Deterministic checkboxes worked; self-reported progress did not.** At the
  end of run 1 the model reported `Plan progress: 7` while M1.1–M1.3 (3/14,
  21%) were committed. factory2's `continuation.ts` prefers reported progress
  over checkbox-derived (`reported ?? marker ?? derived`) — a wrong "100%"
  could stop the loop early. Autofactory's `planloop.ts` **already** derives
  progress only from `plan.progress` checkboxes; keep that as the sole loop
  condition and lock it with a test.
- **Bare `continue` leans on session memory.** factory2 sends the same full
  plan and a bare `continue` each iteration. The model bridged the gap by
  re-reading files, but context grows (82k → 152k tokens). Delta prompt
  (next slice, remaining, branch/dirty, last verify) is cheaper and survives
  fresh restarts.
- **No context-limit recovery.** Window came from the API (1M); a real limit
  error currently fails/cools the model. A context error should reset the
  session and retry from plan state.
- **The model writes its own tests.** `pnpm verify` green is necessary, not
  sufficient. Prompt rules are the only guard today ("never weaken tests or
  acceptance"). Add a mechanical guard.
- **Gate and guardrails belong in the prompt itself** (they now are in
  `prompts.ts`); add regression tests so they stay there.
- **M4.1 dashboard** landed as one slice (`dashboard.html` + `/dashboard`
  route + route test). Do a short manual usability pass; do not rebuild it.

---

## 2. Slices (one verified commit each)

- [x] **D1 — Delta continue prompt + deterministic-progress test.**
  - `prompts.ts`: added `CONTINUE_PLAN_DELTA` template with vars `{{planPath}}`,
    `{{next}}`, `{{done}}`, `{{total}}`, `{{branch}}`, `{{dirty}}`,
    `{{lastVerify}}`; kept the gate (`pnpm verify`) and the "never weaken
    tests/acceptance" lines.
  - `planloop.ts`: computes the vars each iteration from `parsePlanProgress`,
    git status, and the previous probe result; uses the delta prompt after
    iteration 1 (full plan on first iteration).
  - Tests: rendered prompt contains next/remaining/verify; a fake LM that
    claims completion in its text while checkboxes remain does **not** stop
    the loop; the loop stops only when every checkbox is ticked.

- [x] **D2 — Context-limit recovery.**
  - `opencode.ts`: added `context` error type; classifies context-limit errors
    (`context`, `too many tokens`, `context_length_exceeded`, `maximum context`,
    `prompt is too long`) via `classifyError`.
  - `planloop.ts`: on `context` error, clears session id (fresh dispatch),
    retries once with the delta prompt, records a `degrade` Decision, does not
    cool the model.
  - Tests: fake binary emits context error once then succeeds → loop completes
    fresh; model remains enabled (not cooled); a `degrade` Decision is recorded.

- [x] **D3 — Self-grading guard.**
  - `guards.ts` (new): `captureGuardBaseline` (checked/unchecked plan items,
    test files, test-case counts) and `checkGuard` (violations: unchecking a
    box, removing an item, deleting a test file, shrinking test count).
  - `planloop.ts`: captures baseline before the loop; after each LM step runs
    `checkGuard`; on violation, marks the step failed, records a measured
    `Observation` and an `escalate` `Decision`, and prevents the objective from
    becoming `achieved`.
  - Tests: unchecking a box, deleting an unchecked item, deleting a test file,
    shrinking test count each fail; normal progress passes.

- [x] **D4 — Prompt and dashboard verification.**
  - Tests assert rendered prompt includes `pnpm verify`, both guardrail lines
    ("Never weaken acceptance criteria", "do not weaken or delete tests"), and
    delta variables in CONTINUE_PLAN_DELTA.
  - Manual pass with `pnpm factory serve`: /health, /projects, /dashboard (HTML),
    / → /dashboard redirect, WebSocket JSON-RPC (project.list, project.info,
    run.list, event.list, model.list) all work. Dashboard shows projects,
    objective detail, events.
