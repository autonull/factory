#!/usr/bin/env node
/**
 * verify.js — Validate workspace integrity
 * 
 * Checks:
 * - All entities have required files and valid JSON
 * - IDs match directory names
 * - Enum values are valid
 * - Edge references resolve to existing projects/opportunities
 * - No orphaned entities (optional)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PROJECTS_DIR = path.join(ROOT, 'projects');
const OPPORTUNITIES_DIR = path.join(ROOT, 'opportunities');
const EDGES_DIR = path.join(ROOT, 'project_opportunity');

const VALID_MATURITY = new Set(['active', 'prototype', 'archived']);
const VALID_STATUS = new Set(['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected']);
const VALID_PROGRESS = new Set(['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed']);

const PROJECT_FIELDS = ['id', 'name', 'description', 'maturity', 'tags', 'created', 'updated'];
const OPPORTUNITY_FIELDS = ['id', 'name', 'funder', 'deadline', 'status', 'amount', 'currency', 'url', 'created', 'updated'];
const EDGE_FIELDS = ['id', 'project', 'opportunity', 'strength', 'created', 'updated'];

let errors = 0;
let warnings = 0;

function error(msg) { console.error(`✗ ${msg}`); errors++; }
function warn(msg) { console.warn(`⚠ ${msg}`); warnings++; }
function ok(msg) { console.log(`✓ ${msg}`); }
function info(msg) { console.log(`  ${msg}`); }

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    return { __error: e.message };
  }
}

function validateProject(dirName) {
  const dirPath = path.join(PROJECTS_DIR, dirName);
  const dataPath = path.join(dirPath, 'data.json');
  const readmePath = path.join(dirPath, 'README.md');

  if (!fs.existsSync(dataPath)) return error(`Project ${dirName}: missing data.json`);
  if (!fs.existsSync(readmePath)) return warn(`Project ${dirName}: missing README.md`);

  const data = readJson(dataPath);
  if (data.__error) return error(`Project ${dirName}: invalid JSON - ${data.__error}`);

  for (const field of PROJECT_FIELDS) {
    if (!(field in data)) return error(`Project ${dirName}: missing field "${field}"`);
  }
  if (data.id !== dirName) error(`Project ${dirName}: id mismatch (data.json has "${data.id}")`);
  if (!VALID_MATURITY.has(data.maturity)) error(`Project ${dirName}: invalid maturity "${data.maturity}"`);
  if (!Array.isArray(data.tags)) error(`Project ${dirName}: tags must be array`);
  if (typeof data.description !== 'string') error(`Project ${dirName}: description must be string`);
  return true;
}

function validateOpportunity(dirName) {
  const dirPath = path.join(OPPORTUNITIES_DIR, dirName);
  const dataPath = path.join(dirPath, 'data.json');
  const readmePath = path.join(dirPath, 'README.md');

  if (!fs.existsSync(dataPath)) return error(`Opportunity ${dirName}: missing data.json`);
  if (!fs.existsSync(readmePath)) return warn(`Opportunity ${dirName}: missing README.md`);

  const data = readJson(dataPath);
  if (data.__error) return error(`Opportunity ${dirName}: invalid JSON - ${data.__error}`);

  for (const field of OPPORTUNITY_FIELDS) {
    if (!(field in data)) return error(`Opportunity ${dirName}: missing field "${field}"`);
  }
  if (data.id !== dirName) error(`Opportunity ${dirName}: id mismatch (data.json has "${data.id}")`);
  if (!VALID_STATUS.has(data.status)) error(`Opportunity ${dirName}: invalid status "${data.status}"`);
  if (typeof data.amount !== 'number') error(`Opportunity ${dirName}: amount must be number`);
  if (['projects', 'links', 'linkStrengths', 'linkReasons'].some(f => f in data)) {
    warn(`Opportunity ${dirName}: contains deprecated field(s) — should be in project_opportunity/`);
  }
  return true;
}

function validateEdge(dirName) {
  const dirPath = path.join(EDGES_DIR, dirName);
  const dataPath = path.join(dirPath, 'data.json');
  const readmePath = path.join(dirPath, 'README.md');

  if (!fs.existsSync(dataPath)) return error(`Edge ${dirName}: missing data.json`);
  if (!fs.existsSync(readmePath)) return warn(`Edge ${dirName}: missing README.md`);

  const data = readJson(dataPath);
  if (data.__error) return error(`Edge ${dirName}: invalid JSON - ${data.__error}`);

  for (const field of EDGE_FIELDS) {
    if (!(field in data)) return error(`Edge ${dirName}: missing field "${field}"`);
  }
  if (data.id !== dirName) error(`Edge ${dirName}: id mismatch (data.json has "${data.id}")`);

  const parts = dirName.split('--');
  if (parts.length !== 2) {
    error(`Edge ${dirName}: invalid slug format (expected project--opportunity)`);
  } else if (parts[0] !== data.project || parts[1] !== data.opportunity) {
    error(`Edge ${dirName}: slug parts don't match project/opportunity fields`);
  }

  if (typeof data.strength !== 'number' || data.strength < 0 || data.strength > 1) {
    error(`Edge ${dirName}: strength must be 0-1`);
  }
  if (data.progress && !VALID_PROGRESS.has(data.progress)) {
    error(`Edge ${dirName}: invalid progress "${data.progress}"`);
  }
  return true;
}

function main() {
  console.log('╔═══════════════════════════════════════════╗');
  console.log('║  Workspace Verification                  ║');
  console.log('╚═══════════════════════════════════════════╝\n');

  const projects = fs.existsSync(PROJECTS_DIR) 
    ? fs.readdirSync(PROJECTS_DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
    : [];
  const opportunities = fs.existsSync(OPPORTUNITIES_DIR)
    ? fs.readdirSync(OPPORTUNITIES_DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
    : [];
  const edges = fs.existsSync(EDGES_DIR)
    ? fs.readdirSync(EDGES_DIR, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== '_templates').map(d => d.name)
    : [];

  const projectIds = new Set(projects);
  const opportunityIds = new Set(opportunities);

  console.log(`Projects: ${projects.length}  Opportunities: ${opportunities.length}  Edges: ${edges.length}\n`);

  console.log('── Projects ────────────────────────────────');
  for (const p of projects) validateProject(p);

  console.log('\n── Opportunities ───────────────────────────');
  for (const o of opportunities) validateOpportunity(o);

  console.log('\n── Edges ───────────────────────────────────');
  for (const e of edges) {
    validateEdge(e);
    // Cross-reference validation
    const data = readJson(path.join(EDGES_DIR, e, 'data.json'));
    if (!data.__error) {
      if (!projectIds.has(data.project)) error(`Edge ${e}: references unknown project "${data.project}"`);
      if (!opportunityIds.has(data.opportunity)) error(`Edge ${e}: references unknown opportunity "${data.opportunity}"`);
    }
  }

  // Orphan detection
  console.log('\n── Orphan Check ────────────────────────────');
  const projectsWithEdges = new Set(edges.map(e => e.split('--')[0]));
  const opportunitiesWithEdges = new Set(edges.map(e => e.split('--')[1]));
  for (const p of projects) if (!projectsWithEdges.has(p)) warn(`Project "${p}" has no edges`);
  for (const o of opportunities) if (!opportunitiesWithEdges.has(o)) warn(`Opportunity "${o}" has no edges`);

  console.log('\n═══════════════════════════════════════════');
  if (errors === 0 && warnings === 0) {
    console.log('✓ All checks passed');
    process.exit(0);
  } else {
    console.log(`Results: ${errors} error(s), ${warnings} warning(s)`);
    process.exit(errors > 0 ? 1 : 0);
  }
}

main();