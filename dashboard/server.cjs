const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PROJECTS_DIR = path.join(ROOT, '..', 'projects');
const OPPORTUNITIES_DIR = path.join(ROOT, '..', 'opportunities');
const INDEX_HTML = path.join(ROOT, 'index.html');

const VALID_MATURITY = new Set(['active', 'prototype', 'archived']);
const VALID_STATUS = new Set(['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected']);

const REQUIRED_PROJECT_FIELDS = ['id', 'name', 'description', 'maturity', 'tags', 'created', 'updated'];
const REQUIRED_OPPORTUNITY_FIELDS = ['id', 'name', 'funder', 'deadline', 'status', 'amount', 'currency', 'projects', 'url', 'created', 'updated'];

const DEFAULT_LINK_STRENGTH = 1.0;

function warn(message) {
  console.warn(`[warn] ${message}`);
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    warn(`Cannot read ${filePath}: ${err.message}`);
    return null;
  }
}

function validateProject(project, dirName) {
  if (!project || typeof project !== 'object') {
    warn(`Project entry in ${dirName} is not an object`);
    return false;
  }
  for (const field of REQUIRED_PROJECT_FIELDS) {
    if (!(field in project)) {
      warn(`Project ${dirName} missing required field: ${field}`);
      return false;
    }
  }
  if (project.id !== dirName) {
    warn(`Project ${dirName} has mismatched id: "${project.id}"`);
  }
  if (!VALID_MATURITY.has(project.maturity)) {
    warn(`Project ${dirName} has invalid maturity: "${project.maturity}"`);
  }
  if (!Array.isArray(project.tags)) {
    warn(`Project ${dirName} has invalid tags: expected array`);
  }
  return true;
}

function validateOpportunity(opp, dirName) {
  if (!opp || typeof opp !== 'object') {
    warn(`Opportunity entry in ${dirName} is not an object`);
    return false;
  }
  for (const field of REQUIRED_OPPORTUNITY_FIELDS) {
    if (!(field in opp)) {
      warn(`Opportunity ${dirName} missing required field: ${field}`);
      return false;
    }
  }
  if (opp.id !== dirName) {
    warn(`Opportunity ${dirName} has mismatched id: "${opp.id}"`);
  }
  if (!VALID_STATUS.has(opp.status)) {
    warn(`Opportunity ${dirName} has invalid status: "${opp.status}"`);
  }
  if (!Array.isArray(opp.projects)) {
    warn(`Opportunity ${dirName} has invalid projects: expected array`);
  }
  return true;
}

function scanDirectory(dirPath, validator) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch (err) {
    warn(`Cannot read directory ${dirPath}: ${err.message}`);
    return [];
  }
  const results = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dataPath = path.join(dirPath, entry.name, 'data.json');
    if (!fs.existsSync(dataPath)) continue;
    const data = readJsonFile(dataPath);
    if (data && validator(data, entry.name)) {
      results.push(data);
    }
  }
  return results;
}

function buildGraph() {
  const projects = scanDirectory(PROJECTS_DIR, validateProject);
  const opportunities = scanDirectory(OPPORTUNITIES_DIR, validateOpportunity);

  const projectIds = new Set(projects.map(p => p.id));

  // Validate opportunity -> project references
  for (const opp of opportunities) {
    if (!Array.isArray(opp.projects)) continue;
    for (const slug of opp.projects) {
      if (!projectIds.has(slug)) {
        warn(`Opportunity ${opp.id} references unknown project: ${slug}`);
      }
    }
  }

  // Build graph nodes
  const nodes = [];
  for (const p of projects) {
    nodes.push({
      id: p.id,
      name: p.name,
      type: 'project',
      maturity: p.maturity,
      tags: p.tags || [],
      description: p.description,
      repo: p.repo || null,
    });
  }
  for (const o of opportunities) {
    nodes.push({
      id: o.id,
      name: o.name,
      type: 'opportunity',
      status: o.status,
      funder: o.funder,
      deadline: o.deadline,
      amount: o.amount,
      currency: o.currency,
      projects: o.projects || [],
      url: o.url,
    });
  }

  // Build graph links with strength and reason (supports both legacy and rich formats)
  const links = [];
  for (const o of opportunities) {
    if (!Array.isArray(o.projects)) continue;
    // New rich format: o.links = { projectSlug: { strength, justification, conditions, evidence, gaps, workPackages } }
    // Legacy format: o.linkStrengths = { projectSlug: 0.9 }, o.linkReasons = { projectSlug: 'reason' }
    const richLinks = o.links || {};
    const legacyStrengths = o.linkStrengths || {};
    const legacyReasons = o.linkReasons || {};
    for (const slug of o.projects) {
      if (!projectIds.has(slug)) continue;
      let strength = DEFAULT_LINK_STRENGTH;
      let reason = null;
      let justification = null;
      let conditions = null;
      let evidence = null;
      let gaps = null;
      let workPackages = null;
      if (richLinks[slug] && typeof richLinks[slug] === 'object') {
        const rl = richLinks[slug];
        strength = typeof rl.strength === 'number' ? Math.max(0, Math.min(1, rl.strength)) : DEFAULT_LINK_STRENGTH;
        justification = rl.justification || null;
        conditions = rl.conditions || null;
        evidence = rl.evidence || null;
        gaps = rl.gaps || null;
        workPackages = rl.workPackages || null;
        reason = rl.justification ? rl.justification.substring(0, 300) : (legacyReasons[slug] || null);
      } else {
        strength = typeof legacyStrengths[slug] === 'number'
          ? Math.max(0, Math.min(1, legacyStrengths[slug]))
          : DEFAULT_LINK_STRENGTH;
        reason = legacyReasons[slug] || null;
      }
      links.push({
        source: o.id,
        target: slug,
        strength,
        reason,
        justification,
        conditions,
        evidence,
        gaps,
        workPackages,
      });
    }
  }

  // Always return valid nodes and links arrays
  return { nodes: nodes || [], links: links || [] };
}

function serve() {
  const server = http.createServer((req, res) => {
    if (req.url === '/api/data' || req.url === '/api/data/') {
      const graph = buildGraph();
      if (!graph.nodes || !graph.links) {
        warn('Graph missing required fields (nodes or links)');
        res.writeHead(500);
        res.end(JSON.stringify({ error: 'Failed to load graph data' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(graph));
    } else if (req.url === '/' || req.url === '/index.html') {
      fs.readFile(INDEX_HTML, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(data);
      });
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  const tryBind = (host, port, fallbackAttempted) => {
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && !fallbackAttempted) {
        warn(`Port ${port} in use on ${host}, trying 127.0.0.1`);
        tryBind('127.0.0.1', port, true);
      } else {
        warn(`Server error: ${err.message}`);
      }
    });
    server.once('listening', () => {
      const url = `http://${host}:${port}/`;
      console.log(`\nDashboard: ${url}\n`);
    });
    server.listen(port, host);
  };

  tryBind('0.0.0.0', 8080, false);
}

serve();