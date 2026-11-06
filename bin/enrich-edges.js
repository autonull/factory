#!/usr/bin/env node
/**
 * enrich-edges.js — Continuous enrichment of project_opportunity edges with schema v2 fields
 * 
 * Runs on every edge update. Recomputes:
 * - fitDimensions from strength + justification keywords
 * - milestones from workPackages
 * - submissionHistory from progress changes (appends if changed)
 * - workPackages with status/dependencies/order
 * 
 * Usage:
 *   node bin/enrich-edges.js           # enrich all edges
 *   node bin/enrich-edges.js <edge-id> # enrich single edge
 */

const fs = require('fs');
const path = require('path');

const EDGES_DIR = path.join(__dirname, '..', 'project_opportunity');
const FIT_DIMENSIONS = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];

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
  
  const [project, opportunity] = edgeDir.split('--');
  const strength = edge.strength;
  const justification = edge.justification || '';
  const oldProgress = edge._lastEnrichedProgress;
  
  // Compute fitDimensions from current strength + justification
  const fitDimensions = computeFitDimensions(strength, justification, project, opportunity);
  
  // Build milestones from workPackages
  const milestones = buildMilestones(edge.workPackages);
  
  // Update submissionHistory if progress changed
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
  
  // Enrich workPackages with status/dependencies/order
  const workPackages = enrichWorkPackages(edge.workPackages);
  
  // Update edge
  edge.fitDimensions = fitDimensions;
  edge.milestones = milestones;
  edge.submissionHistory = submissionHistory;
  edge.workPackages = workPackages;
  edge._lastEnrichedProgress = currentProgress;
  edge.updated = new Date().toISOString().split('T')[0];
  
  writeJSON(filepath, edge);
}

function computeFitDimensions(strength, justification, project, opportunity) {
  // Base scores from strength
  const base = strength;
  
  // Adjust based on keywords in justification
  let technicalAlignment = base;
  let missionAlignment = base;
  let communityFit = base * 0.8;
  let timelineFeasibility = base * 0.9;
  let resourceMatch = base * 0.85;
  let differentiation = base;
  
  const lower = justification.toLowerCase();
  
  if (lower.includes('epistemic firewall') || lower.includes('verification') || lower.includes('provable')) {
    technicalAlignment = Math.min(1.0, technicalAlignment + 0.1);
    differentiation = Math.min(1.0, differentiation + 0.1);
  }
  if (lower.includes('local-first') || lower.includes('privacy') || lower.includes('decentralized')) {
    missionAlignment = Math.min(1.0, missionAlignment + 0.1);
  }
  if (lower.includes('community') || lower.includes('ecosystem') || lower.includes('interop')) {
    communityFit = Math.min(1.0, communityFit + 0.1);
  }
  if (lower.includes('single-maintainer') || lower.includes('bus factor')) {
    resourceMatch = Math.max(0.3, resourceMatch - 0.15);
  }
  if (lower.includes('prototype') || lower.includes('alpha') || lower.includes('not yet')) {
    timelineFeasibility = Math.max(0.4, timelineFeasibility - 0.15);
  }
  if (lower.includes('measured') || lower.includes('published') || lower.includes('demonstrated')) {
    technicalAlignment = Math.min(1.0, technicalAlignment + 0.05);
  }
  
  return {
    technicalAlignment: Number(technicalAlignment.toFixed(2)),
    missionAlignment: Number(missionAlignment.toFixed(2)),
    communityFit: Number(communityFit.toFixed(2)),
    timelineFeasibility: Number(timelineFeasibility.toFixed(2)),
    resourceMatch: Number(resourceMatch.toFixed(2)),
    differentiation: Number(differentiation.toFixed(2))
  };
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
console.log(`Found ${edgeDirs.length} edge(s) to enrich`);

edgeDirs.forEach(enrichEdge);
console.log('Done!');