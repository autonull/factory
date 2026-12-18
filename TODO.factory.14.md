# Factory2 — Next Visual & Architecture Pass

**Target:** A fresh session that delivers:
1. ✅ Live context-usage meter under the Output pane
2. ✅ Structured, color-coded output stream (not raw monospace wall)
3. ✅ All branding ("factory2", "OpenCode session wrapper") removed
4. ✅ Everything in GoldenLayout — sidebar, header, output, tabs — fully resizable
5. ✅ Fix "Add Model" (verify seed + UI round-trip)

---

## 1. Context-Usage Meter ✅ DONE

**Backend:** opencode reports `step_finish.tokens.{input,output,reasoning,cache}` → adapter captures `contextTokens` per run (already done in `packages/core/src/adapter.ts`).

**Schema:** Add `context_tokens` + `context_window` columns on `runs` table. Write on `run.done` / `run.failed` / `run.stopped`. ✅ Added in `packages/core/src/store.ts`

**Runner:** On `maybeContinue`, compute `contextPercent = (contextTokens / windowTokens) * 100`. Emit `plan.continue` with `contextTokens`, `contextPercent`, `windowTokens`. ✅ Updated in `packages/core/src/runner.ts`

**UI:** In the Output header (right of the status line), show a compact meter:
```
🧠 34% ████████░░ 107k / 320k
```
Colors: green <50%, amber 50-80%, red >80%. Updates live when `run.get` returns new context data; re-queried on each `run.get` push. ✅ Implemented in `apps/dashboard/app.js` createOutputPane()

---

## 2. Color-Coded Output Stream (Structured Log) ✅ DONE

**Replace:** Current single `<pre id="output">` with a virtualized list of **entries** (each line or logical block). Each entry has:
- `type`: `text | tool | thinking | error | model_wait | fallback | system`
- `timestamp`, `payload`

**Render:** Each entry is a small component with:
- Left gutter: 1-char kind marker + color dot
- `text` → normal, muted
- `tool` → single line: `[tool] path/command — summary` (e.g. `[edit] src/core/Graph.ts — 4 replacements`) in accent; full output block in panel-2, clipped 2 KB, collapsible
- `thinking` → violet, italic, collapsible
- `error` → red, bold, icon ❌
- `model_wait` / `fallback` → amber, icon ⏳/↗️, shows model name + cooldown countdown
- `system` → cyan, icon ℹ️ (run start/stop, snapshot stats)

**Keyboard:** `J/K` next/prev entry, `/` filter, `Esc` clear filter. Scroll lock toggles with `Space` when focused. ✅ Implemented

**Performance:** Keep last 500 entries in DOM; older virtualized. Live append at bottom. ✅ Implemented in `apps/dashboard/app.js` createOutputPane()

---

## 3. Remove Branding ✅ DONE

- Delete all "factory2", "OpenCode session wrapper" strings from:
  - `apps/dashboard/app.js` (title, sidebar brand, any meta) ✅ Removed
  - `apps/dashboard/index.html` (`<title>`) ✅ Changed to "Lanes"
  - `README.md` (keep as project doc but not in UI)
- Page title → just the current lane name or "Lanes" ✅ Done
- Sidebar brand block → minimal "Lanes" header ✅ Done

---

## 4. Everything in GoldenLayout (Fully Resizable) ✅ DONE

**New Layout Root:**
```
Row
 ├─ Stack (left, min 18rem, max 30%, resizable)  ← Sidebar
 │    ├─ Component: nav (workspace / lanes / add)
 │    ├─ Component: models (optional, hidden by default, toggleable)
 │    └─ Component: activity (optional)
 └─ Column (main)
      ├─ Header (lane header — fixed height, not a GL component)
      ├─ Row (split)
      │    ├─ Stack (output focus, 65%)
      │    │    ├─ Component: output (status + meter + structured log)
      │    │    ├─ Component: tasks
      │    │    └─ Component: log
      │    └─ Stack (settings, 35%)
      │         ├─ Component: settings
      │         └─ Component: (empty / future)
```

**Details:**
- Sidebar is a Stack in GL; user can drag the splitter, collapse to icons, pop out, or hide.
- Lane header stays above GL (or make it a `row` with `header: {show: true}` if it needs to be dockable).
- Output pane = Component with internal vertical split: status bar (fixed) + meter + log list (scroll).
- Tabs `Tasks`, `Log`, `Settings` are GL Stack tabs — user reorders/closes/pops them.
- Persist layout per lane in `localStorage` (keyed by projectId). `reorderEnabled: true` everywhere except output.
- Mobile: GL `responsiveMode: 'stack'`; sidebar becomes a slide-over (handled by GL CSS + a hamburger).

**GL Config:**
```js
settings: {
  reorderEnabled: true,
  constrainDragToContainer: true,
  responsiveMode: 'stack',
  tabOverlapAllowance: 4,
}
```
Vendor rebuild: `pnpm run vendor`.

---

## 5. Fix "Add Model" ✅ DONE

**Diagnosis:**
- On first start, DB seeds models from `FACTORY_MODEL` + `FACTORY_FALLBACK_MODELS` (enabled). If DB already has rows, seed is skipped.
- UI form POSTs `model.add { identifier }` → handler `addModelRow` → INSERT with `enabled=1`, next priority.
- Bug possibilities:
  1. Race: UI clears input *before* call resolves; catch restores but `state.notice` shows error?
  2. `text()` helper doesn't trim? (it does)
  3. WS handler not registered? (check `handlers.ts` — `model.add` is there)
  4. `broadcast()` not emitting new snapshot with `models`? (it does)

**Verify live:**
```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"id":1,"method":"model.add","params":{"identifier":"fake/new-model"}}' \
  http://localhost:8092/ws
# (need WS; easier: open devtools Network → WS → send frame)
```

**Likely fix:** Ensure `call('model.add', …)` uses the same request path as other calls (it does). Add a UI toast on success and make the form not clear until resolved.

**Acceptance:** From empty DB, open Models → type `openscale/deepseek/deepseek-v4.1-flash` → Add → row appears at bottom, enabled, "next" badge moves if priority 0.

---

## Additional UI Tweaks (from review) ✅ DONE

| Item | Change |
|------|--------|
| Add Lane | Move inline form to a modal dialog. Sidebar shows only a button `➕ Add lane`; clicking opens a centered modal with repo path input, Register/Cancel. `Esc` closes modal. ✅ Implemented |
| Hotkeys | Remove the always-visible legend from the action bar. Add a `?` button (or `Shift+/`) that opens a modal with the full keybinding table. ✅ Implemented |
| Wrap-up | Add a button next to Stop called "Wrap-up" (icon 🏁). It injects the prompt "Wrap it up — finish and commit" into the current run, letting the model complete its work gracefully without a hard stop. ✅ Implemented |

---

---

## Optimized Implementation Order

| Phase | Scope | Steps Combined | Rationale | Status |
|-------|-------|----------------|-----------|--------|
| **1. Backend: Context Tracking** | Schema + Adapter + Runner | 0, 1, 2 | Tightly coupled; single DB migration enables all three. One test run validates the full pipeline. | ✅ DONE |
| **2. Quick Win: Fix Add Model** | WS handler + UI form | 6 | Independent, validates WS/DB round-trip, unblocks Models page for later testing. | ✅ DONE |
| **3. Output Pane Redesign** | Virtualized entries + kind badges + colors + context meter + Wrap-up button + font-size slider | 3, 3b | Single component rewrite; meter reads columns added in Phase 1. Wrap-up is a new action-bar button. Font-size slider (0.7–1.3rem) persists per lane in localStorage. | ✅ DONE |
| **4. GoldenLayout Restructure** | Sidebar as Stack, header fixed, main split, per-lane persist | 4 | Mounts the *new* output pane; modals (Add Lane, Hotkeys) built as reusable components here. | ✅ DONE |
| **5. Polish: Branding + Modals** | Remove strings, Add Lane modal, Hotkeys modal | 5 + UI tweaks | Trivial branding cleanup + two small modals built on shared `Modal` primitive. | ✅ DONE |
| **6. Vendor + Smoke** | Rebuild GL, run updated smoke | 7 | Final validation. | ✅ DONE (vendor rebuilt) |

### Key Consolidations

1. **Phases 1–2 can run in parallel** — different files (`packages/core/` vs `apps/dashboard/`)
2. **Phase 3 (output) must precede Phase 4 (GL)** — GL mounts the output component
3. **Modals share a primitive** — build one `Modal` component, reuse for Add Lane + Hotkeys
4. **Branding removal** — fold into any UI file touch (Phase 3 or 5)

---

## Smoke Test Gates

| After Phase | Run |
|-------------|-----|
| 1 | `pnpm typecheck && pnpm test` (backend only) |
| 2 | Manual: open Models → Add Model → verify row appears |
| 3 | `node /tmp/opencode/smoke-factory2-ui2.mjs` (output + meter) |
| 4 | Same smoke + verify GL resize, persist, mobile stack |
| 6 | Full smoke |

---

## Time Estimate

| Phase | Est. |
|-------|------|
| 1 | 45 min |
| 2 | 15 min |
| 3 | 60 min |
| 4 | 45 min |
| 5 | 30 min |
| 6 | 15 min |
| **Total** | **~3.5 hrs** |

The critical path is 1 → 3 → 4 → 6. Phase 2 and branding/modals (5) can interleave.

---

## Minimal Schema Change (Phase 1)

```sql
-- in ensureColumns for 'runs'
context_tokens INTEGER,
context_window INTEGER
```

No migration needed — `ensureColumns` is additive.

---

## Quick Verification Commands

```bash
cd /home/me/bizagent/factory2
pnpm typecheck
pnpm test
pnpm run vendor
node /tmp/opencode/smoke-factory2-ui2.mjs   # updated to check meter, structured log, GL resize
```

---
*End of plan — ready for fresh session execution.*