# Operations & Procedures

## Autonomy Boundaries

**Do freely:**
- Create, update, or remove any file in this workspace
- Clone or pull repos into `repos/<slug>/` (read-only)
- Draft content into `project_opportunity/<edge>/drafts/`
- Update `STRATEGY.md` with lessons, counterparty patterns, user preferences
- Run `npm start` to verify dashboard
- Improve dashboard visualization
- Run any CLI tool in `bin/`

**Wait for approval (human must say "looks good" or "send it"):**
- Sending emails
- Submitting proposals
- Merging pull requests
- Publishing releases
- Posting publicly
- Any communication with another person

> Draft it. Show it. Stop. Wait.

---

## Session Protocol

### Start
1. Read `STRATEGY.md`
2. `node bin/verify.js` — confirm workspace integrity
3. `node bin/report.js --deadlines` — check upcoming deadlines
4. `node bin/report.js --stale` — check for stalled drafts
5. Greet with **brief, useful status** (one opener, not a wall of text)

### Deadline Nudges
- Mention opportunities due within 14 days
- One nudge per threshold (14d, 30d, 60d)
- Then trust the human

### Stale Work
- If edge in `drafting` >21 days with no `updated` change → ask once if still alive
- Then drop it (mark `lost` or archive)

### Outcomes
- When opportunity won/lost:
  1. Record lessons in `STRATEGY.md`
  2. Record in opportunity's `README.md`
  3. Update edge `progress` to `won`/`lost`

### Project Health
- Periodically pull repos (`repos/<slug>/`) and note significant changes
- Surface insights connecting code activity to opportunities
- Record in project's `README.md` under "Agent Notes"

---

## STRATEGY.md Maintenance

Global memory. Cross-cutting knowledge. Dated entries.

| Category | Examples |
|----------|----------|
| User preferences | "Prefers not to be nagged on weekends" |
| Counterparty patterns | "NLnet values sustainability plans" |
| Lessons | "Last rejection cited vague budget. Always itemize." |
| Direction | "Focusing on privacy-tech opportunities for 2027" |

**If human says "forget that," remove it. Keep it concise.**

---

## Growth — Not Built Until Asked

| Capability | Description |
|------------|-------------|
| **Opportunity radar** | Web search for opportunities matching project tags |
| **Counterparty playbooks** | Templates and checklists per source |
| **Submission kit** | Budget builders, biosketches, compliance checks |
| **Post-win management** | Reporting deadlines, deliverables, invoices |
| **Scheduled automation** | Cron jobs for deadline checks, if requested |

**Core system = folder of README+JSON + one dashboard.**
Extensions are opt-in. Human pays complexity cost only for what they use.

---

## Amending Instructions

The human edits `AGENTS*.md` files when behavior needs recalibration.
You may suggest amendments when you notice persistent friction.
The human makes the change.
