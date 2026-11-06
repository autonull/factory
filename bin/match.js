#!/usr/bin/env node
/**
 * match.js — Show fit dimensions and decision signals (no compound scores)
 * 
 * Usage:
 *   node bin/match.js --project <project-id> [--top N]
 *   node bin/match.js --opportunity <opportunity-id> [--top N]
 *   node bin/match.js --all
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

function checkEligibility(opportunity) {
  const fp = opportunity.funderProfile;
  if (!fp?.eligibility) return { pass: true, blockers: [] };
  
  const hardBlockers = [];
  if (fp.eligibility.entityRequired && (opportunity.funder?.toLowerCase().includes('nsf') || opportunity.funder?.toLowerCase().includes('doe') || opportunity.funder?.toLowerCase().includes('sbir'))) {
    hardBlockers.push('US entity required (federal SBIR)');
  }
  if (fp.eligibility.euEntityPreferred && opportunity.funder?.toLowerCase().includes('ngi')) {
    hardBlockers.push('EU entity required (NGI Zero)');
  }
  
  return { pass: hardBlockers.length === 0, blockers: hardBlockers };
}

const PROGRESS_ORDER = ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'];

function formatFitDimensions(fd) {
  if (!fd) return '  (no fit dimensions recorded)';
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  const labels = { technicalAlignment: 'Technical', missionAlignment: 'Mission', communityFit: 'Community', timelineFeasibility: 'Timeline', resourceMatch: 'Resource', differentiation: 'Different.' };
  let out = '';
  for (const dim of dims) {
    const val = fd[dim];
    if (val === null || val === undefined) continue;
    const pct = Math.round(val * 100);
    const bar = '█'.repeat(Math.round(val * 10)) + '░'.repeat(10 - Math.round(val * 10));
    out += `  ${labels[dim].padEnd(12)} ${pct.toString().padStart(3)}% ${bar}\n`;
  }
  return out || '  (no fit dimensions recorded)';
}

function sortEdges(edges, opportunities) {
  // Sort by: eligibility (no blockers first), progress (further along first), deadline (sooner first), gap count (fewer first), blocking risks
  return edges.sort((a, b) => {
    const oppA = opportunities[a.opportunity];
    const oppB = opportunities[b.opportunity];
    const eligA = checkEligibility(oppA);
    const eligB = checkEligibility(oppB);
    
    if (eligA.pass !== eligB.pass) return eligA.pass ? -1 : 1;
    
    const progA = PROGRESS_ORDER.indexOf(a.progress || 'discovered');
    const progB = PROGRESS_ORDER.indexOf(b.progress || 'discovered');
    if (progA !== progB) return progB - progA; // further along first
    
    const daysA = daysUntil(oppA?.deadline);
    const daysB = daysUntil(oppB?.deadline);
    if (daysA !== null && daysB !== null && daysA !== daysB) return daysA - daysB; // sooner first
    
    const gapsA = a.gaps?.length || 0;
    const gapsB = b.gaps?.length || 0;
    if (gapsA !== gapsB) return gapsA - gapsB; // fewer gaps first
    
    const risksA = a.riskAssessment?.filter(r => r.impact === 'blocking').length || 0;
    const risksB = b.riskAssessment?.filter(r => r.impact === 'blocking').length || 0;
    if (risksA !== risksB) return risksA - risksB; // fewer blocking risks first
    
    return 0;
  });
}

function matchProject(projectId, options) {
  const { projects, opportunities, edges } = loadAll();
  const project = projects[projectId];
  if (!project) {
    console.error(`Project "${projectId}" not found`);
    process.exit(1);
  }
  
  const projectEdges = edges.filter(e => e.project === projectId);
  const results = [];
  
  for (const edge of projectEdges) {
    const opp = opportunities[edge.opportunity];
    if (!opp) continue;
    
    const eligibility = checkEligibility(opp);
    const days = daysUntil(opp.deadline);
    const deadlineStr = days !== null ? `${days}d` : 'rolling';
    const urgency = days !== null && days <= 30 ? ' 🔴' : days !== null && days <= 60 ? ' 🟡' : '';
    
    results.push({ edge, opportunity: opp, eligibility, days, deadlineStr, urgency });
  }
  
  sortEdges(results.map(r => r.edge), opportunities);
  // Re-map sorted edges to results
  const sortedResults = results.sort((a, b) => {
    const idxA = results.findIndex(r => r.edge.id === a.edge.id);
    const idxB = results.findIndex(r => r.edge.id === b.edge.id);
    return idxA - idxB;
  });
  
  const top = options.top ? sortedResults.slice(0, options.top) : sortedResults;
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`OPPORTUNITY FIT FOR: ${project.name} (${projectId})`);
  console.log(`═══════════════════════════════════════════\n`);
  
  for (const r of top) {
    console.log(`${r.opportunity.name} [${r.opportunity.status}]`);
    console.log(`  Funder: ${r.opportunity.funder} | Deadline: ${r.deadlineStr}${r.urgency} | Amount: ${r.opportunity.currency}${r.opportunity.amount?.toLocaleString()}`);
    console.log(`  Edge: ${r.edge.id} | Progress: ${r.edge.progress}`);
    
    if (!r.eligibility.pass) {
      console.log(`  🔴 Eligibility blockers: ${r.eligibility.blockers.join(', ')}`);
    } else {
      console.log(`  🟢 Eligibility: No blockers`);
    }
    
    if (r.edge.fitDimensions) {
      console.log(`  Fit dimensions:`);
      console.log(formatFitDimensions(r.edge.fitDimensions));
    }
    
    if (r.edge.gaps?.length) console.log(`  Gaps: ${r.edge.gaps.length}`);
    if (r.edge.conditions?.length) console.log(`  Conditions: ${r.edge.conditions.length}`);
    const blockingRisks = r.edge.riskAssessment?.filter((rk) => rk.impact === 'blocking').length || 0;
    if (blockingRisks) console.log(`  🔴 Blocking risks: ${blockingRisks}`);
    console.log('');
  }
}

function matchOpportunity(opportunityId, options) {
  const { projects, opportunities, edges } = loadAll();
  const opportunity = opportunities[opportunityId];
  if (!opportunity) {
    console.error(`Opportunity "${opportunityId}" not found`);
    process.exit(1);
  }
  
  const oppEdges = edges.filter(e => e.opportunity === opportunityId);
  const results = [];
  
  for (const edge of oppEdges) {
    const proj = projects[edge.project];
    if (!proj) continue;
    
    const eligibility = checkEligibility(opportunity);
    results.push({ edge, project: proj, eligibility });
  }
  
  sortEdges(results.map(r => r.edge), opportunities);
  const sortedResults = results.sort((a, b) => {
    const idxA = results.findIndex(r => r.edge.id === a.edge.id);
    const idxB = results.findIndex(r => r.edge.id === b.edge.id);
    return idxA - idxB;
  });
  
  const top = options.top ? sortedResults.slice(0, options.top) : sortedResults;
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`PROJECT FIT FOR: ${opportunity.name} (${opportunityId})`);
  console.log(`═══════════════════════════════════════════\n`);
  
  for (const r of top) {
    console.log(`${r.project.name} (${r.edge.project})`);
    console.log(`  Maturity: ${r.project.maturity} | Progress: ${r.edge.progress}`);
    
    if (!r.eligibility.pass) {
      console.log(`  🔴 Eligibility blockers: ${r.eligibility.blockers.join(', ')}`);
    } else {
      console.log(`  🟢 Eligibility: No blockers`);
    }
    
    if (r.edge.fitDimensions) {
      console.log(`  Fit dimensions:`);
      console.log(formatFitDimensions(r.edge.fitDimensions));
    }
    
    if (r.edge.gaps?.length) console.log(`  Gaps: ${r.edge.gaps.length}`);
    if (r.edge.conditions?.length) console.log(`  Conditions: ${r.edge.conditions.length}`);
    const blockingRisks = r.edge.riskAssessment?.filter((rk) => rk.impact === 'blocking').length || 0;
    if (blockingRisks) console.log(`  🔴 Blocking risks: ${blockingRisks}`);
    console.log('');
  }
}

function matchAll(options) {
  const { projects, opportunities, edges } = loadAll();
  const results = [];
  
  for (const edge of edges) {
    const proj = projects[edge.project];
    const opp = opportunities[edge.opportunity];
    if (!proj || !opp) continue;
    
    const eligibility = checkEligibility(opp);
    const days = daysUntil(opp.deadline);
    results.push({ edge, project: proj, opportunity: opp, eligibility, days });
  }
  
  sortEdges(results.map(r => r.edge), opportunities);
  const sortedResults = results.sort((a, b) => {
    const idxA = results.findIndex(r => r.edge.id === a.edge.id);
    const idxB = results.findIndex(r => r.edge.id === b.edge.id);
    return idxA - idxB;
  });
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`ALL FIT ASSESSMENTS`);
  console.log(`═══════════════════════════════════════════\n`);
  
  for (const r of sortedResults) {
    const deadlineStr = r.days !== null ? `${r.days}d` : 'rolling';
    const elig = r.eligibility.pass ? '🟢' : '🔴';
    console.log(`${elig} ${r.project.name} → ${r.opportunity.name}`);
    console.log(`  Progress: ${r.edge.progress} | Deadline: ${deadlineStr}`);
    if (r.edge.fitDimensions) console.log(formatFitDimensions(r.edge.fitDimensions));
  }
}

const args = process.argv.slice(2);
const project = args.find(a => a.startsWith('--project='))?.split('=')[1];
const opportunity = args.find(a => a.startsWith('--opportunity='))?.split('=')[1];
const top = parseInt(args.find(a => a.startsWith('--top='))?.split('=')[1] || '10');
const all = args.includes('--all');

if (project) {
  matchProject(project, { top });
} else if (opportunity) {
  matchOpportunity(opportunity, { top });
} else if (all) {
  matchAll({});
} else {
  console.error(`Usage:`);
  console.error(`  match --project <id> [--top N]`);
  console.error(`  match --opportunity <id> [--top N]`);
  console.error(`  match --all`);
  process.exit(1);
}