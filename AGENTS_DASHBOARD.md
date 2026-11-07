# Dashboard Specification

A bipartite graph served locally. Left: projects. Right: opportunities.
Edges connect each opportunity to its referenced projects via `project_opportunity/` edges.
Feels like a tactical operations board.

---

## Visual Spec

- **Dark background** (`#0b0b14`). Vibrant node colors.
- **Project nodes:** Cyan/teal. Brightness by maturity
  - `active` = bright (`#2c9ab7`)
  - `prototype` = medium (`#e6b800`)
  - `archived` = dim (`#848484`)
- **Opportunity nodes:** Magenta/orange. Color by status
  - `drafting` = warm glow (`#d6604d`)
  - `submitted` = solid (`#d68c3a`)
  - `won` = green (`#4c9a6d`)
  - `lost` = desaturated (`#999999`)
- **Edges:** Semi-transparent curves. Width/opacity by **evidence quality** (computed from `fitAnalysis` evidence classes).
  - `measured` (4) → widest, most opaque
  - `observed` (3) → medium
  - `hypothesized` (2) → thinner
  - `asserted` (1) → thinnest, most transparent
- **Deadlines within 14 days:** Subtle pulse/glow on opportunity nodes.
- **Hover:** Highlight connected nodes and edges. Tooltip with name, status, deadline, amount, edge details.
- **Click:** Persistent tooltip with full details.

---

## Technology

- **SpaceGraphJS** via local build. Single `index.html` in `dashboard/dist/`.
- **Server:** `dashboard/server.cjs` — Node.js built-ins only (`http`, `fs`, `path`). No external deps.
- **Dev:** `cd dashboard && npm run dev` (Vite on :5173 with `/api/data` proxy)
- **Build:** `cd dashboard && npm run build` → outputs to `dashboard/dist/`
- **Run:** `npm start` (serves `dashboard/dist/` at `http://localhost:8080`)

---

## Server Startup Behavior

On startup, `dashboard/server.cjs`:

1. Scans `projects/*/data.json`, `opportunities/*/data.json`, `project_opportunity/*/data.json`
2. Parses each with `JSON.parse`. Reports and skips malformed files.
3. Validates required fields and allowed enum values. Prints warnings.
4. Verifies every edge's `project` and `opportunity` slugs exist under `projects/` and `opportunities/`. Prints warnings for broken references.
5. Builds graph data in memory.
6. Serves `index.html` at `/` and graph data at `/api/data`.
7. Binds to `0.0.0.0:8080`. Falls back to `127.0.0.1` if blocked.
8. Prints the access URL.

---

## Graph Data Schema (`/api/data`)

```json
{
  "nodes": [
    {
      "id": "computronium",
      "name": "Computronium",
      "type": "project",
      "maturity": "active",
      "tags": ["ml", "physics"],
      "description": "...",
      "schemaVersion": 2,
      "techStack": { ... },
      "differentiators": [ { "claim": "...", "evidenceClass": "measured", ... } ],
      "scientificProgram": { ... },
      "dependsOn": ["spacegraphjs7"],
      "dependedBy": ["opencode-spacegraph"],
      "compatibleWith": ["notention9", "senars12", "sumonix"]
    },
    {
      "id": "nlnet-pet-2027",
      "name": "NLnet PET",
      "type": "opportunity",
      "status": "discovered",
      "source": "NLnet Foundation",
      "deadline": "2027-03-15",
      "amount": 50000,
      "currency": "EUR",
      "url": "https://nlnet.nl/PET/",
      "schemaVersion": 2,
      "profile": { "reviewCriteria": [...], "eligibility": {...}, ... },
      "strategicFitTags": ["local-first", ...],
      "submissionTemplate": { "sections": [...], "attachments": [...] }
    }
  ],
  "links": [
    {
      "id": "computronium--nlnet-pet-2027",
      "source": "nlnet-pet-2027",
      "target": "computronium",
      "progress": "drafting",
      "strength": 0.83,
      "fitAnalysis": { "technicalAlignment": {...}, ... },
      "riskAssessment": [...],
      "milestones": [...],
      "submissionHistory": [...],
      "schemaVersion": 2
    }
  ]
}
```

---

## Package.json

```json
{
  "name": "portfolio-workspace",
  "private": true,
  "scripts": {
    "start": "node dashboard/server.cjs"
  }
}
```

No dependencies. One command: `npm start`.

---

## Your Responsibility

You build, maintain, and improve the dashboard. When data changes, the dashboard reflects it on next reload. Improve the visualization when it serves clarity. Do not add complexity for its own sake.
