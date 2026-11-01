# Strategy

Global memory for grant work and project tracking.

## Funder Patterns & Lessons

**2026-11-01**: NLnet PET/NGI Zero — value privacy-by-default architecture, decentralized protocols (Nostr), open governance, sustainability plans. Require EU entity for NGI Zero. Previous rejections cited vague "open source" claims without community metrics.

**2026-11-01**: Mozilla MOSS — two tracks: Foundational Technology (core infra) and Mission Partners (aligned mission). Values: open governance, community health, accessibility, security audit. Staff reviewers are technical — lead with architecture.

**2026-11-01**: Climate Change AI — focus on deployed tools + technical novelty. Require: problem significance, ML contribution, feasibility, impact pathway. Interdisciplinary teams favored. Open-source release required.

**2026-11-01**: Sloan Foundation — rolling deadline, ~$500K typical. Program officers are technical. Lead with architecture, not vision. Want: sustainable maintenance, community adoption, interoperability.

**2026-11-01**: NSF CSSI — ~$2M, deadline 2027-02-15. Two tracks: Framework (integrated stack) and Elements (components). Require: broader impacts, sustainability, diversity/inclusion. Multi-institution preferred.

**2026-11-01**: Open Philanthropy AI Safety — rolling, large awards ($100K–$5M+). Highly competitive, technical review. Theory of change must be explicit. Program officers (Ajeya Cotra, etc.) deeply technical.

**2026-11-01**: Long-Term Future Fund — rolling, ~$100K–$1M. Managers (Oliver Habryka) know AI safety landscape. Reference relevant work: NARS, MeTTa, AIKR, capability control. Smaller awards typical but can scale.

**2026-11-01**: DOE SBIR — Phase I ~$250K for 6-12 months, feasibility focus. Must submit via ConnectWerx by Dec 16, 2026. Commercialization plan required. Budget itemization critical (last rejection cited vague budget).

**2026-11-01**: NSF America's Seed Fund — rolling pitch submission. Project Suitability Assessment first (1-2 month turnaround). Phase I ~$250K, Phase II ~$1M. Broader impacts must be clearly articulated.

## Project–Opportunity Affinity Clusters

### Privacy/Decentralized Cluster
- **notention9** (flagship): local-first, Nostr, encrypted chat, capability-scoped agents
- **gevcv** (supporting): local-only execution, user-controlled data exposure
- **Opportunities**: NLnet PET (0.95), NGI Zero (0.9), Mozilla MOSS (0.7)

### AI Safety/Alignment Cluster
- **senars12** (flagship): epistemic firewall, System 1/2, kernel gates, event-sourced provenance
- **opencode-spacegraph** (strong): no-LM guard, audit trail, SpaceGraphJS transparency layer
- **notention9** (supporting): capability control, privacy-by-default
- **Opportunities**: Open Philanthropy (0.95/0.8/0.7), LTFF (0.9/0.75/0.7)

### Climate/Energy Cluster
- **computronium** (flagship): energy-aware ML, physics-constrained learning, substrate-aware search
- **gevcv** (strong): live planetary monitoring (fires, weather, satellites, ships)
- **spacegraphjs7** (supporting): spatial viz for climate/energy systems
- **Opportunities**: CCAI (0.85/0.8/0.6), DOE SBIR (0.9), NSF CSSI (0.85/0.8)

### Scientific Infrastructure Cluster
- **computronium** (core): 6-axis ontology, experiment kernel, verification taxonomy (L1-L5)
- **spacegraphjs7** (strong): renderer contract, vision auto-fix, 11 layouts, accessibility
- **senars12** (supporting): event-sourced cognitive runtime, derivation verification
- **Opportunities**: Sloan (0.9/0.75/0.65), NSF CSSI (0.85/0.8/0.7)

### Developer Tools Cluster
- **opencode-spacegraph** (flagship): AI coding agent + graph transparency
- **spacegraphjs7** (strong): ZUI engine, visual quality automation
- **Opportunities**: Mozilla MOSS (0.85/0.8), GitHub Accelerator (pending)

## Priority Actions

1. **DOE SBIR** — Deadline Dec 16, 2026. Computronium strong fit (0.9). Need: small business entity, national lab partner, budget itemization.
2. **NSF Project Suitability** — Submit ASAP for notention9 (0.9), computronium (0.5), spacegraphjs7 (0.4). 1-2 month turnaround.
3. **Mozilla MOSS** — Deadline Jan 15, 2027. Three-project portfolio. Need: community metrics, accessibility audit, security audit.
4. **NLnet PET** — Deadline Mar 15, 2027. Notention flagship (0.95). Need: CRDT sync, NIP proposals, EU partner for NGI Zero.
5. **Open Philanthropy / LTFF** — Rolling. Senars12 flagship (0.95/0.9). Need: architecture paper, MeTTa native, red-team evaluation.

## Standardized Data Model

### Project (`projects/<slug>/data.json`)
Pure project metadata — no grant info:
```json
{
  "id": "slug",
  "name": "Display Name",
  "description": "One-sentence summary",
  "repo": "/path/to/repo",
  "maturity": "active|prototype|archived",
  "tags": ["tag1", "tag2"],
  "created": "YYYY-MM-DD",
  "updated": "YYYY-MM-DD"
}
```

### Project (`projects/<slug>/README.md`)
Human-readable narrative + technical agent notes (architecture, key assets, gaps) — **no grant mapping**.

### Opportunity (`opportunities/<slug>/data.json`)
Opportunity metadata + rich `links` object:
```json
{
  "id": "slug",
  "name": "Opportunity Name",
  "funder": "Funder Name",
  "deadline": "YYYY-MM-DD|rolling",
  "status": "discovered|drafting|submitted|awaiting|awarded|rejected",
  "amount": 123456,
  "currency": "USD|EUR",
  "projects": ["project-slug1", "project-slug2"],
  "links": {
    "project-slug": {
      "strength": 0.95,
      "justification": "Detailed rationale citing specific project features",
      "conditions": ["Must have X", "Need partner Y"],
      "evidence": ["Specific repo feature 1", "Specific repo feature 2"],
      "gaps": ["Missing feature 1", "Risk factor 2"],
      "workPackages": [{ "name": "...", "focus": "...", "durationMonths": 6 }]
    }
  },
  "url": "https://...",
  "created": "YYYY-MM-DD",
  "updated": "YYYY-MM-DD"
}
```

### Opportunity (`opportunities/<slug>/README.md`)
Strategy, funder context, narrative direction, lessons learned — **no technical project details** (those are in links).

### Legacy Compatibility
Both `linkStrengths`/`linkReasons` (flat) and `links` (rich) formats supported by API.

## Dashboard

- **API**: `/api/data` serves 6 projects, 10 opportunities, 26 rich links
- **Node server**: `dashboard/server.cjs` (Node built-ins, port 8080)
- **Vite dev**: `dashboard/vite.config.ts` (port 5173, proxies `/api/data`)
- **Frontend**: SpaceGraphJS dogfooding — force layout, semantic zoom, hover tooltip, click sidebar, filters, search

## Rhythms

- **Session start**: Read STRATEGY.md, scan workspace, greet with status
- **Deadlines**: Mention opportunities due within 14 days (DOE SBIR: 45 days out)
- **Stale work**: If `drafting` ≥ 3 weeks with no movement, ask once if alive
- **Outcomes**: Record lessons in STRATEGY.md and opportunity README.md
- **Project health**: Periodically pull repos, note significant changes

---
*Updated 2026-11-01: Added 8 new opportunities with rich link schema. Dashboard API updated.*