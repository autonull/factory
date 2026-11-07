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
 * - Schema v2 optional fields structure validation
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
const VALID_EVIDENCE_CLASS = new Set(['measured', 'observed', 'hypothesized', 'asserted']);
const VALID_WORKPACKAGE_STATUS = new Set(['pending', 'in-progress', 'review', 'done', 'blocked']);
const FIT_ANALYSIS_DIMS = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];

const PROJECT_FIELDS = ['id', 'name', 'description', 'maturity', 'tags', 'created', 'updated'];
const OPPORTUNITY_FIELDS = ['id', 'name', 'funder', 'deadline', 'status', 'amount', 'currency', 'url', 'created', 'updated'];
const EDGE_FIELDS = ['id', 'project', 'opportunity', 'created', 'updated'];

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

  // Schema v2 optional fields validation
  if (data.schemaVersion !== undefined && data.schemaVersion !== 2) {
    warn(`Project ${dirName}: schemaVersion should be 2 if present`);
  }
  if (data.techStack) validateTechStack(data.techStack, dirName);
  if (data.differentiators) validateDifferentiators(data.differentiators, dirName);
  if (data.scientificProgram) validateScientificProgram(data.scientificProgram, dirName);
  if (data.dependsOn) validateStringArray(data.dependsOn, dirName, 'dependsOn');
  if (data.dependedBy) validateStringArray(data.dependedBy, dirName, 'dependedBy');
  if (data.compatibleWith) validateStringArray(data.compatibleWith, dirName, 'compatibleWith');

  return true;
}

function validateTechStack(techStack, dirName) {
  if (typeof techStack !== 'object') {
    warn(`Project ${dirName}: techStack must be object`);
    return;
  }
  const validKeys = ['languages', 'frameworks', 'runtime', 'deployment', 'build', 'dependencies'];
  for (const key of Object.keys(techStack)) {
    if (!validKeys.includes(key)) {
      warn(`Project ${dirName}: techStack has unknown key "${key}"`);
    }
  }
  if (techStack.languages && !Array.isArray(techStack.languages)) warn(`Project ${dirName}: techStack.languages must be array`);
  if (techStack.frameworks && !Array.isArray(techStack.frameworks)) warn(`Project ${dirName}: techStack.frameworks must be array`);
  if (techStack.runtime && typeof techStack.runtime !== 'object') warn(`Project ${dirName}: techStack.runtime must be object`);
  if (techStack.deployment && !Array.isArray(techStack.deployment)) warn(`Project ${dirName}: techStack.deployment must be array`);
  if (techStack.build && !Array.isArray(techStack.build)) warn(`Project ${dirName}: techStack.build must be array`);
  if (techStack.dependencies && typeof techStack.dependencies !== 'object') warn(`Project ${dirName}: techStack.dependencies must be object`);
}

function validateDifferentiators(differentiators, dirName) {
  if (!Array.isArray(differentiators)) {
    warn(`Project ${dirName}: differentiators must be array`);
    return;
  }
  for (let i = 0; i < differentiators.length; i++) {
    const d = differentiators[i];
    if (typeof d !== 'object') { warn(`Project ${dirName}: differentiators[${i}] must be object`); continue; }
    if (!d.claim || typeof d.claim !== 'string') warn(`Project ${dirName}: differentiators[${i}] missing claim string`);
    if (d.evidenceClass && !VALID_EVIDENCE_CLASS.has(d.evidenceClass)) {
      warn(`Project ${dirName}: differentiators[${i}] invalid evidenceClass "${d.evidenceClass}" (expected: measured|observed|hypothesized|asserted)`);
    }
    if (d.evidenceRef && typeof d.evidenceRef !== 'string') warn(`Project ${dirName}: differentiators[${i}] evidenceRef must be string`);
    if (d.since && typeof d.since !== 'string') warn(`Project ${dirName}: differentiators[${i}] since must be string (YYYY-MM-DD)`);
  }
}

function validateScientificProgram(sp, dirName) {
  if (typeof sp !== 'object') { warn(`Project ${dirName}: scientificProgram must be object`); return; }
  if (sp.researchQuestions) {
    if (!Array.isArray(sp.researchQuestions)) warn(`Project ${dirName}: scientificProgram.researchQuestions must be array`);
    else sp.researchQuestions.forEach((rq, i) => {
      if (!rq.id || !rq.hypothesis || !rq.status || !Array.isArray(rq.experiments)) {
        warn(`Project ${dirName}: scientificProgram.researchQuestions[${i}] missing required fields (id, hypothesis, status, experiments[])`);
      }
    });
  }
  if (sp.experiments) {
    if (!Array.isArray(sp.experiments)) warn(`Project ${dirName}: scientificProgram.experiments must be array`);
    else sp.experiments.forEach((e, i) => {
      if (!e.id || !e.focus || !e.evidenceClass || !e.timeline || !e.status) {
        warn(`Project ${dirName}: scientificProgram.experiments[${i}] missing required fields`);
      }
      if (!VALID_EVIDENCE_CLASS.has(e.evidenceClass)) {
        warn(`Project ${dirName}: scientificProgram.experiments[${i}] invalid evidenceClass "${e.evidenceClass}"`);
      }
    });
  }
  if (sp.optimizationSurfaces) {
    if (!Array.isArray(sp.optimizationSurfaces)) warn(`Project ${dirName}: scientificProgram.optimizationSurfaces must be array`);
  }
  if (sp.evidencePolicy && typeof sp.evidencePolicy !== 'string') warn(`Project ${dirName}: scientificProgram.evidencePolicy must be string`);
}

function validateStringArray(arr, dirName, fieldName) {
  if (!Array.isArray(arr)) { warn(`Project ${dirName}: ${fieldName} must be array`); return; }
  for (const item of arr) if (typeof item !== 'string') warn(`Project ${dirName}: ${fieldName} contains non-string item`);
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

  // Schema v2 optional fields validation
  if (data.schemaVersion !== undefined && data.schemaVersion !== 2) {
    warn(`Opportunity ${dirName}: schemaVersion should be 2 if present`);
  }
  if (data.funderProfile) validateFunderProfile(data.funderProfile, dirName);
  if (data.strategicFitTags) validateStringArray(data.strategicFitTags, dirName, 'strategicFitTags');
  if (data.applicationTemplate) validateApplicationTemplate(data.applicationTemplate, dirName);

  return true;
}

function validateFunderProfile(fp, dirName) {
  if (typeof fp !== 'object') { warn(`Opportunity ${dirName}: funderProfile must be object`); return; }
  if (fp.priorities && !Array.isArray(fp.priorities)) warn(`Opportunity ${dirName}: funderProfile.priorities must be array`);
  if (fp.reviewCriteria) {
    if (!Array.isArray(fp.reviewCriteria)) { warn(`Opportunity ${dirName}: funderProfile.reviewCriteria must be array`); }
    else {
      let weightSum = 0;
      for (let i = 0; i < fp.reviewCriteria.length; i++) {
        const rc = fp.reviewCriteria[i];
        if (!rc.criterion || typeof rc.weight !== 'number') {
          warn(`Opportunity ${dirName}: funderProfile.reviewCriteria[${i}] missing criterion or weight`);
        }
        weightSum += rc.weight || 0;
      }
      if (weightSum > 0 && Math.abs(weightSum - 1.0) > 0.01) {
        warn(`Opportunity ${dirName}: funderProfile.reviewCriteria weights sum to ${weightSum.toFixed(2)}, expected 1.0`);
      }
    }
  }
  if (fp.eligibility && typeof fp.eligibility !== 'object') warn(`Opportunity ${dirName}: funderProfile.eligibility must be object`);
  if (fp.budgetCategories && !Array.isArray(fp.budgetCategories)) warn(`Opportunity ${dirName}: funderProfile.budgetCategories must be array`);
  if (fp.deliverables && !Array.isArray(fp.deliverables)) warn(`Opportunity ${dirName}: funderProfile.deliverables must be array`);
  if (fp.timeline && typeof fp.timeline !== 'object') warn(`Opportunity ${dirName}: funderProfile.timeline must be object`);
}

function validateApplicationTemplate(at, dirName) {
  if (typeof at !== 'object') { warn(`Opportunity ${dirName}: applicationTemplate must be object`); return; }
  if (at.sections && !Array.isArray(at.sections)) warn(`Opportunity ${dirName}: applicationTemplate.sections must be array`);
  if (at.attachments && !Array.isArray(at.attachments)) warn(`Opportunity ${dirName}: applicationTemplate.attachments must be array`);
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


  if (data.progress && !VALID_PROGRESS.has(data.progress)) {
    error(`Edge ${dirName}: invalid progress "${data.progress}"`);
  }

  // Schema v2 optional fields validation
  if (data.schemaVersion !== undefined && data.schemaVersion !== 2) {
    warn(`Edge ${dirName}: schemaVersion should be 2 if present`);
  }
  if (data.fitAnalysis) validateFitAnalysis(data.fitAnalysis, dirName);
  if (data.riskAssessment) validateRiskAssessment(data.riskAssessment, dirName);
  if (data.workPackages) validateWorkPackages(data.workPackages, dirName);
  if (data.milestones) validateMilestones(data.milestones, dirName);
  if (data.submissionHistory) validateSubmissionHistory(data.submissionHistory, dirName);

  return true;
}

function validateFitAnalysis(fa, dirName) {
  if (typeof fa !== 'object') { warn(`Edge ${dirName}: fitAnalysis must be object`); return; }
  let hasAny = false;
  for (const dim of FIT_ANALYSIS_DIMS) {
    if (!(dim in fa)) continue;
    hasAny = true;
    const d = fa[dim];
    if (typeof d !== 'object') { warn(`Edge ${dirName}: fitAnalysis.${dim} must be object`); continue; }
    if (!d.assessment || typeof d.assessment !== 'string') warn(`Edge ${dirName}: fitAnalysis.${dim} missing assessment string`);
    if (!d.evidenceClass || !VALID_EVIDENCE_CLASS.has(d.evidenceClass)) warn(`Edge ${dirName}: fitAnalysis.${dim} invalid evidenceClass "${d.evidenceClass}"`);
    if (!Array.isArray(d.evidenceRefs)) warn(`Edge ${dirName}: fitAnalysis.${dim} evidenceRefs must be array`);
    if (!Array.isArray(d.criteriaMet)) warn(`Edge ${dirName}: fitAnalysis.${dim} criteriaMet must be array`);
    if (!Array.isArray(d.gaps)) warn(`Edge ${dirName}: fitAnalysis.${dim} gaps must be array`);
  }
  if (!hasAny) {
    warn(`Edge ${dirName}: fitAnalysis has no dimensions defined (all optional)`);
  }
  // Warn on extra dimensions
  for (const key of Object.keys(fa)) {
    if (!FIT_ANALYSIS_DIMS.includes(key)) warn(`Edge ${dirName}: fitAnalysis has unknown dimension "${key}"`);
  }
}

function validateRiskAssessment(ra, dirName) {
  if (!Array.isArray(ra)) { warn(`Edge ${dirName}: riskAssessment must be array`); return; }
  for (let i = 0; i < ra.length; i++) {
    const r = ra[i];
    if (typeof r !== 'object') { warn(`Edge ${dirName}: riskAssessment[${i}] must be object`); continue; }
    if (!r.risk || !r.likelihood || !r.impact || !r.mitigation) {
      warn(`Edge ${dirName}: riskAssessment[${i}] missing required fields (risk, likelihood, impact, mitigation)`);
    }
  }
}

function validateWorkPackages(wps, dirName) {
  if (!Array.isArray(wps)) { warn(`Edge ${dirName}: workPackages must be array`); return; }
  for (let i = 0; i < wps.length; i++) {
    const wp = wps[i];
    if (typeof wp !== 'object') { warn(`Edge ${dirName}: workPackages[${i}] must be object`); continue; }
    if (!wp.name || !wp.focus || typeof wp.durationMonths !== 'number') {
      warn(`Edge ${dirName}: workPackages[${i}] missing required fields (name, focus, durationMonths)`);
    }
    if (wp.status && !VALID_WORKPACKAGE_STATUS.has(wp.status)) {
      warn(`Edge ${dirName}: workPackages[${i}] invalid status "${wp.status}" (expected: pending|in-progress|review|done|blocked)`);
    }
    if (wp.evidenceClass && !VALID_EVIDENCE_CLASS.has(wp.evidenceClass)) {
      warn(`Edge ${dirName}: workPackages[${i}] invalid evidenceClass "${wp.evidenceClass}"`);
    }
    if (wp.dependencies && !Array.isArray(wp.dependencies)) warn(`Edge ${dirName}: workPackages[${i}].dependencies must be array`);
  }
}

function validateMilestones(ms, dirName) {
  if (!Array.isArray(ms)) { warn(`Edge ${dirName}: milestones must be array`); return; }
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (typeof m !== 'object') { warn(`Edge ${dirName}: milestones[${i}] must be object`); continue; }
    if (!m.id || !m.name || !m.targetDate || !m.status) {
      warn(`Edge ${dirName}: milestones[${i}] missing required fields (id, name, targetDate, status)`);
    }
  }
}

function validateSubmissionHistory(sh, dirName) {
  if (!Array.isArray(sh)) { warn(`Edge ${dirName}: submissionHistory must be array`); return; }
  for (let i = 0; i < sh.length; i++) {
    const s = sh[i];
    if (typeof s !== 'object') { warn(`Edge ${dirName}: submissionHistory[${i}] must be object`); continue; }
    if (!s.date || !s.from || !s.to || !s.note) {
      warn(`Edge ${dirName}: submissionHistory[${i}] missing required fields (date, from, to, note)`);
    }
  }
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