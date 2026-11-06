const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PROJECTS_DIR = path.join(ROOT, '..', 'projects');
const OPPORTUNITIES_DIR = path.join(ROOT, '..', 'opportunities');
const EDGES_DIR = path.join(ROOT, '..', 'project_opportunity');
const DIST_DIR = path.join(ROOT, 'dist');

const VALID_MATURITY = new Set(['active', 'prototype', 'archived']);
const VALID_STATUS = new Set(['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected']);
const VALID_PROGRESS = new Set(['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed']);

const REQUIRED_PROJECT_FIELDS = ['id', 'name', 'description', 'maturity', 'tags', 'created', 'updated'];
const REQUIRED_OPPORTUNITY_FIELDS = ['id', 'name', 'funder', 'deadline', 'status', 'amount', 'currency', 'url', 'created', 'updated'];
const REQUIRED_EDGE_FIELDS = ['id', 'project', 'opportunity', 'created', 'updated'];

const DEFAULT_LINK_STRENGTH = 1.0;


function computeFitStrength(fitAnalysis) {
  if (!fitAnalysis || typeof fitAnalysis !== 'object') return DEFAULT_LINK_STRENGTH;
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  const classWeight = { measured: 4, observed: 3, hypothesized: 2, asserted: 1 };
  const weights = dims.map(d => classWeight[fitAnalysis[d]?.evidenceClass] || 0).filter(w => w > 0);
  if (weights.length === 0) return DEFAULT_LINK_STRENGTH;
  const avg = weights.reduce((a, b) => a + b, 0) / weights.length;
  return Math.max(0, Math.min(1, avg / 4));
}

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
};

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
  return true;
}

function validateEdge(edge, dirName) {
  if (!edge || typeof edge !== 'object') {
    warn(`Edge entry in ${dirName} is not an object`);
    return false;
  }
  for (const field of REQUIRED_EDGE_FIELDS) {
    if (!(field in edge)) {
      warn(`Edge ${dirName} missing required field: ${field}`);
      return false;
    }
  }
  if (edge.id !== dirName) {
    warn(`Edge ${dirName} has mismatched id: "${edge.id}"`);
  }
  const parts = dirName.split('--');
  if (parts.length !== 2) {
    warn(`Edge ${dirName} has invalid slug format (expected project--opportunity)`);
  } else if (parts[0] !== edge.project || parts[1] !== edge.opportunity) {
    warn(`Edge ${dirName} slug doesn't match project/opportunity fields`);
  }
  if (edge.progress && !VALID_PROGRESS.has(edge.progress)) {
    warn(`Edge ${dirName} has invalid progress: "${edge.progress}"`);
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
  const edges = scanDirectory(EDGES_DIR, validateEdge);

  const projectIds = new Set(projects.map(p => p.id));
  const opportunityIds = new Set(opportunities.map(o => o.id));

  for (const edge of edges) {
    if (!projectIds.has(edge.project)) {
      warn(`Edge ${edge.id} references unknown project: ${edge.project}`);
    }
    if (!opportunityIds.has(edge.opportunity)) {
      warn(`Edge ${edge.id} references unknown opportunity: ${edge.opportunity}`);
    }
  }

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
      // v2 fields
      schemaVersion: p.schemaVersion || 1,
      techStack: p.techStack || null,
      differentiators: p.differentiators || null,
      scientificProgram: p.scientificProgram || null,
      dependsOn: p.dependsOn || null,
      dependedBy: p.dependedBy || null,
      compatibleWith: p.compatibleWith || null,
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
      url: o.url,
      // v2 fields
      schemaVersion: o.schemaVersion || 1,
      funderProfile: o.funderProfile || null,
      strategicFitTags: o.strategicFitTags || null,
      applicationTemplate: o.applicationTemplate || null,
    });
  }

  const links = [];
  for (const edge of edges) {
    if (!projectIds.has(edge.project) || !opportunityIds.has(edge.opportunity)) {
      continue;
    }
    links.push({
      id: edge.id,
      source: edge.opportunity,
      target: edge.project,
      progress: edge.progress || 'discovered',
      strength: computeFitStrength(edge.fitAnalysis),
      // v2 fields
      schemaVersion: edge.schemaVersion || 1,
      fitDimensions: edge.fitDimensions || null,
      fitAnalysis: edge.fitAnalysis || null,
      fitAnalysis: edge.fitAnalysis || null,
      riskAssessment: edge.riskAssessment || null,
      milestones: edge.milestones || null,
      submissionHistory: edge.submissionHistory || null,
    });
  }

  return { nodes: nodes || [], links: links || [] };
}

function serveStaticFile(req, res) {
  // Normalize path: / -> /index.html, /assets/... -> /assets/...
  let filePath = req.url;
  if (filePath === '/') filePath = '/index.html';
  // Remove query string
  filePath = filePath.split('?')[0];
  // Prevent directory traversal
  if (filePath.includes('..')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const fullPath = path.join(DIST_DIR, filePath);
  // Security: ensure path is within DIST_DIR
  if (!fullPath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  
  fs.readFile(fullPath, (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        // Try index.html for SPA routing
        if (filePath !== '/index.html') {
          fs.readFile(path.join(DIST_DIR, 'index.html'), (err2, data2) => {
            if (err2) {
              res.writeHead(404);
              res.end('Not found');
            } else {
              res.writeHead(200, { 'Content-Type': 'text/html' });
              res.end(data2);
            }
          });
        } else {
          res.writeHead(404);
          res.end('Not found');
        }
      } else {
        res.writeHead(500);
        res.end('Internal server error');
      }
      return;
    }
    
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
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
    } else {
      serveStaticFile(req, res);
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