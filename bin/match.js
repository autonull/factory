#!/usr/bin/env node
/**
 * match.js — Automated opportunity ranking using fitDimensions × funder reviewCriteria
 * 
 * Usage:
 *   node bin/match.js --project <project-id> [--top N] [--explain]
 *   node bin/match.js --opportunity <opportunity-id> [--top N] [--explain]
 *   node bin/match.js --all [--threshold 0.5]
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

function checkEligibility(project, opportunity) {
  const fp = opportunity.funderProfile;
  if (!fp?.eligibility) return { pass: true, reason: 'No eligibility criteria' };
  
  // Only flag hard blockers (entity required for federal grants)
  const hardBlockers = [];
  if (fp.eligibility.entityRequired && (opportunity.funder?.toLowerCase().includes('nsf') || opportunity.funder?.toLowerCase().includes('doe') || opportunity.funder?.toLowerCase().includes('sbir'))) {
    hardBlockers.push('US entity required for federal SBIR');
  }
  if (fp.eligibility.euEntityPreferred && opportunity.funder?.toLowerCase().includes('ngi')) {
    hardBlockers.push('EU entity required for NGI Zero');
  }
  
  return { pass: hardBlockers.length === 0, reason: hardBlockers.join('; ') || 'Eligible' };
}

function estimatePrepDays(edge, opportunity) {
  // Prep time for SUBMISSION (not full project) - typically 1-2 months
  const firstWPMonths = edge.workPackages?.[0]?.durationMonths || 1;
  // Submission prep ~ 1.5 months regardless of total project length
  return Math.max(30, firstWPMonths * 20);
}

function computeFitScore(edge, opportunity) {
  const fd = edge.fitDimensions;
  const fp = opportunity.funderProfile;
  
  if (!fd || !fp?.reviewCriteria) {
    return { score: edge.strength, breakdown: {} };
  }
  
  // Map fitDimensions to reviewCriteria (heuristic mapping)
  const dimensionMap = {
    'technicalAlignment': ['Technical merit', 'Technical', 'Technical excellence', 'Innovation'],
    'missionAlignment': ['Mission', 'Strategic', 'Alignment', 'Priorities', 'Impact'],
    'communityFit': ['Community', 'Adoption', 'Ecosystem', 'Collaboration'],
    'timelineFeasibility': ['Feasibility', 'Timeline', 'Schedule', 'Risk'],
    'resourceMatch': ['Team', 'Capability', 'Resources', 'Personnel'],
    'differentiation': ['Innovation', 'Novelty', 'Differentiation', 'Uniqueness']
  };
  
  let weightedSum = 0;
  let totalWeight = 0;
  const breakdown = {};
  
  for (const rc of fp.reviewCriteria) {
    const criterion = rc.criterion;
    const weight = rc.weight || 0;
    
    // Find matching fit dimension
    let bestDim = null;
    let bestScore = 0;
    
    for (const [dim, keywords] of Object.entries(dimensionMap)) {
      if (keywords.some(k => criterion.toLowerCase().includes(k.toLowerCase()))) {
        if (fd[dim] !== null && fd[dim] > bestScore) {
          bestScore = fd[dim];
          bestDim = dim;
        }
      }
    }
    
    // Fallback: use average of all dimensions
    const dimValues = Object.values(fd).filter(v => v !== null);
    const fallbackScore = dimValues.length > 0 ? dimValues.reduce((a, b) => a + b, 0) / dimValues.length : edge.strength;
    const score = bestScore > 0 ? bestScore : fallbackScore;
    
    weightedSum += score * weight;
    totalWeight += weight;
    breakdown[criterion] = { score: Number(score.toFixed(2)), weight, dimension: bestDim || 'average' };
  }
  
  const baseScore = totalWeight > 0 ? weightedSum / totalWeight : edge.strength;
  
  // Apply eligibility
  const eligibility = checkEligibility(
    { entity: false, euEntity: false, type: 'org', license: 'MIT' }, // would come from project data
    opportunity
  );
  
  // Apply timeline feasibility
  const days = daysUntil(opportunity.deadline);
  const prepDays = estimatePrepDays(edge, opportunity);
  let timelineFactor = 1.0;
  if (days !== null && days > 0) {
    timelineFactor = Math.min(1.0, days / prepDays);
  }
  
  const finalScore = baseScore * (eligibility.pass ? 1.0 : 0.1) * timelineFactor;
  
  return { 
    score: Number(finalScore.toFixed(3)), 
    baseScore: Number(baseScore.toFixed(3)),
    eligibility,
    timelineFactor: Number(timelineFactor.toFixed(2)),
    breakdown 
  };
}

function formatScore(score) {
  const pct = (score * 100).toFixed(1).padStart(6);
  const bar = '█'.repeat(Math.round(score * 10)) + '░'.repeat(10 - Math.round(score * 10));
  return `${pct}% ${bar}`;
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
    
    const match = computeFitScore(edge, opp);
    results.push({ edge, opportunity: opp, match });
  }
  
  results.sort((a, b) => b.match.score - a.match.score);
  
  const top = options.top ? results.slice(0, options.top) : results;
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`OPPORTUNITY MATCHES FOR: ${project.name} (${projectId})`);
  console.log(`═══════════════════════════════════════════\n`);
  
  for (const r of top) {
    const days = daysUntil(r.opportunity.deadline);
    const deadlineStr = days !== null ? `${days}d` : 'rolling';
    const urgency = days !== null && days <= 30 ? ' 🔴' : days !== null && days <= 60 ? ' 🟡' : '';
    
    console.log(`${r.opportunity.name} [${r.opportunity.status}]`);
    console.log(`  Funder: ${r.opportunity.funder} | Deadline: ${deadlineStr}${urgency} | Amount: ${r.opportunity.currency}${r.opportunity.amount?.toLocaleString()}`);
    console.log(`  Edge: ${r.edge.id} | Strength: ${(r.edge.strength*100).toFixed(0)}% | Progress: ${r.edge.progress}`);
    console.log(`  Match Score: ${formatScore(r.match.score)} (base: ${(r.match.baseScore*100).toFixed(1)}%)`);
    
    if (!r.match.eligibility.pass) {
      console.log(`  ⚠ Eligibility: ${r.match.eligibility.reason}`);
    }
    if (r.match.timelineFactor < 0.8) {
      console.log(`  ⚠ Timeline tight: ${(r.match.timelineFactor*100).toFixed(0)}% feasibility`);
    }
    
    if (options.explain) {
      console.log(`  Breakdown:`);
      for (const [criterion, b] of Object.entries(r.match.breakdown)) {
        const dim = b.dimension ? ` [${b.dimension}]` : '';
        console.log(`    ${criterion}: ${(b.score*100).toFixed(0)}% (w=${b.weight})${dim}`);
      }
    }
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
    
    const match = computeFitScore(edge, opportunity);
    results.push({ edge, project: proj, match });
  }
  
  results.sort((a, b) => b.match.score - a.match.score);
  
  const top = options.top ? results.slice(0, options.top) : results;
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`PROJECT MATCHES FOR: ${opportunity.name} (${opportunityId})`);
  console.log(`═══════════════════════════════════════════\n`);
  
  for (const r of top) {
    console.log(`${r.project.name} (${r.edge.project})`);
    console.log(`  Maturity: ${r.project.maturity} | Strength: ${(r.edge.strength*100).toFixed(0)}% | Progress: ${r.edge.progress}`);
    console.log(`  Match Score: ${formatScore(r.match.score)} (base: ${(r.match.baseScore*100).toFixed(1)}%)`);
    
    if (!r.match.eligibility.pass) {
      console.log(`  ⚠ Eligibility: ${r.match.eligibility.reason}`);
    }
    if (r.match.timelineFactor < 0.8) {
      console.log(`  ⚠ Timeline tight: ${(r.match.timelineFactor*100).toFixed(0)}% feasibility`);
    }
    
    if (options.explain) {
      console.log(`  Breakdown:`);
      for (const [criterion, b] of Object.entries(r.match.breakdown)) {
        const dim = b.dimension ? ` [${b.dimension}]` : '';
        console.log(`    ${criterion}: ${(b.score*100).toFixed(0)}% (w=${b.weight})${dim}`);
      }
    }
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
    
    const match = computeFitScore(edge, opp);
    if (match.score >= (options.threshold || 0)) {
      results.push({ edge, project: proj, opportunity: opp, match });
    }
  }
  
  results.sort((a, b) => b.match.score - a.match.score);
  
  console.log(`═══════════════════════════════════════════`);
  console.log(`ALL MATCHES (threshold: ${options.threshold || 0})`);
  console.log(`═══════════════════════════════════════════\n`);
  
  for (const r of results) {
    const days = daysUntil(r.opportunity.deadline);
    const deadlineStr = days !== null ? `${days}d` : 'rolling';
    console.log(`${r.project.name} → ${r.opportunity.name}`);
    console.log(`  Match: ${formatScore(r.match.score)} | Strength: ${(r.edge.strength*100).toFixed(0)}% | Progress: ${r.edge.progress} | Deadline: ${deadlineStr}`);
  }
}

const args = process.argv.slice(2);
const project = args.find(a => a.startsWith('--project='))?.split('=')[1];
const opportunity = args.find(a => a.startsWith('--opportunity='))?.split('=')[1];
const top = parseInt(args.find(a => a.startsWith('--top='))?.split('=')[1] || '10');
const explain = args.includes('--explain');
const threshold = parseFloat(args.find(a => a.startsWith('--threshold='))?.split('=')[1] || '0');
const all = args.includes('--all');

if (project) {
  matchProject(project, { top, explain });
} else if (opportunity) {
  matchOpportunity(opportunity, { top, explain });
} else if (all) {
  matchAll({ threshold });
} else {
  console.error(`Usage:`);
  console.error(`  match --project <id> [--top N] [--explain]`);
  console.error(`  match --opportunity <id> [--top N] [--explain]`);
  console.error(`  match --all [--threshold 0.5]`);
  process.exit(1);
}