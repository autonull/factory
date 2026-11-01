# SpaceGraphJS

Zoomable user interface engine for spatial software. Renders graphs in 2D or 3D, treats every object as a node, and lets the interface verify its own visual quality. Built on WebGL and a dependency-free renderer contract.

## Agent Notes

- 2026-10-31: Cloned repo (`repos/spacegraphjs7`). Node/JavaScript project using `pnpm`. Component architecture with clear host/contract contract.
- 2026-11-01: Alpha status. High modularity: contracts, adapters, plugins, vision analyzers. All visual quality metrics are testable through the vision system.
- Key insight: engine can analyze its own output quality and auto-fix with `sg fix`. Enables vision-closed loops for visual regression testing.
- Good funding story: addresses visual UI quality, potentially applicable to developer tooling, documentation, and design systems. Enterprise interest in visual quality automation.
