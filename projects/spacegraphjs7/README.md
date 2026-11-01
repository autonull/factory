# SpaceGraphJS

Zoomable user interface engine for spatial software. Renders graphs in 2D or 3D, treats every object as a node, and lets the interface verify its own visual quality. Built on WebGL and a dependency-free renderer contract.

## Agent Notes

- 2026-10-31: Cloned repo (`repos/spacegraphjs7`). Node/JavaScript project using `pnpm`. Component architecture with clear host/contract contract.
- 2026-11-01: Alpha status. High modularity: contracts, adapters, plugins, vision analyzers. All visual quality metrics testable through vision system.
- Key technical assets: framework-agnostic renderer contract (CONTRACT_VERSION=3), 3 renderer adapters (SpaceGraph 2D+3D, Cytoscape 2D, SVG static), 11 layout strategies (force, hierarchical, tree, radial, circular, grid, spectral, cluster, timeline, geo, lane), vision system with heuristic+ONNX analyzers and `sg fix` auto-fix, accessibility (DOM mirror, roving tabindex, keyboard traversal, live announcements), second host (framework-free TS) proves reusability.
