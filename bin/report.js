#!/usr/bin/env node
/**
 * report.js — Generate portfolio reports
 * 
 * Usage:
 *   node bin/report.js              # default summary
 *   node bin/report.js --by-project # group edges by project
 *   node bin/report.js --by-opp     # group edges by opportunity
 *   node bin/report.js --pipeline   # show progress pipeline
 *   node bin/report.js --heatmap    # progress matrix (project × opportunity)
 *   node bin/report.js --deadlines  # upcoming deadlines
 *   node bin/report.js --stale      # edges stale in drafting
 *   node bin/report.js --json       # machine-readable output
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

function loadAll(includeArchived = false) {
  const projects = {};
  const opportunities = {};
  const edges = [];

  if (fs.existsSync(PROJECTS_DIR)) {
    for (const d of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true }).filter(d => d.isDirectory())) {
      const data = readJson(path.join(PROJECTS_DIR, d.name, 'data.json'));
      if (data && (includeArchived || data.maturity !== 'archived')) projects[data.id] = data;
    }
  }

  if (fs.existsSync(OPPORTUNITIES_DIR)) {
    for (const d of fs.readdirSync(OPPORTUNITIES_DIR, { withFileTypes: true }).filter(d => d.isDirectory())) {
      const data = readJson(path.join(OPPORTUNITIES_DIR, d.name, 'data.json'));
      if (data) opportunities[data.id] = data;
    }
  }

  if (fs.existsSync(EDGES_DIR)) {
    for (const d of fs.readdirSync(EDGES_DIR, { withFileTypes: true }).filter(d => d.isDirectory())) {
      const data = readJson(path.join(EDGES_DIR, d.name, 'data.json'));
      if (data) edges.push(data);
    }
  }

  return { projects, opportunities, edges };
}

function formatDate(d) {
  if (!d) return '—';
  const date = new Date(d + 'T00:00:00');
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function daysUntil(deadline) {
  if (!deadline || deadline === 'rolling') return null;
  const diff = new Date(deadline + 'T00:00:00') - new Date();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

function progressIcon(p) {
  const icons = {
    discovered: '○',
    drafting: '✎',
    submitted: '⬆',
    awaiting: '⏳',
    awarded: '★',
    rejected: '✗',
    active: '●',
    completed: '✓'
  };
  return icons[p] || '?';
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

const PROGRESS_ORDER = ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'];

const args = process.argv.slice(2);
const mode = args.find(a => a.startsWith('--'))?.slice(2) || 'summary';
const asJson = args.includes('--json');
const includeArchived = args.includes('--include-archived');

const { projects, opportunities, edges } = loadAll(includeArchived);

// Filter edges to only include those with non-archived projects (unless --include-archived)
const filteredEdges = includeArchived ? edges : edges.filter(e => projects[e.project]);

if (asJson) {
  console.log(JSON.stringify({ projects, opportunities, edges }, null, 2));
  process.exit(0);
}

switch (mode) {
  case 'summary': {
    console.log('═══════════════════════════════════════════');
    console.log('           PORTFOLIO SUMMARY');
    console.log('═══════════════════════════════════════════\n');
    console.log(`Projects:      ${Object.keys(projects).length}`);
    console.log(`Opportunities: ${Object.keys(opportunities).length}`);
    console.log(`Edges:         ${filteredEdges.length}\n`);

    const byProgress = {};
    for (const e of filteredEdges) byProgress[e.progress || 'discovered'] = (byProgress[e.progress || 'discovered'] || 0) + 1;
    console.log('Progress distribution:');
    for (const [p, c] of Object.entries(byProgress).sort((a, b) => PROGRESS_ORDER.indexOf(a[0]) - PROGRESS_ORDER.indexOf(b[0]))) {
      console.log(`  ${progressIcon(p)} ${p.padEnd(12)} ${c}`);
    }

    // Blocking risks
    const blocked = filteredEdges.filter(e => e.riskAssessment?.some(r => r.impact === 'blocking')).length;
    const eligible = filteredEdges.filter(e => {
      const opp = opportunities[e.opportunity];
      if (!opp?.funderProfile?.eligibility) return true;
      const elig = opp.funderProfile.eligibility;
      if (elig.entityRequired && (opp.funder?.toLowerCase().includes('nsf') || opp.funder?.toLowerCase().includes('doe') || opp.funder?.toLowerCase().includes('sbir'))) return false;
      if (elig.euEntityPreferred && opp.funder?.toLowerCase().includes('ngi')) return false;
      return true;
    }).length;
    console.log(`\nEligibility: ${eligible}/${filteredEdges.length} no hard blockers`);
    console.log(`Blocking risks: ${blocked} edges`);
    break;
  }

  case 'by-project': {
    console.log('═══════════════════════════════════════════');
    console.log('           EDGES BY PROJECT');
    console.log('═══════════════════════════════════════════\n');
    const byProject = {};
    for (const e of filteredEdges) {
      (byProject[e.project] ||= []).push(e);
    }
    for (const [projId, projEdges] of Object.entries(byProject).sort()) {
      const proj = projects[projId];
      console.log(`\n${proj?.name || projId} (${proj?.maturity || '?'})`);
      for (const e of projEdges.sort((a, b) => {
        const oppA = opportunities[a.opportunity];
        const oppB = opportunities[b.opportunity];
        const daysA = daysUntil(oppA?.deadline);
        const daysB = daysUntil(oppB?.deadline);
        if (daysA !== null && daysB !== null) return daysA - daysB;
        return PROGRESS_ORDER.indexOf(b.progress || 'discovered') - PROGRESS_ORDER.indexOf(a.progress || 'discovered');
      })) {
        const opp = opportunities[e.opportunity];
        const days = daysUntil(opp?.deadline);
        const deadlineStr = days !== null ? ` (${days > 0 ? days + 'd' : days === 0 ? 'TODAY' : 'OVERDUE'})` : '';
        const blocked = e.riskAssessment?.some(r => r.impact === 'blocking') ? ' 🔴' : '';
        console.log(`  ${progressIcon(e.progress)} ${opp?.name || e.opportunity}${deadlineStr}${blocked}`);
        if (e.justification) console.log(`    "${e.justification.substring(0, 100)}..."`);
      }
    }
    const orphans = Object.keys(projects).filter(p => !byProject[p]);
    if (orphans.length) {
      console.log('\n⚠ Orphaned projects (no edges):');
      for (const p of orphans) console.log(`  ${projects[p].name} (${p})`);
    }
    break;
  }

  case 'by-opp': {
    console.log('══════════════════════════════════════════');
    console.log('         EDGES BY OPPORTUNITY');
    console.log('══════════════════════════════════════════\n');
    const byOpp = {};
    for (const e of filteredEdges) {
      (byOpp[e.opportunity] ||= []).push(e);
    }
    for (const [oppId, oppEdges] of Object.entries(byOpp).sort()) {
      const opp = opportunities[oppId];
      const days = daysUntil(opp?.deadline);
      const deadlineStr = days !== null ? ` — ${days > 0 ? days + ' days' : days === 0 ? 'TODAY' : Math.abs(days) + ' days OVERDUE'}` : '';
      console.log(`\n${opp?.name || oppId} [${opp?.status || '?'}]${deadlineStr}`);
      console.log(`  Funder: ${opp?.funder || '?'}  Amount: ${opp?.currency || ''}${opp?.amount?.toLocaleString() || '?'}`);
      for (const e of oppEdges.sort((a, b) => PROGRESS_ORDER.indexOf(b.progress || 'discovered') - PROGRESS_ORDER.indexOf(a.progress || 'discovered'))) {
        const proj = projects[e.project];
        const blocked = e.riskAssessment?.some(r => r.impact === 'blocking') ? ' 🔴' : '';
        console.log(`  ${progressIcon(e.progress)} ${proj?.name || e.project}${blocked}`);
        if (e.justification) console.log(`    "${e.justification.substring(0, 100)}..."`);
      }
    }
    const orphans = Object.keys(opportunities).filter(o => !byOpp[o]);
    if (orphans.length) {
      console.log('\n⚠ Orphaned opportunities (no edges):');
      for (const o of orphans) console.log(`  ${opportunities[o].name} (${o})`);
    }
    break;
  }

  case 'pipeline': {
    console.log('══════════════════════════════════════════');
    console.log('           APPLICATION PIPELINE');
    console.log('══════════════════════════════════════════\n');
    for (const stage of PROGRESS_ORDER) {
      const stageEdges = filteredEdges.filter(e => (e.progress || 'discovered') === stage);
      if (stageEdges.length === 0) continue;
      console.log(`${progressIcon(stage)} ${stage.toUpperCase()} (${stageEdges.length})`);
      for (const e of stageEdges.sort((a, b) => {
        const oppA = opportunities[a.opportunity];
        const oppB = opportunities[b.opportunity];
        const daysA = daysUntil(oppA?.deadline);
        const daysB = daysUntil(oppB?.deadline);
        if (daysA !== null && daysB !== null) return daysA - daysB;
        return 0;
      })) {
        const proj = projects[e.project];
        const opp = opportunities[e.opportunity];
        const days = daysUntil(opp?.deadline);
        const deadlineStr = days !== null && days <= 14 ? ` ⚠ ${days}d` : '';
        const blocked = e.riskAssessment?.some(r => r.impact === 'blocking') ? ' 🔴' : '';
        console.log(`  ${proj?.name || e.project} → ${opp?.name || e.opportunity}${deadlineStr}${blocked}`);
      }
      console.log('');
    }
    break;
  }

  case 'heatmap': {
    console.log('══════════════════════════════════════════');
    console.log('         PROGRESS HEATMAP (project × opportunity)');
    console.log('══════════════════════════════════════════\n');
    const projIds = Object.keys(projects).sort();
    const oppIds = Object.keys(opportunities).sort();
    
    // Header
    console.log(''.padEnd(25) + oppIds.map(o => (opportunities[o]?.name || o).substring(0, 12).padEnd(14)).join(' '));
    console.log(''.padEnd(25) + oppIds.map(() => '──────────────').join(' '));
    
    for (const pid of projIds) {
      const proj = projects[pid];
      const name = (proj?.name || pid).substring(0, 24).padEnd(25);
      const row = oppIds.map(oid => {
        const edge = filteredEdges.find(e => e.project === pid && e.opportunity === oid);
        if (!edge) return '   ·   '.padEnd(14);
        const prog = edge.progress || 'discovered';
        const idx = PROGRESS_ORDER.indexOf(prog);
        const icons = ['○', '✎', '⬆', '⏳', '★', '✗', '●', '✓'];
        return `${icons[idx] || '?'} ${prog.padEnd(11)}`.padEnd(14);
      }).join(' ');
      console.log(name + row);
    }
    break;
  }

  case 'deadlines': {
    console.log('══════════════════════════════════════════');
    console.log('         UPCOMING DEADLINES');
    console.log('══════════════════════════════════════════\n');
    const withDeadlines = Object.entries(opportunities)
      .filter(([_, o]) => o.deadline && o.deadline !== 'rolling')
      .map(([id, o]) => ({ id, ...o, days: daysUntil(o.deadline) }))
      .sort((a, b) => a.days - b.days);
    
    for (const o of withDeadlines) {
      const activeEdges = filteredEdges.filter(e => e.opportunity === o.id && !['awarded', 'rejected'].includes(e.progress || 'discovered'));
      const urgent = o.days <= 14 ? ' 🔴 URGENT' : o.days <= 30 ? ' 🟡 SOON' : '';
      console.log(`${o.name} [${o.status}]`);
      console.log(`  Deadline: ${formatDate(o.deadline)} (${o.days} days)${urgent}`);
      console.log(`  Funder: ${o.funder}  |  ${o.currency}${o.amount.toLocaleString()}`);
      console.log(`  Active edges: ${activeEdges.length}`);
      for (const e of activeEdges) {
        const proj = projects[e.project];
        const blocked = e.riskAssessment?.some(r => r.impact === 'blocking') ? ' 🔴' : '';
        const fit = computeFitStrength(e.fitAnalysis);
        console.log(`    ${progressIcon(e.progress)} ${proj?.name || e.project} (${fit})${blocked}`);
      }
      console.log('');
    }
    const rolling = Object.entries(opportunities).filter(([_, o]) => !o.deadline || o.deadline === 'rolling');
    if (rolling.length) {
      console.log('Rolling / No deadline:');
      for (const [id, o] of rolling) {
        const activeEdges = filteredEdges.filter(e => e.opportunity === id && !['awarded', 'rejected'].includes(e.progress || 'discovered'));
        for (const e of activeEdges) {
          const proj = projects[e.project];
          const fit = computeFitStrength(e.fitAnalysis);
          console.log(`    ${progressIcon(e.progress)} ${proj?.name || e.project} (${fit})`);
        }
      }
    }
    break;
  }

  case 'stale': {
    const thresholdDays = parseInt(args.find(a => a.startsWith('--days='))?.split('=')[1] || '21');
    const now = Date.now();
    const cutoff = now - thresholdDays * 86400000;
    
    console.log('══════════════════════════════════════════');
    console.log(`      STALE EDGES (>${thresholdDays} days in drafting)`);
    console.log('══════════════════════════════════════════\n');
    
    const stale = filteredEdges.filter(e => {
      if ((e.progress || 'discovered') !== 'drafting') return false;
      const updated = new Date(e.updated + 'T00:00:00').getTime();
      return updated < cutoff;
    });
    
    if (stale.length === 0) {
      console.log('No stale edges found. ✓');
      break;
    }
    
    for (const e of stale.sort((a, b) => new Date(a.updated) - new Date(b.updated))) {
      const proj = projects[e.project];
      const opp = opportunities[e.opportunity];
      const daysStale = Math.floor((now - new Date(e.updated + 'T00:00:00').getTime()) / 86400000);
      console.log(`${proj?.name || e.project} → ${opp?.name || e.opportunity}`);
      console.log(`  Progress: ${e.progress}  |  Last updated: ${formatDate(e.updated)} (${daysStale} days ago)`);
      if (e.justification) console.log(`  ${e.justification.substring(0, 120)}...`);
      console.log('');
    }
    break;
  }

  default:
    console.error(`Unknown mode: ${mode}`);
    console.error('Modes: summary, by-project, by-opp, pipeline, heatmap, deadlines, stale');
    process.exit(1);
}