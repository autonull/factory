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

## 3. Source Intelligence

- Maintain source profiles: priorities, review criteria, typical amounts, cycles
- Track source-specific patterns: "NLnet requires EU entity", "Mozilla values local-first"
- Build submission templates per source with pre-filled compliance sections
- Deadline calendar with automated reminders

---

## 4. Submission Lifecycle Management

- Track each submission: `discovered` → `drafting` → `submitted` → `awaiting` → `won`/`lost`
- Version narratives and budgets in `project_opportunity/<edge>/drafts/`
- Compliance checklists per source (forms, biosketches, letters, certifications)
- Post-win: deliverable tracking, reporting deadlines, invoice schedules

---

## 5. Dashboard Extensions

- **Timeline view**: project milestones, opportunity deadlines, award periods
- **Portfolio heatmap**: project×opportunity matrix colored by strength/progress
- **Resource allocation**: visualize effort across concurrent submissions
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
- **Opportunity-first framing** — match project differentiators to source review criteria weights
- **Decomposition focus** — identify extractable shared infrastructure
- **Re-assembly opportunities** — combine projects into category-defining platforms
- **Actionable next steps** — concrete tasks with owners and timelines
