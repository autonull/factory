#!/usr/bin/env node
/**
 * workflow.js — Next actions and workflow automation
 * 
 * Usage:
 *   node bin/workflow.js next-actions [--days 7] [--project <id>] [--opportunity <id>]
 *   node bin/workflow.js triage-stale [--days 21]
 *   node bin/workflow.js deadline-check [--days 30]
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PROJECTS_DIR = path.join(ROOT, 'projects');
const OPPORTUNITIES_DIR = path.join(ROOT, 'opportunities');
const EDGES_DIR = path.join(ROOT, 'project_opportunity');

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function loadAll() {
  const projects = {};
  const opportunities = {};
  const edges = [];

  if (fs.existsSync(PROJECTS_DIR)) {
    for (const d of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true }).filter(d => d.isDirectory())) {
      const data = readJson(path.join(PROJECTS_DIR, d.name, 'data.json'));
      if (data) projects[data.id] = data;
    }
  }

  if (fs.existsSync(OPPORTUNITIES_DIR)) {
    for (const d of fs.readdirSync(OPPORTUNITIES_DIR, { withFileTypes: true }).filter(d => d.isDirectory())) {
      const data = readJson(path.join(OPPORTUNITIES_DIR, d.name, 'data.json'));
      if (data) opportunities[data.id] = data;
    }
  }

  if (fs.existsSync(EDGES_DIR)) {
    for (const d of fs.readdirSync(EDGES_DIR, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== '_templates')) {
      const data = readJson(path.join(EDGES_DIR, d.name, 'data.json'));
      if (data) edges.push(data);
    }
  }

  return { projects, opportunities, edges };
}

function daysUntil(deadline) {
  if (!deadline || deadline === 'rolling') return null;
  const diff = new Date(deadline + 'T00:00:00') - new Date();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}


function computeFitStrength(fitAnalysis) {
  if (!fitAnalysis || typeof fitAnalysis !== 'object') return '—';
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  const classWeight = { measured: 4, observed: 3, hypothesized: 2, asserted: 1 };
  const weights = dims.map(d => classWeight[fitAnalysis[d]?.evidenceClass] || 0).filter(w => w > 0);
  if (weights.length === 0) return '—';
  const avg = weights.reduce((a, b) => a + b, 0) / weights.length;
  return Math.round((avg / 4) * 100) + '%';
}

function formatDate(d) {
  if (!d) return '—';
  return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getActiveEdges(edges, projectFilter, opportunityFilter) {
  return edges.filter(e => {
    if (['awarded', 'rejected', 'completed'].includes(e.progress || 'discovered')) return false;
    if (projectFilter && e.project !== projectFilter) return false;
    if (opportunityFilter && e.opportunity !== opportunityFilter) return false;
    return true;
  });
}

function getUpcomingMilestones(edge, days) {
  if (!edge.milestones) return [];
  const cutoff = Date.now() + days * 86400000;
  return edge.milestones.filter(m => {
    if (['done', 'blocked'].includes(m.status)) return false;
    const due = new Date(m.targetDate + 'T00:00:00').getTime();
    return due <= cutoff;
  });
}

function getStaleEdges(edges, days) {
  const cutoff = Date.now() - days * 86400000;
  return edges.filter(e => {
    if ((e.progress || 'discovered') !== 'drafting') return false;
    const updated = new Date(e.updated + 'T00:00:00').getTime();
    return updated < cutoff;
  });
}

function getUrgentDeadlines(opportunities, edges, days) {
  return Object.values(opportunities).filter(o => {
    const d = daysUntil(o.deadline);
    return d !== null && d <= days;
  }).map(o => {
    const activeEdges = edges.filter(e => e.opportunity === o.id && !['awarded', 'rejected'].includes(e.progress || 'discovered'));
    return { opportunity: o, days: daysUntil(o.deadline), activeEdges };
  });
}

function cmdNextActions(args) {
  const { projects, opportunities, edges } = loadAll();
  const days = parseInt(args.find(a => a.startsWith('--days='))?.split('=')[1] || '7');
  const projectFilter = args.find(a => a.startsWith('--project='))?.split('=')[1];
  const opportunityFilter = args.find(a => a.startsWith('--opportunity='))?.split('=')[1];

  const activeEdges = getActiveEdges(edges, projectFilter, opportunityFilter);
  const urgentDeadlines = getUrgentDeadlines(opportunities, edges, 30); // Always show 30-day deadline view
  const staleEdges = getStaleEdges(activeEdges, 21);

  console.log(`═══════════════════════════════════════════`);
  console.log(`NEXT ACTIONS (next ${days} days)`);
  console.log(`═══════════════════════════════════════════\n`);

  // 1. Urgent Deadlines
  console.log(`🔴 URGENT DEADLINES (≤30 days)`);
  console.log('─'.repeat(50));
  for (const { opportunity, days: d, activeEdges } of urgentDeadlines.sort((a, b) => a.days - b.days)) {
    const urgency = d <= 14 ? '🔴' : '🟡';
    console.log(`${urgency} ${opportunity.name} — ${d} days (${formatDate(opportunity.deadline)})`);
    console.log(`   Funder: ${opportunity.funder} | ${opportunity.currency}${opportunity.amount?.toLocaleString()}`);
    for (const e of activeEdges) {
      const proj = projects[e.project];
      console.log(`   → ${proj?.name || e.project}: ${(e.strength*100).toFixed(0)}% strength, ${e.progress}`);
    }
  }
  console.log('');

  // 2. Milestones due this week
  console.log(`📅 MILESTONES DUE (next ${days} days)`);
  console.log('─'.repeat(50));
  let hasMilestones = false;
  for (const edge of activeEdges) {
    const milestones = getUpcomingMilestones(edge, days);
    if (milestones.length === 0) continue;
    hasMilestones = true;
    const proj = projects[edge.project];
    const opp = opportunities[edge.opportunity];
    for (const m of milestones) {
      const dueDays = daysUntil(m.targetDate);
      console.log(`${proj?.name || edge.project} → ${opp?.name || edge.opportunity}`);
      console.log(`   ${m.id}: ${m.name} — due ${formatDate(m.targetDate)} (${dueDays}d) [${m.status}]`);
    }
  }
  if (!hasMilestones) console.log('   No milestones due this period.');
  console.log('');

  // 3. Edge-specific gaps/conditions needing decisions
  console.log(`🎯 DECISIONS NEEDED (gaps, conditions, blockers)`);
  console.log('─'.repeat(50));
  for (const edge of activeEdges) {
    const items = [];
    if (edge.gaps?.length) items.push(...edge.gaps.map(g => `Gap: ${g}`));
    if (edge.conditions?.length) items.push(...edge.conditions.map(c => `Condition: ${c}`));
    if (edge.riskAssessment?.filter(r => r.impact === 'blocking').length) {
      items.push(...edge.riskAssessment.filter(r => r.impact === 'blocking').map(r => `Blocking risk: ${r.risk}`));
    }
    if (items.length === 0) continue;
    
    const proj = projects[edge.project];
    const opp = opportunities[edge.opportunity];
    console.log(`${proj?.name || edge.project} → ${opp?.name || edge.opportunity}`);
    for (const item of items) console.log(`   [ ] ${item}`);
  }
  console.log('');

  // 4. Stale edges
  if (staleEdges.length > 0) {
    console.log(`⚠ STALE EDGES (>21 days in drafting)`);
    console.log('─'.repeat(50));
    for (const edge of staleEdges) {
      const proj = projects[edge.project];
      const opp = opportunities[edge.opportunity];
      const daysStale = Math.floor((Date.now() - new Date(edge.updated + 'T00:00:00').getTime()) / 86400000);
      console.log(`${proj?.name || edge.project} → ${opp?.name || edge.opportunity} (${daysStale}d stale)`);
      console.log(`   Suggested: review progress, promote/abort/pivot`);
    }
    console.log('');
  }

  // 5. Progress promotions ready
  console.log(`⬆ PROMOTION CANDIDATES`);
  console.log('─'.repeat(50));
  const promotionReady = activeEdges.filter(e => {
    if (e.progress !== 'drafting') return false;
    // Ready if: milestones exist and first is done/in-progress, or workPackages have status
    const hasProgress = e.workPackages?.some(wp => ['in-progress', 'review', 'done'].includes(wp.status)) || 
                        e.milestones?.some(m => ['in-progress', 'done'].includes(m.status));
    return hasProgress;
  });
  for (const edge of promotionReady) {
    const proj = projects[edge.project];
    const opp = opportunities[edge.opportunity];
    console.log(`${proj?.name || edge.project} → ${opp?.name || edge.opportunity}: run \`edge promote ${edge.id}\``);
  }
  if (promotionReady.length === 0) console.log('   None ready for promotion.');
  console.log('');

  // 6. Summary
  console.log(`📊 SUMMARY`);
  console.log('─'.repeat(50));
  console.log(`Active edges: ${activeEdges.length}`);
  console.log(`Urgent deadlines (≤30d): ${urgentDeadlines.length}`);
  console.log(`Milestones due (${days}d): ${activeEdges.reduce((sum, e) => sum + getUpcomingMilestones(e, days).length, 0)}`);
  console.log(`Decisions needed: ${activeEdges.filter(e => (e.gaps?.length || 0) + (e.conditions?.length || 0) + (e.riskAssessment?.filter(r => r.impact === 'blocking').length || 0) > 0).length}`);
  console.log(`Stale edges: ${staleEdges.length}`);
  console.log(`Promotion candidates: ${promotionReady.length}`);
}

function cmdTriageStale(args) {
  const { projects, opportunities, edges } = loadAll();
  const days = parseInt(args.find(a => a.startsWith('--days='))?.split('=')[1] || '21');
  
  const staleEdges = getStaleEdges(edges, days);
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`STALE EDGE TRIAGE (>${days} days)`);
  console.log(`═══════════════════════════════════════════\n`);
  
  if (staleEdges.length === 0) {
    console.log('No stale edges found. ✓');
    return;
  }
  
  for (const edge of staleEdges) {
    const proj = projects[edge.project];
    const opp = opportunities[edge.opportunity];
    const daysStale = Math.floor((Date.now() - new Date(edge.updated + 'T00:00:00').getTime()) / 86400000);
    
    console.log(`${proj?.name || edge.project} → ${opp?.name || edge.opportunity}`);
    console.log(`  Edge: ${edge.id} | Strength: ${(edge.strength*100).toFixed(0)}% | Stale: ${daysStale}d`);
    console.log(`  Progress: ${edge.progress} | Last updated: ${formatDate(edge.updated)}`);
    
    // Suggest action based on state
    const hasWork = edge.workPackages?.some(wp => ['in-progress', 'review', 'done'].includes(wp.status));
    const hasMilestones = edge.milestones?.length > 0;
    const hasGaps = edge.gaps?.length > 0;
    const deadline = daysUntil(opp?.deadline);
    
    if (hasWork || hasMilestones) {
      console.log(`  → SUGGEST: Promote (work in progress)`);
    } else if (deadline !== null && deadline < 30) {
      console.log(`  → SUGGEST: Urgent push (deadline in ${deadline}d)`);
    } else if (hasGaps) {
      console.log(`  → SUGGEST: Address gaps or abort`);
    } else {
      console.log(`  → SUGGEST: Review viability / pivot opportunity`);
    }
    console.log('');
  }
}

function cmdDeadlineCheck(args) {
  const { opportunities, edges } = loadAll();
  const days = parseInt(args.find(a => a.startsWith('--days='))?.split('=')[1] || '30');
  
  const urgent = getUrgentDeadlines(opportunities, edges, days);
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`DEADLINE CHECK (≤${days} days)`);
  console.log(`═══════════════════════════════════════════\n`);
  
  if (urgent.length === 0) {
    console.log(`No deadlines within ${days} days.`);
    return;
  }
  
  for (const { opportunity, days: d, activeEdges } of urgent.sort((a, b) => a.days - b.days)) {
    const urgency = d <= 14 ? '🔴' : '🟡';
    console.log(`${urgency} ${opportunity.name} — ${d} days (${formatDate(opportunity.deadline)})`);
    console.log(`   Funder: ${opportunity.funder} | ${opportunity.currency}${opportunity.amount?.toLocaleString()} | Status: ${opportunity.status}`);
    console.log(`   Active edges: ${activeEdges.length}`);
    for (const e of activeEdges) {
      const status = e.progress === 'drafting' ? '✎' : e.progress === 'submitted' ? '⬆' : e.progress;
      console.log(`     ${status} ${e.project} (${(e.strength*100).toFixed(0)}%)`);
    }
    console.log('');
  }
}

const args = process.argv.slice(2);
const command = args[0];

switch (command) {
  case 'next-actions': cmdNextActions(args.slice(1)); break;
  case 'triage-stale': cmdTriageStale(args.slice(1)); break;
  case 'deadline-check': cmdDeadlineCheck(args.slice(1)); break;
  default:
    console.error(`Usage:`);
    console.error(`  workflow next-actions [--days 7] [--project <id>] [--opportunity <id>]`);
    console.error(`  workflow triage-stale [--days 21]`);
    console.error(`  workflow deadline-check [--days 30]`);
    process.exit(1);
}