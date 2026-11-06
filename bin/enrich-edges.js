#!/usr/bin/env node
/**
 * enrich-edges.js — Grounded enrichment of project_opportunity edges
 * 
 * Only enriches with verifiable, grounded data:
 * - milestones from workPackages (cumulative durations)
 * - submissionHistory from progress changes (audit trail)
 * - workPackages with status/dependencies/order (normalization)
 * 
 * Does NOT compute fitDimensions (heuristic, not grounded)
 * 
 * Usage:
 *   node bin/enrich-edges.js           # enrich all edges
 *   node bin/enrich-edges.js <edge-id> # enrich single edge
 */

const fs = require('fs');
const path = require('path');

const EDGES_DIR = path.join(__dirname, '..', 'project_opportunity');

function readJSON(filepath) {
  return JSON.parse(fs.readFileSync(filepath, 'utf-8'));
}

function writeJSON(filepath, obj) {
  fs.writeFileSync(filepath, JSON.stringify(obj, null, 2) + '\n');
}

function getEdgeDirs(filter = null) {
  const dirs = fs.readdirSync(EDGES_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== '_templates')
    .map(d => d.name);
  if (filter) return dirs.filter(d => d === filter);
  return dirs;
}

function enrichEdge(edgeDir) {
  const filepath = path.join(EDGES_DIR, edgeDir, 'data.json');
  const edge = readJSON(filepath);
  
  console.log(`  Enriching ${edgeDir}...`);
  
  const oldProgress = edge._lastEnrichedProgress;
  
  // Build milestones from workPackages (grounded in workPackage durations)
  const milestones = buildMilestones(edge.workPackages);
  
  // Update submissionHistory if progress changed (audit trail)
  let submissionHistory = edge.submissionHistory || [];
  const currentProgress = edge.progress || 'discovered';
  if (currentProgress !== oldProgress) {
    submissionHistory.push({
      date: new Date().toISOString().split('T')[0],
      from: oldProgress || 'discovered',
      to: currentProgress,
      note: `Progress updated to ${currentProgress}`
    });
  }
  
  // Enrich workPackages with status/dependencies/order (normalization)
  const workPackages = enrichWorkPackages(edge.workPackages);
  
  // Update edge - only grounded fields
  edge.milestones = milestones;
  edge.submissionHistory = submissionHistory;
  edge.workPackages = workPackages;
  edge._lastEnrichedProgress = currentProgress;
  edge.updated = new Date().toISOString().split('T')[0];
  
  // Note: fitDimensions is NOT computed here — it's a human judgment field
  // If absent, it stays absent. If present, it's preserved.
  
  writeJSON(filepath, edge);
}

function buildMilestones(workPackages) {
  if (!workPackages || workPackages.length === 0) return [];
  
  const milestones = [];
  let cumulativeMonths = 0;
  
  workPackages.forEach((wp, i) => {
    cumulativeMonths += wp.durationMonths || 1;
    milestones.push({
      id: `M${i + 1}`,
      name: wp.name,
      description: wp.focus,
      targetDate: addMonths(new Date(), cumulativeMonths).toISOString().split('T')[0],
      status: wp.status || 'pending',
      dependencies: wp.dependencies || [],
      workPackageIndex: i
    });
  });
  
  return milestones;
}

function addMonths(date, months) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

function enrichWorkPackages(workPackages) {
  if (!workPackages) return [];
  
  return workPackages.map((wp, i) => ({
    ...wp,
    status: wp.status || 'pending',
    dependencies: wp.dependencies || [],
    order: i
  }));
}

// Main
const args = process.argv.slice(2);
const filter = args[0] || null;

const edgeDirs = getEdgeDirs(filter);
console.log(`Found ${edgeDirs.length} edge(s) to enrich (grounded fields only)`);

edgeDirs.forEach(enrichEdge);
console.log('Done!');