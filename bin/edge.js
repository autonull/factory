#!/usr/bin/env node
/**
 * edge.js — Manage project-opportunity edges
 * 
 * Usage:
 *   node bin/edge.js create <project> <opportunity> [--strength 0.8] [--progress drafting]
 *   node bin/edge.js update <edge-id> [--strength 0.9] [--progress submitted] [--justification "..."]
 *   node bin/edge.js show <edge-id>
 *   node bin/edge.js list [--project <id>] [--opportunity <id>] [--progress drafting]
 *   node bin/edge.js promote <edge-id>          # progress: discovered→drafting→submitted→awaiting→awarded
 *   node bin/edge.js template <funder-slug>     # show available templates
 * 
 * v2 flags:
 *   --fit-dimensions "technicalAlignment=0.9|missionAlignment=0.8|communityFit=0.7|timelineFeasibility=0.8|resourceMatch=0.6|differentiation=0.9"
 *   --risk "risk=X|likelihood=high|impact=blocking|mitigation=Y"
 *   --milestones "M1=name|due=2026-12-01|status=pending|dependencies=M0"
 *   --from-template <funder-slug>               # create edge from funder template
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PROJECTS_DIR = path.join(ROOT, 'projects');
const OPPORTUNITIES_DIR = path.join(ROOT, 'opportunities');
const EDGES_DIR = path.join(ROOT, 'project_opportunity');
const TEMPLATES_DIR = path.join(ROOT, 'project_opportunity', '_templates');

const VALID_PROGRESS = ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'];
const PROGRESS_ORDER = ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected'];
const VALID_EVIDENCE_CLASS = ['measured', 'observed', 'hypothesized', 'asserted'];
const VALID_WORKPACKAGE_STATUS = ['pending', 'in-progress', 'review', 'done', 'blocked'];
const VALID_RISK_LIKELIHOOD = ['low', 'medium', 'high'];
const VALID_RISK_IMPACT = ['low', 'medium', 'high', 'blocking'];
const FIT_DIMENSIONS = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function loadEntity(dir, id) {
  const data = readJson(path.join(dir, id, 'data.json'));
  return data;
}

function entityExists(dir, id) {
  return fs.existsSync(path.join(dir, id, 'data.json'));
}

function makeEdgeSlug(project, opportunity) {
  return `${project}--${opportunity}`;
}

function parseEdgeSlug(slug) {
  const parts = slug.split('--');
  if (parts.length !== 2) return null;
  return { project: parts[0], opportunity: parts[1] };
}

function today() {
  return new Date().toISOString().split('T')[0];
}

function getArg(args, name) {
  // Support both --name=value and --name value formats
  const eqIdx = args.findIndex(a => a === `--${name}=` || a.startsWith(`--${name}=`));
  if (eqIdx !== -1) {
    const val = args[eqIdx].startsWith(`--${name}=`) ? args[eqIdx].split('=')[1] : args[eqIdx + 1];
    args.splice(eqIdx, args[eqIdx].startsWith(`--${name}=`) ? 1 : 2);
    return val;
  }
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && idx + 1 < args.length && !args[idx + 1].startsWith('--')) {
    const val = args[idx + 1];
    args.splice(idx, 2);
    return val;
  }
  return undefined;
}

function getArgMulti(args, name) {
  // Get all occurrences of --name
  const vals = [];
  let idx = args.indexOf(`--${name}`);
  while (idx !== -1) {
    if (idx + 1 < args.length && !args[idx + 1].startsWith('--')) {
      vals.push(args[idx + 1]);
      args.splice(idx, 2);
    } else if (args[idx].startsWith(`--${name}=`)) {
      vals.push(args[idx].split('=')[1]);
      args.splice(idx, 1);
    } else {
      break;
    }
    idx = args.indexOf(`--${name}`);
  }
  return vals;
}

function parseKeyValuePairs(str, delimiter = '|') {
  const obj = {};
  for (const pair of str.split(delimiter)) {
    const [key, ...rest] = pair.split('=');
    if (key && rest.length > 0) {
      obj[key.trim()] = rest.join('=').trim();
    }
  }
  return obj;
}

function cmdCreate(args) {
  const filtered = args.filter(a => !a.startsWith('--'));
  const [project, opportunity] = filtered;
  if (!project || !opportunity) {
    console.error('Usage: edge create <project> <opportunity> [--strength 0.8] [--progress drafting] [--from-template <funder>] [--fit-dimensions "..."]');
    process.exit(1);
  }

  if (!entityExists(PROJECTS_DIR, project)) {
    console.error(`Project "${project}" not found`);
    process.exit(1);
  }
  if (!entityExists(OPPORTUNITIES_DIR, opportunity)) {
    console.error(`Opportunity "${opportunity}" not found`);
    process.exit(1);
  }

  const slug = makeEdgeSlug(project, opportunity);
  const edgeDir = path.join(EDGES_DIR, slug);
  if (fs.existsSync(edgeDir)) {
    console.error(`Edge "${slug}" already exists`);
    process.exit(1);
  }

  // Check for --from-template
  const templateFunder = getArg(args, 'from-template');
  let templateData = {};
  if (templateFunder) {
    const templateDir = path.join(TEMPLATES_DIR, templateFunder);
    if (!fs.existsSync(templateDir)) {
      console.error(`Template "${templateFunder}" not found`);
      process.exit(1);
    }
    const templatePath = path.join(templateDir, 'data.json.template');
    if (fs.existsSync(templatePath)) {
      templateData = readJson(templatePath) || {};
    }
  }

  const strength = parseFloat(getArg(args, 'strength') || templateData.strength || '1.0');
  const progress = getArg(args, 'progress') || templateData.progress || 'discovered';
  const justification = getArg(args, 'justification') || templateData.justification || '';

  if (!VALID_PROGRESS.includes(progress)) {
    console.error(`Invalid progress: ${progress}`);
    process.exit(1);
  }

  fs.mkdirSync(edgeDir, { recursive: true });
  fs.mkdirSync(path.join(edgeDir, 'drafts'), { recursive: true });

  // Parse v2 fields
  const fitDimensionsStr = getArg(args, 'fit-dimensions');
  const fitDimensions = fitDimensionsStr ? parseKeyValuePairs(fitDimensionsStr) : (templateData.fitDimensions || null);
  if (fitDimensions) {
    for (const key of Object.keys(fitDimensions)) {
      const val = parseFloat(fitDimensions[key]);
      if (isNaN(val) || val < 0 || val > 1) {
        console.error(`fitDimensions.${key} must be 0-1`);
        process.exit(1);
      }
      fitDimensions[key] = val;
    }
    // Ensure all 6 dimensions present
    for (const dim of FIT_DIMENSIONS) {
      if (!(dim in fitDimensions)) fitDimensions[dim] = null;
    }
  }

  // Parse risks
  const riskStrs = getArgMulti(args, 'risk');
  const riskAssessment = riskStrs.length > 0 ? riskStrs.map(r => {
    const parsed = parseKeyValuePairs(r);
    if (!parsed.risk || !parsed.likelihood || !parsed.impact || !parsed.mitigation) {
      console.error('Risk must have risk, likelihood, impact, mitigation');
      process.exit(1);
    }
    if (!VALID_RISK_LIKELIHOOD.includes(parsed.likelihood)) {
      console.error(`Invalid likelihood: ${parsed.likelihood}`);
      process.exit(1);
    }
    if (!VALID_RISK_IMPACT.includes(parsed.impact)) {
      console.error(`Invalid impact: ${parsed.impact}`);
      process.exit(1);
    }
    return parsed;
  }) : (templateData.riskAssessment || null);

  // Parse milestones
  const milestoneStrs = getArgMulti(args, 'milestone');
  const milestones = milestoneStrs.length > 0 ? milestoneStrs.map(m => {
    const parsed = parseKeyValuePairs(m);
    if (!parsed.id || !parsed.name || !parsed.due || !parsed.status) {
      console.error('Milestone must have id, name, due, status');
      process.exit(1);
    }
    parsed.dependencies = parsed.dependencies ? parsed.dependencies.split(',') : [];
    parsed.workPackageIndex = parsed.workPackageIndex ? parseInt(parsed.workPackageIndex) : null;
    return parsed;
  }) : (templateData.milestones || null);

  // Parse workPackages from template or args
  const workPackages = templateData.workPackages || null;

  const edgeData = {
    id: slug,
    project,
    opportunity,
    strength,
    justification: justification || null,
    conditions: templateData.conditions || null,
    evidence: templateData.evidence || null,
    gaps: templateData.gaps || null,
    workPackages,
    progress,
    fitDimensions,
    riskAssessment,
    milestones,
    submissionHistory: [],
    created: today(),
    updated: today()
  };

  writeJson(path.join(edgeDir, 'data.json'), edgeData);

  const readme = `# ${project} — ${opportunity}

## Fit Assessment

${justification || 'No justification recorded.'}

## Progress

- ${today()}: Edge created. Strength ${strength}.

## Blockers

- None recorded.
`;

  fs.writeFileSync(path.join(edgeDir, 'README.md'), readme);

  console.log(`✓ Created edge: ${slug}`);
  console.log(`  Strength: ${strength}  Progress: ${progress}`);
  if (fitDimensions) console.log(`  fitDimensions: ${JSON.stringify(fitDimensions)}`);
  if (riskAssessment) console.log(`  riskAssessment: ${riskAssessment.length} risks`);
  if (milestones) console.log(`  milestones: ${milestones.length}`);
  if (templateFunder) console.log(`  Template: ${templateFunder}`);
}

function cmdUpdate(args) {
  const edgeId = args[0];
  if (!edgeId) {
    console.error('Usage: edge update <edge-id> [--strength 0.9] [--progress submitted] [--justification "..."] [--fit-dimensions "..."] [--risk "..."] [--milestone "..."]');
    process.exit(1);
  }

  const parsed = parseEdgeSlug(edgeId);
  if (!parsed) {
    console.error('Invalid edge ID format (expected project--opportunity)');
    process.exit(1);
  }

  const edgeDir = path.join(EDGES_DIR, edgeId);
  const dataPath = path.join(edgeDir, 'data.json');
  if (!fs.existsSync(dataPath)) {
    console.error(`Edge "${edgeId}" not found`);
    process.exit(1);
  }

  const data = readJson(dataPath);
  let changed = false;

  const strength = getArg(args, 'strength');
  if (strength !== undefined) {
    const val = parseFloat(strength);
    if (isNaN(val) || val < 0 || val > 1) {
      console.error('Strength must be 0-1');
      process.exit(1);
    }
    data.strength = val;
    changed = true;
  }

  const progress = getArg(args, 'progress');
  if (progress !== undefined) {
    if (!VALID_PROGRESS.includes(progress)) {
      console.error(`Invalid progress: ${progress}`);
      process.exit(1);
    }
    data.progress = progress;
    changed = true;
  }

  const justification = getArg(args, 'justification');
  if (justification !== undefined) {
    data.justification = justification || null;
    changed = true;
  }

  const conditions = getArg(args, 'conditions');
  if (conditions !== undefined) {
    data.conditions = conditions ? conditions.split('|').map(s => s.trim()) : null;
    changed = true;
  }

  // v2: fitDimensions
  const fitDimensionsStr = getArg(args, 'fit-dimensions');
  if (fitDimensionsStr !== undefined) {
    if (fitDimensionsStr === '') {
      data.fitDimensions = null;
    } else {
      const parsed = parseKeyValuePairs(fitDimensionsStr);
      for (const key of Object.keys(parsed)) {
        const val = parseFloat(parsed[key]);
        if (isNaN(val) || val < 0 || val > 1) {
          console.error(`fitDimensions.${key} must be 0-1`);
          process.exit(1);
        }
        parsed[key] = val;
      }
      for (const dim of FIT_DIMENSIONS) {
        if (!(dim in parsed)) parsed[dim] = null;
      }
      data.fitDimensions = parsed;
    }
    changed = true;
  }

  // v2: risk (replace all)
  const riskStrs = getArgMulti(args, 'risk');
  if (riskStrs.length > 0) {
    const riskAssessment = riskStrs.map(r => {
      const parsed = parseKeyValuePairs(r);
      if (!parsed.risk || !parsed.likelihood || !parsed.impact || !parsed.mitigation) {
        console.error('Risk must have risk, likelihood, impact, mitigation');
        process.exit(1);
      }
      if (!VALID_RISK_LIKELIHOOD.includes(parsed.likelihood)) {
        console.error(`Invalid likelihood: ${parsed.likelihood}`);
        process.exit(1);
      }
      if (!VALID_RISK_IMPACT.includes(parsed.impact)) {
        console.error(`Invalid impact: ${parsed.impact}`);
        process.exit(1);
      }
      return parsed;
    });
    data.riskAssessment = riskAssessment;
    changed = true;
  }

  // v2: milestone (replace all)
  const milestoneStrs = getArgMulti(args, 'milestone');
  if (milestoneStrs.length > 0) {
    const milestones = milestoneStrs.map(m => {
      const parsed = parseKeyValuePairs(m);
      if (!parsed.id || !parsed.name || !parsed.due || !parsed.status) {
        console.error('Milestone must have id, name, due, status');
        process.exit(1);
      }
      parsed.dependencies = parsed.dependencies ? parsed.dependencies.split(',') : [];
      parsed.workPackageIndex = parsed.workPackageIndex ? parseInt(parsed.workPackageIndex) : null;
      return parsed;
    });
    data.milestones = milestones;
    changed = true;
  }

  if (changed) {
    data.updated = today();
    writeJson(dataPath, data);
    console.log(`✓ Updated edge: ${edgeId}`);
    if (strength !== undefined) console.log(`  Strength: ${data.strength}`);
    if (progress !== undefined) console.log(`  Progress: ${data.progress}`);
    if (justification !== undefined) console.log(`  Justification updated`);
    if (fitDimensionsStr !== undefined) console.log(`  fitDimensions updated`);
    if (riskStrs.length > 0) console.log(`  riskAssessment: ${riskStrs.length} risks`);
    if (milestoneStrs.length > 0) console.log(`  milestones: ${milestoneStrs.length}`);
  } else {
    console.log('No changes specified');
  }
}

function cmdShow(args) {
  const edgeId = args[0];
  if (!edgeId) {
    console.error('Usage: edge show <edge-id>');
    process.exit(1);
  }

  const dataPath = path.join(EDGES_DIR, edgeId, 'data.json');
  if (!fs.existsSync(dataPath)) {
    console.error(`Edge "${edgeId}" not found`);
    process.exit(1);
  }

  const data = readJson(dataPath);
  const readmePath = path.join(EDGES_DIR, edgeId, 'README.md');
  const readme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';

  console.log(`═══════════════════════════════════════════`);
  console.log(`EDGE: ${data.id}`);
  console.log(`═══════════════════════════════════════════\n`);

  console.log(`Project:     ${data.project}`);
  console.log(`Opportunity: ${data.opportunity}`);
  console.log(`Strength:    ${(data.strength * 100).toFixed(0)}%`);
  console.log(`Progress:    ${data.progress}`);
  console.log(`Created:     ${data.created}`);
  console.log(`Updated:     ${data.updated}`);

  if (data.justification) console.log(`\nJustification:\n  ${data.justification}`);
  if (data.conditions?.length) console.log(`\nConditions:\n  - ${data.conditions.join('\n  - ')}`);
  if (data.evidence?.length) console.log(`\nEvidence:\n  - ${data.evidence.join('\n  - ')}`);
  if (data.gaps?.length) console.log(`\nGaps:\n  - ${data.gaps.join('\n  - ')}`);
  if (data.workPackages?.length) {
    console.log(`\nWork Packages:`);
    for (const wp of data.workPackages) {
      const status = wp.status ? ` [${wp.status}]` : '';
      const evidence = wp.evidenceClass ? ` (${wp.evidenceClass})` : '';
      console.log(`  - ${wp.name}: ${wp.focus} (${wp.durationMonths} mo)${status}${evidence}`);
      if (wp.dependencies?.length) console.log(`      depends: ${wp.dependencies.join(', ')}`);
    }
  }
  if (data.fitDimensions) {
    console.log(`\nFit Dimensions:`);
    for (const dim of FIT_DIMENSIONS) {
      const val = data.fitDimensions[dim];
      console.log(`  ${dim}: ${val !== null ? (val * 100).toFixed(0) + '%' : 'unset'}`);
    }
  }
  if (data.riskAssessment?.length) {
    console.log(`\nRisk Assessment:`);
    for (const r of data.riskAssessment) {
      console.log(`  - ${r.risk} (likelihood: ${r.likelihood}, impact: ${r.impact})`);
      console.log(`    mitigation: ${r.mitigation}`);
    }
  }
  if (data.milestones?.length) {
    console.log(`\nMilestones:`);
    for (const m of data.milestones) {
      const deps = m.dependencies?.length ? ` depends: ${m.dependencies.join(', ')}` : '';
      const due = m.targetDate || m.due || 'TBD';
      console.log(`  ${m.id}: ${m.name} — due ${due} [${m.status}]${deps}`);
    }
  }
  if (data.submissionHistory?.length) {
    console.log(`\nSubmission History:`);
    for (const s of data.submissionHistory) {
      console.log(`  ${s.date}: ${s.from} → ${s.to} — ${s.note}`);
    }
  }

  if (readme) {
    console.log(`\n--- README ---\n${readme}`);
  }
}

function cmdList(args) {
  const filterProject = args.find(a => a.startsWith('--project='))?.split('=')[1];
  const filterOpportunity = args.find(a => a.startsWith('--opportunity='))?.split('=')[1];
  const filterProgress = args.find(a => a.startsWith('--progress='))?.split('=')[1];

  if (!fs.existsSync(EDGES_DIR)) {
    console.log('No edges found');
    return;
  }

  const edges = fs.readdirSync(EDGES_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== '_templates')
    .map(d => readJson(path.join(EDGES_DIR, d.name, 'data.json')))
    .filter(Boolean);

  let filtered = edges;
  if (filterProject) filtered = filtered.filter(e => e.project === filterProject);
  if (filterOpportunity) filtered = filtered.filter(e => e.opportunity === filterOpportunity);
  if (filterProgress) filtered = filtered.filter(e => (e.progress || 'discovered') === filterProgress);

  if (filtered.length === 0) {
    console.log('No matching edges');
    return;
  }

  console.log(`${'EDGE'.padEnd(45)} ${'STR'.padStart(5)}  ${'PROGRESS'.padEnd(12)} ${'UPDATED'}`);
  console.log('─'.repeat(80));
  for (const e of filtered.sort((a, b) => b.strength - a.strength)) {
    console.log(`${e.id.padEnd(45)} ${(e.strength*100).toFixed(0).padStart(4)}%  ${(e.progress || 'discovered').padEnd(12)} ${e.updated}`);
  }
  console.log(`\nTotal: ${filtered.length}`);
}

function cmdPromote(args) {
  const edgeId = args[0];
  if (!edgeId) {
    console.error('Usage: edge promote <edge-id>');
    process.exit(1);
  }

  const dataPath = path.join(EDGES_DIR, edgeId, 'data.json');
  if (!fs.existsSync(dataPath)) {
    console.error(`Edge "${edgeId}" not found`);
    process.exit(1);
  }

  const data = readJson(dataPath);
  const current = data.progress || 'discovered';
  const idx = PROGRESS_ORDER.indexOf(current);
  if (idx === -1 || idx >= PROGRESS_ORDER.length - 1) {
    console.error(`Cannot promote from "${current}"`);
    process.exit(1);
  }

  const next = PROGRESS_ORDER[idx + 1];
  data.progress = next;
  data.updated = today();

  // Add to submissionHistory
  if (!data.submissionHistory) data.submissionHistory = [];
  data.submissionHistory.push({
    date: today(),
    from: current,
    to: next,
    note: `Progress promoted to ${next}`
  });

  writeJson(dataPath, data);

  console.log(`✓ Promoted: ${current} → ${next}`);
}

function cmdTemplate(args) {
  const funder = args[0];
  if (!fs.existsSync(TEMPLATES_DIR)) {
    console.log('No templates directory found. Create project_opportunity/_templates/');
    return;
  }

  const templates = fs.readdirSync(TEMPLATES_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);

  if (!funder) {
    console.log('Available templates:');
    for (const t of templates) console.log(`  ${t}`);
    return;
  }

  const templateDir = path.join(TEMPLATES_DIR, funder);
  if (!fs.existsSync(templateDir)) {
    console.error(`Template "${funder}" not found`);
    process.exit(1);
  }

  console.log(`Template: ${funder}\n`);
  for (const file of fs.readdirSync(templateDir)) {
    const content = fs.readFileSync(path.join(templateDir, file), 'utf8');
    console.log(`--- ${file} ---`);
    console.log(content);
    console.log('');
  }
}

const [command, ...args] = process.argv.slice(2);

switch (command) {
  case 'create': cmdCreate(args); break;
  case 'update': cmdUpdate(args); break;
  case 'show': cmdShow(args); break;
  case 'list': cmdList(args); break;
  case 'promote': cmdPromote(args); break;
  case 'template': cmdTemplate(args); break;
  default:
    console.error(`Usage: edge <command> [args]`);
    console.error(`Commands:`);
    console.error(`  create <project> <opportunity> [--strength 0.8] [--progress drafting] [--from-template <funder>] [--fit-dimensions "..."] [--risk "..."] [--milestone "..."]`);
    console.error(`  update <edge-id> [--strength 0.9] [--progress submitted] [--justification "..."] [--fit-dimensions "..."] [--risk "..."] [--milestone "..."]`);
    console.error(`  show <edge-id>`);
    console.error(`  list [--project <id>] [--opportunity <id>] [--progress drafting]`);
    console.error(`  promote <edge-id>`);
    console.error(`  template [funder-slug]`);
    process.exit(1);
}