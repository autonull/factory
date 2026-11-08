# Computronium

Composable laboratory for learning mechanisms. Investigates when particular combinations of dynamics, substrate, state dynamics, plasticity, credit assignment, and parameter update offer measurable benefits.

## Agent Notes (updated)

- 2026-10-29: Cloned repo (`repos/computronium`). 1 commit in clone. Python 3.14+ required; uses `uv` and modern PEP 695 generics.
- 2026-11-02: Active maturity. Status `v1.0.0`. Full ontology, experiment kernel, and scientific program defined.
- 2026-11-02: **Ultimate potential**: A composable physical-computation co-design platform where every learning mechanism is benchmarked against energy-aware substrates (digital, memristive, neuromorphic, photonic, quantum). The 6-axis ontology (Substrate×Geometry×StateDyn×Plasticity×Credit×Update) becomes a searchable space for discovering learning rules that thrive under real physical constraints — not just abstract ideal conditions. The experiment kernel automates campaigns across this space, publishing results with verifiable power analysis and limitation tags. Research program: systematically map which combinations actually work, publishing the "atlas of effective combinations."
- 2026-11-01: Key technical assets: 6-axis composable ontology (Substrate×Geometry×StateDyn×Plasticity×Credit×Update), experiment kernel with policy-interchangeable runs, verification taxonomy (L1–L5) enforced by CI, energy-aware substrate models (digital, memristive, neuromorphic, photonic, quantum).
- 2026-11-06: Recent CUDA/CPU hardening (TODO80): CPU-first UX hardening complete (P0/P1), worker-level CUDA disable for cpu mode, pre-import CUDA disable for `--device cpu`. Ongoing compatibility fixes.
- 2026-11-08: Major update pulled (v1.1.0 release notes). New capabilities: experiment monitoring/alerts, validation generation, wave experiment module (multi-stage campaigns with Pareto promotion), gate calibration specs, handover guide for collaborative research, generated compatibility matrices (credit/update, geometry/dynamics, substrate/dynamics, availability predicates). CLI capabilities command added. 51 files changed, ~4400 insertions.