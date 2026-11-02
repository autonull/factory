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

function cmdCreate(args) {
  const filtered = args.filter(a => !a.startsWith('--'));
  const [project, opportunity] = filtered;
  if (!project || !opportunity) {
    console.error('Usage: edge create <project> <opportunity> [--strength 0.8] [--progress drafting]');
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

  const strength = parseFloat(getArg(args, 'strength') || '1.0');
  const progress = getArg(args, 'progress') || 'discovered';
  const justification = getArg(args, 'justification') || '';

  if (!VALID_PROGRESS.includes(progress)) {
    console.error(`Invalid progress: ${progress}`);
    process.exit(1);
  }

  fs.mkdirSync(edgeDir, { recursive: true });
  fs.mkdirSync(path.join(edgeDir, 'drafts'), { recursive: true });

  const edgeData = {
    id: slug,
    project,
    opportunity,
    strength,
    justification: justification || null,
    conditions: null,
    evidence: null,
    gaps: null,
    workPackages: null,
    progress,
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

function cmdUpdate(args) {
  const edgeId = args[0];
  if (!edgeId) {
    console.error('Usage: edge update <edge-id> [--strength 0.9] [--progress submitted] [--justification "..."]');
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

  if (changed) {
    data.updated = today();
    writeJson(dataPath, data);
    console.log(`✓ Updated edge: ${edgeId}`);
    if (strength !== undefined) console.log(`  Strength: ${data.strength}`);
    if (progress !== undefined) console.log(`  Progress: ${data.progress}`);
    if (justification !== undefined) console.log(`  Justification updated`);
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
      console.log(`  - ${wp.name}: ${wp.focus} (${wp.durationMonths} mo)`);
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
    console.error(`  create <project> <opportunity> [--strength 0.8] [--progress drafting]`);
    console.error(`  update <edge-id> [--strength 0.9] [--progress submitted] [--justification "..."] [--conditions "a|b|c"]`);
    console.error(`  show <edge-id>`);
    console.error(`  list [--project <id>] [--opportunity <id>] [--progress drafting]`);
    console.error(`  promote <edge-id>`);
    console.error(`  template [funder-slug]`);
    process.exit(1);
}