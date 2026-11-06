#!/usr/bin/env node
// Enrich all project_opportunity edges with schema v2 fields

const fs = require('fs');
const path = require('path');

const EDGES_DIR = '/home/claw/agent/project_opportunity';

function readJSON(filepath) {
  return JSON.parse(fs.readFileSync(filepath, 'utf-8'));
}

function writeJSON(filepath, obj) {
  fs.writeFileSync(filepath, JSON.stringify(obj, null, 2) + '\n');
}

function getEdgeDirs() {
  return fs.readdirSync(EDGES_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== '_templates')
    .map(d => d.name);
}

function enrichEdge(edgeDir) {
  const filepath = path.join(EDGES_DIR, edgeDir, 'data.json');
  const edge = readJSON(filepath);
  
  // Skip if already has fitDimensions (already enriched)
  if (edge.fitDimensions) {
    console.log(`  ${edgeDir}: already enriched, skipping`);
    return;
  }
  
  console.log(`  Enriching ${edgeDir}...`);
  
  // Parse project and opportunity from edge ID
  const [project, opportunity] = edgeDir.split('--');
  
  // Build fitDimensions based on strength and justification
  const strength = edge.strength;
  const justification = edge.justification || '';
  
  // Heuristic fitDimensions based on strength and keywords
  const fitDimensions = computeFitDimensions(strength, justification, project, opportunity);
  
  // Build milestones based on workPackages
  const milestones = buildMilestones(edge.workPackages);
  
  // Initialize submissionHistory
  const submissionHistory = buildSubmissionHistory(edge.progress, edge.updated);
  
  // Add status and dependencies to workPackages
  const workPackages = enrichWorkPackages(edge.workPackages);
  
  // Update edge
  edge.fitDimensions = fitDimensions;
  edge.milestones = milestones;
  edge.submissionHistory = submissionHistory;
  edge.workPackages = workPackages;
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
      status: 'pending',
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

function buildSubmissionHistory(progress, updated) {
  return [
    {
      date: updated || new Date().toISOString().split('T')[0],
      from: 'discovered',
      to: progress,
      note: `Progress updated to ${progress}`
    }
  ];
}

function enrichWorkPackages(workPackages) {
  if (!workPackages) return [];
  
  return workPackages.map((wp, i) => ({
    ...wp,
    status: 'pending',
    dependencies: wp.dependencies || [],
    order: i
  }));
}

// Main
const edgeDirs = getEdgeDirs();
console.log(`Found ${edgeDirs.length} edges to process`);

edgeDirs.forEach(enrichEdge);
console.log('Done!');