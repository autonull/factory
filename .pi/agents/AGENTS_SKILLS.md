# Additional Skills (Opt-In)

These capabilities are **activated by human request**. Not built until asked.

---

## 1. Project Discovery & Synthesis

Analyze projects to identify:
- Complementary capabilities for new products/services
- Shared infrastructure to factor out (telemetry, auth, viz)
- Portfolio-level narratives stronger than individual pitches
- Technology transfer opportunities between projects

---

## 2. Deep Project Analysis

For individual projects:
- **Git history**: velocity, contributor trends, bus factor, tech debt signals
- **Architecture review**: modularity, extensibility, maintenance burden
- **Dependency audit**: license risk, supply chain, outdated deps
- **Community health**: issue response time, PR throughput, governance
- **Roadmap synthesis**: infer trajectory from commits, issues, discussions

---

## 3. Funder Intelligence

- Maintain funder profiles: priorities, review criteria, typical amounts, cycles
- Track funder-specific patterns: "NLnet requires EU entity", "Mozilla values local-first"
- Build application templates per funder with pre-filled compliance sections
- Deadline calendar with automated reminders

---

## 4. Application Lifecycle Management

- Track each application: `discovered` → `drafting` → `submitted` → `awaiting` → `awarded`/`rejected`
- Version narratives and budgets in `project_opportunity/<edge>/drafts/`
- Compliance checklists per funder (forms, biosketches, letters, certifications)
- Post-award: deliverable tracking, reporting deadlines, invoice schedules

---

## 5. Dashboard Extensions

- **Timeline view**: project milestones, opportunity deadlines, award periods
- **Portfolio heatmap**: project×opportunity matrix colored by strength/progress
- **Resource allocation**: visualize effort across concurrent applications
- **What-if modeling**: "If we win X and Y, what's combined budget/staffing?"

---

## 6. Strategic Portfolio Report Generation

**Trigger:** On request or at key decision points (quarterly, before major deadlines, after significant changes).

**Process:**
1. `node bin/verify.js` — confirm workspace integrity
2. `node bin/report.js --by-project --by-opp --pipeline --heatmap --deadlines --stale`
3. `node bin/report.js --json` — full data for systematic analysis
4. Read all project/opportunity/edge README.md and data.json
5. Synthesize into structured report

**Output:** `strategic-report-YYYY-MM-DD.md` with:

| Section | Content |
|---------|---------|
| Executive Summary | Portfolio stats, urgent deadlines, key themes, critical risks |
| Project-by-Project | Honest progress, aspirational opportunities table, decomposition potential |
| Cross-Project Synthesis | High-value recombinations, shared infrastructure to extract |
| Opportunity Pipeline | Immediate (≤30d), Near-term (30-90d), Rolling — with deadlines, best edges, actions |
| Strategic Recommendations | Numbered, prioritized with blockers, timeline, rationale |
| Risk Register | Table: risk, likelihood, impact, mitigation |
| Resource Allocation | Ranked engineering priorities, what NOT to invest in |
| Next Actions (This Week) | Numbered concrete tasks |

**Key Principles:**
- **Honest progress** over marketing spin — flag single-maintainer risks, prototype gaps, missing evidence
- **Evidence-graded claims** — use `evidenceClass` (measured/observed/hypothesized/asserted)
- **Funder-first framing** — match project differentiators to funder review criteria weights
- **Decomposition focus** — identify extractable shared infrastructure
- **Re-assembly opportunities** — combine projects into category-defining platforms
- **Actionable next steps** — concrete tasks with owners and timelines

---

## 7. Schema v2 Migration & Enrichment

Migrate projects, opportunities, edges to enhanced schema with evidence-graded claims, funder profiles, fit dimensions.

**Schema v2 Design Principles:**
1. Minimal required fields — current required stay required; all new fields optional
2. Evidence-graded claims — every differentiator tagged with evidence class
3. Funder-first opportunity modeling — structured funder profiles with review criteria weights
4. Edge as fit analysis — decomposed into dimensions with risk assessment
5. Iterative completion — schema is superset; fill what you can, when you can
6. Machine-readable + human-writable — JSON with clear conventions

**Migration Phases:**
1. **Phase 1**: Schema definition in `SCHEMA.md` (done)
2. **Phase 2**: Tooling updates — verify.js, edge.js, report.js, checklist.js validate/generate new fields
3. **Phase 3**: Iterative population — flagship projects first (Computronium, Notention, SeNARS, Sumonix)
   - Add `techStack`, `differentiators` first (highest ROI for matching)
   - Add `scientificProgram` for Notention, Computronium
   - Add `funderProfile` for top 5 opportunities (DOE, NLnet, Mozilla, NSF, Open Phil)
   - Add `fitAnalysis` + `riskAssessment` for active edges
4. **Phase 4**: Advanced views — dashboard badges, radar charts, automated matching

**Key Schema v2 Fields:**

| Entity | Fields |
|--------|--------|
| **Projects** | `techStack`, `differentiators[]` (claim, evidenceClass, evidenceRef, since), `scientificProgram` (researchQuestions, experiments, optimizationSurfaces, evidencePolicy), `dependsOn`/`dependedBy`/`compatibleWith` |
| **Opportunities** | `funderProfile` (priorities, reviewCriteria[], eligibility, budgetCategories[], deliverables[], timeline), `strategicFitTags[]`, `applicationTemplate` (sections[], attachments[]) |
| **Edges** | `fitAnalysis` (6 dimensions × assessment/evidenceClass/evidenceRefs/criteriaMet/gaps), `riskAssessment[]`, `workPackages[]` (status, dependencies, order, evidenceClass), `milestones[]`, `submissionHistory[]` |

**Enrichment Script:** `bin/enrich-edges.js` — heuristic fitAnalysis from justification keywords, milestone generation from workPackages, submissionHistory from progress.

**Backward Compatibility:** All current required fields remain required; all new fields optional; verify.js validates structure if present; no breaking changes; `"schemaVersion": 2` added to all data.json.
