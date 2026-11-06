import { defineConfig } from 'vite';
import fs from 'fs';
import path from 'path';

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

  if (!fitDimensions || typeof fitDimensions !== 'object') return DEFAULT_LINK_STRENGTH;
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  const vals = dims.map(d => fitDimensions[d]).filter(v => typeof v === 'number');
  if (vals.length === 0) return DEFAULT_LINK_STRENGTH;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.max(0, Math.min(1, avg));
}

const VALID_PROGRESS = new Set(['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed']);

function buildGraph() {
  const projDir = path.join(__dirname, '..', 'projects');
  const oppDir = path.join(__dirname, '..', 'opportunities');
  const edgesDir = path.join(__dirname, '..', 'project_opportunity');
  const nodes: any[] = [];
  const links: any[] = [];

  for (const d of fs.readdirSync(projDir, { withFileTypes: true })) {
    if (d.isDirectory()) {
      const f = path.join(projDir, d.name, 'data.json');
      if (fs.existsSync(f)) try { const p = JSON.parse(fs.readFileSync(f,'utf8')); nodes.push({ id:p.id, name:p.name, type:'project', maturity:p.maturity, tags:p.tags||[], description:p.description, repo:p.repo||null }); } catch(e){/*ignore*/}
    }
  }

  const opportunityIds = new Set();
  for (const d of fs.readdirSync(oppDir, { withFileTypes: true })) {
    if (d.isDirectory()) {
      const f = path.join(oppDir, d.name, 'data.json');
      if (fs.existsSync(f)) try { const o = JSON.parse(fs.readFileSync(f,'utf8')); nodes.push({ id:o.id, name:o.name, type:'opportunity', status:o.status, funder:o.funder, deadline:o.deadline, amount:o.amount, currency:o.currency, url:o.url }); opportunityIds.add(o.id); } catch(e){/*ignore*/}
    }
  }

  const projectIds = new Set(nodes.filter(n => n.type === 'project').map(n => n.id));

  if (fs.existsSync(edgesDir)) {
    for (const d of fs.readdirSync(edgesDir, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name.startsWith('_')) continue;
      const f = path.join(edgesDir, d.name, 'data.json');
      if (!fs.existsSync(f)) continue;
      try {
        const edge = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (!projectIds.has(edge.project) || !opportunityIds.has(edge.opportunity)) continue;
        links.push({
          id: edge.id,
          source: edge.opportunity,
          target: edge.project,
          strength: computeFitStrength(edge.fitAnalysis),
          justification: edge.justification || null,
          fitAnalysis: edge.fitAnalysis || null,
          conditions: edge.conditions || null,
          evidence: edge.evidence || null,
          gaps: edge.gaps || null,
          workPackages: edge.workPackages || null,
          progress: edge.progress && VALID_PROGRESS.has(edge.progress) ? edge.progress : 'discovered',
        });
      } catch(e) {/*ignore*/}
    }
  }

  return { nodes, links };
}

export default defineConfig({
  root: '.',
  server: { port: 5173, strictPort: false, host: '0.0.0.0', allowedHosts: true },
  build: { outDir: 'dist', emptyOutDir: true },
  plugins: [{
    name: 'graph-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/api/data' || req.url === '/api/data/') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(buildGraph())); return; }
        next();
      });
    }
  }]
});