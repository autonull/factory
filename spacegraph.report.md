# SpaceGraphJS Downstream User Report

**Context:** Building a grant workspace dashboard — bipartite graph of Projects ↔ Opportunities, ~10 nodes, ~4 edges. Force-directed layout, hover tooltips, click sidebar, filters, keyboard shortcuts.

**Verdict:** SpaceGraphJS is impressive engineering but currently **not suitable for this use case**. The API surface is unstable, documentation is missing, and core features (layout, edges, HTML nodes) have significant gaps.

---

## What Worked

### 1. Zero-dependency dev server
The built-in Vite plugin system for `/api/data` worked instantly. No Express, no custom server needed for the dev workflow.

### 2. `SpaceGraph.create()` bootstraps fast
```ts
const sg = await SpaceGraph.create(container, spec, { chrome: true });
```
One call gives you renderer, camera, interaction, plugin manager. The `chrome: true` flag enabling Minimap/HUD/ZoomUI/ZoomBands is a great default.

### 3. Event system is well-designed
```ts
sg.events.on('node:pointerenter', ({ node }) => { ... });
sg.events.on('node:click', ({ node }) => { ... });
sg.events.on('background:click', () => { ... });
```
Typed events, proper payloads, consistent naming. This is the strongest part of the API.

### 4. Camera helpers
```ts
sg.fitView(100, 1.5);
sg.focusNode(id, 80, 0.8);
```
These work reliably and animate smoothly.

### 5. `layoutOnce('force', { spacing, iterations, seed })`
The concept is exactly right: deterministic, one-shot, frozen after. The signature matches what a dashboard needs.

---

## What Didn't Work

### 1. Force layout produces overlapping/stacked nodes
```ts
await sg.layoutOnce('force', { spacing: 120, iterations: 200, seed: 42 });
```
Result: all nodes at roughly the same position. The algorithm runs but the output positions are not applied to the nodes, or the node positions are ignored by the renderer. No error, no warning — just silently wrong.

### 2. Re-layout is a no-op
Calling `layoutOnce` again (even with different seed) does nothing. The nodes don't move. The promise resolves but positions are unchanged.

### 3. `HtmlNode` type is undocumented and fragile
```ts
nodes.push({
  type: 'HtmlNode',
  label: 'Name',
  data: { content: '<div>...</div>', backgroundColor: '#...', borderColor: '#...', width: 280, ... }
});
```
- No TypeScript types for `HtmlNode.data` properties
- `content` expects HTML string but rendering is inconsistent
- `backgroundColor`/`borderColor`/`width`/`height`/`padding`/`borderRadius`/`fontSize` — all guessed from demo code, not documented
- Nodes render as tiny unreadable boxes or huge overlapping rectangles depending on mystery conditions

### 4. Edges don't render with `HtmlNode`
```ts
edges.push({
  type: 'Edge',
  data: { color: 0x555555, thickness: 2, opacity: 0.5, label: '90%', fontSize: 10, dashed: false }
});
```
With `HtmlNode` source/target, edges are invisible. Switching to `ShapeNode` makes edges appear. This is a fundamental incompatibility not mentioned anywhere.

### 5. `setDepth('orbit')` / `setDepth('flat')` is confusing
- `'flat'` = orthographic (good for 2D)
- `'orbit'` = perspective with orbit enabled (not "3D" in any useful sense)
- The camera ends up at weird angles; `fitView` after toggle breaks framing
- No semantic "2D mode" / "3D mode" — just depth treatments that affect projection, orbit, and card facing simultaneously

### 6. No picking API exposed
```ts
// This doesn't exist:
const picked = sg.renderer.pick(x, y);
// Workaround: use events, but they fire on node object, not screen coords
```
Had to rely on `node:pointerenter` events instead of raycasting. Works but means tooltip position must be tracked manually from `pointermove`.

### 7. `sg.clear()` + `sg.loadSpec()` doesn't reset layout
After filtering nodes and rebuilding the spec:
```ts
sg.clear();
sg.loadSpec(newSpec).render();
await sg.layoutOnce('force', ...);
```
The new nodes appear at (0,0,0) and `layoutOnce` doesn't move them. The layout plugin seems to cache state keyed by node ID and refuses to re-place.

### 8. TypeScript types are incomplete
- `SpaceGraphTheme` has `background`, `node: { fill, stroke }`, `edge: { color }` — but `nodeColor`/`edgeColor` in old examples don't work
- `DepthMode` is `'flat' | 'layered' | 'depth-stack' | 'orbit'` — `'perspective'` is not valid (despite appearing in demos)
- `EdgeData` expects `color: number` (hex) not string
- `HtmlNode` data shape is completely untyped
- Many plugin options are `any`

### 9. No documentation, only demos
- No API reference, no guides, no type docs
- Demos use internal imports (`@src/index.ts`) not the public package
- Demos use patterns that don't work with the published npm package
- `DEFAULT_CHROME_PLUGINS`, `DEFAULT_SYSTEM_PLUGINS` are exported but not documented

### 10. Bundle size is massive
```
dist/assets/index-CjA2QklI.js     1,065.93 kB  (297 kB gzipped)
```
Includes ONNX runtime, WASM, KaTeX, Chart.js, Monaco — none of which a simple graph needs. No tree-shaking entry points for "core only."

---

## Architecture Mismatch

SpaceGraphJS is built for **session/transcript visualization** (turns, lanes, hierarchy, streaming updates, ergonomics plugins, vision models). 

My use case is a **static bipartite graph dashboard**:
- 2 node types, 1 edge type
- One-shot force layout
- Rich HTML labels
- Filter/search/rebuild
- Hover tooltip + click sidebar

The library forces session concepts (turns, depths, lanes, ergonomics, physics, history, LOD, auto-layout, auto-color) onto every graph. There's no "simple mode."

---

## Specific Bugs Encountered

| Issue | Workaround | Fixed? |
|-------|------------|--------|
| Force layout positions ignored | None found | No |
| `layoutOnce` no-op on second call | Destroy & recreate `SpaceGraph` | No |
| `HtmlNode` + `Edge` invisible | Use `ShapeNode` (but lose HTML labels) | No |
| `clear()` + `loadSpec()` + `layoutOnce` = nodes at origin | Recreate `SpaceGraph` instance | No |
| `setDepth('orbit')` breaks camera | Avoid; stay in `'flat'` | No |
| `theme.nodeColor` invalid | Use `theme: { node: { fill, stroke } }` | Yes (by guessing) |
| `EdgeData.color` string rejected | Use `0xRRGGBB` number | Yes (by guessing) |
| No `renderer.pick()` | Use `node:pointerenter` events | Partial |

---

## Recommendations for the Project

### If you want downstream users like me:

1. **Publish a minimal entry point**: `spacegraphjs/core` with just Graph, Renderer, CameraControls, ForceLayout, HtmlNode, Edge. No vision, no ONNX, no Monaco, no KaTeX, no Chart.js.

2. **Document `HtmlNode` data schema**: What properties exist? `content`, `backgroundColor`, `borderColor`, `width`, `height`, `padding`, `borderRadius`, `fontSize`, `lineHeight`, `color` — which are required, which are optional, what are the defaults?

3. **Fix `layoutOnce`**: It should always re-compute positions for un-pinned nodes. Current behavior (run once, cache forever) breaks any dynamic graph.

4. **Make `HtmlNode` + `Edge` work**: This is a basic requirement. If HTML nodes can't have edges, say so in big letters.

5. **Add a `SimpleGraph` preset**: 
   ```ts
   import { SimpleGraph } from 'spacegraphjs/simple';
   const sg = await SimpleGraph.create(container, { nodes, edges });
   ```
   No chrome, no ergonomics, no physics, no vision — just force layout + HTML nodes + edges + camera + events.

6. **Write an API reference**: Even auto-generated from TypeScript would help. The `types.ts` file is the only documentation.

7. **Export a `layout` function** that takes nodes/edges and returns positions — decoupled from the renderer. Let users run layout in a Web Worker if they want.

---

## Conclusion

SpaceGraphJS is a **session visualization engine** that happens to render graphs. It excels at its designed use case (streaming transcripts, turn-based conversations, spatial software).

For a **static graph dashboard**, it's the wrong tool. The overhead (bundle size, API complexity, missing docs, broken layouts) exceeds the value.

**Next step for this project:** Replace with a minimal D3.js force simulation or Cytoscape.js — both have working layouts, documented APIs, and ~50 kB bundles.

---

*Report written after ~6 hours of integration work. SpaceGraphJS version: 8.5.0 (local build from `/repos/spacegraphjs7`).*