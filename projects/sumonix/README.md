# Sumonix

Semantic OS: where every package, vulnerability, capability, and policy is a fact in a shared knowledge graph, reasoned over by a capable, auditable engine — and the build fails with a proof when policy is violated.

NixOS configurations, nixpkgs derivations, CI pipelines, and runtime telemetry all contribute facts to a single SUMO-native knowledge base. A forward-chaining engine derives transitive closures (dependencies, vulnerabilities, capabilities), subsumes through equivalences, and answers queries with full provenance. Policies are Horn rules; violations halt the build with an independently re-checkable proof. A relaxation menu shows exactly which overrides flip the verdict.

## Agent Notes

- 2026-11-06: Cloned repo (`repos/sumonix`). Pure Nix implementation with LGPL-2.1 license (same as Nix). Uses local store mechanism (`.nix-store/` for eval, `.nix-root/` for builds with substitution). No external dependencies for core engine.
- 2026-11-06: V3 shipping: Horn ingestion, proof export + independent re-checker, build-time policy gate with proof-of-violation, relaxation menu (single flips, size-2 flips, minimal supports). Demo runs in ~30s offline (`./demo/run`), byte-identical output.
- 2026-11-06: 26 application bootstraps designed (B1–B26): Nixpkgs ontology, Epistemic Flakes, json2kif/yaml2kif, Terraform Plan, K8s/Docker Compose, Lockfile+OSV/NVD, License Oracle, OpenAPI/JSON Schema, SQL/dbt Lineage, Git+CODEOWNERS, Firewall/SG Analyzer, RBAC/ABAC Explainer, CI Pipeline Optimizer, Env Validator, Git Hygiene, Semantic Grep, Ontology Task Runner, Change Impact, Compliance Receipt, Proof Badges, Semantic Package Select, Crypto Epistemology, API Evolution, Config Contradiction, Policy-as-Flakes, sumo flake check, sumo assert.
- 2026-11-06: Extension architecture admits 14 capabilities by design (disjunction, well-founded negation, existentials, congruence closure, aggregates, soft rules/MaxSAT, temporal logic, etc.) — each an independent module behind a flag, never touching eval path unless enabled.
- 2026-11-06: Strong alignment with NLnet PET (local-first, data sovereignty, policy-as-code), NGI Zero (decentralized data fusion, local-first architecture), Mozilla OSS (community health, supply chain security), Sloan Foundation (software sustainability), Open Philanthropy (AI safety via policy enforcement).
- 2026-11-06: Key technical assets: SUO-KIF parser, SUMO ontology with equivalence union-find, declaration-driven rule synthesis (166 rules from SUMO's own declarations), stratifier (349 neg-cycle rejections with reasons), naive engine (~1.1s on 286 rules), proof certificate export + zero-shared-code checker, policy gate with relaxation menu.
- 2026-11-10: Verified repo up to date (origin/master). No new commits since 2026-11-06. V3 policy gate with proof-of-violation and relaxation menu remains the shipping milestone.

## Architecture (from docs/readme/40-architecture.md)

```
Merge.kif ──┐
nix-domain  ├─► ingest.classify ──► { ontology │ horn-rules │ rejected(+reasons) }
SEEDS       ┘       │                    │
                    ▼                    ▼
              sumo.nix (+equiv)    engine.run (naive; proven fast enough)
                                        │
                   ┌────────────────────┼────────────────────┐
                   ▼                    ▼                    ▼
             policy gate          relaxation menu        proof export
             (build fails on      (flip-candidates,      (proof.kif →
              violation)          min-drop set)           proof-check.nix)
```

**Interfaces are narrow and total; layers replace independently.**

### Layer Details (from docs/readme/20-what-this-is.md)

| Layer | What It Does |
|-------|--------------|
| 📖 **Parser** (`kif.nix`) | SUO-KIF text → S-expressions (atoms = strings, lists = lists) |
| 🧠 **Ontology** (`sumo.nix`) | `subclass`/`instance`/`equivalent` → ancestors, classOf, `isSubclass`, `isInstance`, domains, well-typedness |
| ⚙️ **Engine** (`datalog.nix`) | Naive forward chaining over Horn rules; every derived fact carries `{ rule, from, round, bindings }` |
| 🔬 **Synthesis** (`reasoner/synthesize.nix`) | Reads SUMO's own declarations (`TransitiveRelation`, `SymmetricRelation`, `subrelation`, `inverse`, `subAttribute`…) and *writes* Horn rules — no hand-curation |
| 🛡️ **Stratifier** (`reasoner/stratify.nix`) | Predicate dependency graph; rejects every rule on a negative cycle with a reason; assigns strata |
| 📥 **Ingestion** (`reasoner/ingest.nix`) | Classifies all `=>`/`<=>`/`forall` forms from Merge.kif; strips quantifiers, splits `or`/`and`, drops ancestor-prop duplicates, applies stratifier cut |
| 📜 **Proof Export** (`reasoner/proof.nix`) | Emits a KIF certificate: ontologies, rules (engine IDs), axioms, steps in round order, bindings, goal |
| ✅ **Independent Checker** (`proof-check.nix`) | Zero shared code. Re-parses, re-derives subsumption, re-evaluates each step. Tamper → loud failure. |
| 🚧 **Policy Gate** (`policy/build-gate.nix`) | `check { goal; passWhen }` → pass/fail with proof tree. `mkPolicyChecked` → derivation that fails the *build* with the proof when policy is violated. |
| 🧭 **Relaxation Menu** (`policy/relax.nix`) | When a gate fails: lists every single toggle whose removal flips the verdict (with proof sketch), size-2 flips when no single does, and minimal supports for a passing goal. |

## V3 — The Policy Product (Shipping Now)

| Milestone | What You Get |
|-----------|--------------|
| **V1** ✅ | Horn ingestion runs; full test suite green |
| **V2** ✅ | Every derived fact has an exported, independently re-checked proof |
| **V3** ✅ | **Build-time enforcement with a proof-of-violation + a relaxation menu** — the demo that justifies this project |
| **V4** ⏳ | Differential CI (Soufflé) — deferred |

> **Benchmark:** ~1.1 s on 286 rules / 23–185 derived facts (ingestion scenario). Well under the 5 s gate. The naive engine ships; semi-naive is skipped.

## Security & AI Governance Alignment (from docs/pick-your-ai-os.md)

**What NixOS gives a computer, Sumonix gives a project:**

| NixOS Property | Sumonix Equivalent | Status |
|----------------|-------------------|--------|
| `configuration.nix`: machine as declared value | Taxonomy, roles, process rules as files | Built: `org/taxonomy.kif`, `org/rules.kif`, `org/classify.nix` |
| `flake.lock`: inputs pinned by hash | Every claim names exact bytes (commit, git blob SHA, SHA-256) | Built: `org/PINS`, `org/pages.json`, `sumo.full/PINS` |
| Reproducible builds | Same pages → same answers on any machine / two Nix evaluators | Built: `tests/org.nix` on mlnix and Nix 2.35.4 |
| Pure evaluation | Check reads pinned data only; fetching separate | Built: `org/check.nix` only reads |
| Content-addressed store | Same bytes = same name; identical copies found by hash | Built for copies (`identicalCopy`) |
| Generations and rollback | Each pin set is a generation; earlier `PINS` rebuilds earlier view | Partly: git keeps generations |
| Atomic switch after build passes | New pin set takes effect when tests pass | Partly: tests exist; switch is a commit |
| `nixos-rebuild test` / VM tests | Rules have tests; 13 mutations each caught by named assertion | Built |
| Assertions and option types | Missing fact = `unclassified`/`unknown`, never a guess | Built |
| `nix why-depends` | Every conclusion has a proof tree (`why ["staleName" page name]`) | Built: `why` in `org/check.nix` |
| Module system | Teams add page kinds/rules as files, merged without editing each other | Not built: one rule table |
| Overlays | Local exception overrides default for one repo, in plain view | Not built |
| Closures (`nix-store -qR`) | "What does this decision depend on?" — links and transitive links | Not built: links not extracted yet |
| Garbage collection | Pages nothing refers to = candidates to retire | Not built |
| Multi-user store: trust the hash | Contributor doesn't need admin's word; anyone recomputes hash | Built for current data |

### What It Does NOT Do
- Does not say who wrote a page — "says it was generated" means page carries its own marker
- Does not read meaning — rule table puts page in kind by path/name; person/model reads "general"/"unknown" pages
- Does not replace review — removes mechanical part so reviewers keep time for judgment calls

## 26 Application Bootstraps (B1–B26)

| ID | Domain | Purpose |
|----|--------|---------|
| B1 | Nixpkgs Ontology | Core package taxonomy |
| B2 | Epistemic Flakes | Flake metadata as knowledge |
| B3 | json2kif / yaml2kif | Format bridging |
| B4 | Terraform Plan | IaC policy enforcement |
| B5 | K8s / Docker Compose | Container orchestration policy |
| B6 | Lockfile + OSV/NVD | Supply chain vulnerability reasoning |
| B7 | License Oracle | License compliance reasoning |
| B8 | OpenAPI / JSON Schema | API contract as policy |
| B9 | SQL / dbt Lineage | Data lineage as knowledge |
| B10 | Git + CODEOWNERS | Ownership and review policy |
| B11 | Firewall / SG Analyzer | Network policy as Horn rules |
| B12 | RBAC / ABAC Explainer | Access control reasoning |
| B13 | CI Pipeline Optimizer | Build pipeline as derivable graph |
| B14 | Env Validator | Environment configuration policy |
| B15 | Git Hygiene | Repository health as rules |
| B16 | Semantic Grep | Code search as query |
| B17 | Ontology Task Runner | Knowledge-graph-driven automation |
| B18 | Change Impact | Dependency impact analysis |
| B19 | Compliance Receipt | Audit-ready proof artifacts |
| B20 | Proof Badges | Verifiable compliance badges |
| B21 | Semantic Package Select | Policy-driven package selection |
| B22 | Crypto Epistemology | Cryptographic assumption tracking |
| B23 | API Evolution | Breaking change detection |
| B24 | Config Contradiction | Configuration conflict detection |
| B25 | Policy-as-Flakes | Flakes as policy modules |
| B26 | sumo flake check / sumo assert | Native Nix integration |

## Extension Architecture (14 Capabilities by Design)

Each capability is an independent module behind a flag — never touches eval path unless enabled:
1. Disjunction
2. Well-founded negation
3. Existentials
4. Congruence closure
5. Aggregates
6. Soft rules / MaxSAT
7. Temporal logic
8. ...and 6 more (modular, opt-in)

## Funder Alignment (Explicit)

| Funder | Alignment Rationale |
|--------|---------------------|
| **NLnet PET** | Local-first, data sovereignty, policy-as-code; proof-of-violation = privacy-enforcing technology |
| **NGI Zero PET** | Decentralized data fusion, local-first architecture; SUMO ontology as open standard |
| **Mozilla MOSS** | Community health, supply chain security; Git/CI/ENV bootstraps directly useful for Mozilla workflows |
| **Sloan Foundation** | Sustainable, interoperable research software; 26 bootstraps = broad research applicability |
| **Open Philanthropy** | AI safety via architectural guarantees; Horn-rule policies with machine-checkable proofs = provable constraints |

## Try It

```bash
mlnix eval --raw tests/org.nix                       # ok
nix-instantiate --eval --strict tests/org.nix        # "ok" on Nix 2.35.4
jq -S -L org -f org/expected.jq org/pages.json       # second reading, no Nix
./demo/run                                             # V3 demo in ~30s offline
```