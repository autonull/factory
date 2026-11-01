import { defineConfig } from 'vite';
import fs from 'fs';
import path from 'path';

const DEFAULT_LINK_STRENGTH = 1.0;

function buildGraph() {
  const projDir = path.join(__dirname, '..', 'projects');
  const oppDir = path.join(__dirname, '..', 'opportunities');
  const nodes: any[] = [];
  const links: any[] = [];
  for (const d of fs.readdirSync(projDir, { withFileTypes: true })) {
    if (d.isDirectory()) {
      const f = path.join(projDir, d.name, 'data.json');
      if (fs.existsSync(f)) try { const p = JSON.parse(fs.readFileSync(f,'utf8')); nodes.push({ id:p.id, name:p.name, type:'project', maturity:p.maturity, tags:p.tags||[], description:p.description, repo:p.repo||null }); } catch(e){/*ignore*/}
    }
  }
  const opportunities: any[] = [];
  for (const d of fs.readdirSync(oppDir, { withFileTypes: true })) {
    if (d.isDirectory()) {
      const f = path.join(oppDir, d.name, 'data.json');
      if (fs.existsSync(f)) try { const o = JSON.parse(fs.readFileSync(f,'utf8')); nodes.push({ id:o.id, name:o.name, type:'opportunity', status:o.status, funder:o.funder, deadline:o.deadline, amount:o.amount, currency:o.currency, url:o.url, projects:o.projects||[] }); opportunities.push(o); } catch(e){/*ignore*/}
    }
  }
  const projectIds = new Set(nodes.filter(n => n.type === 'project').map(n => n.id));
  for (const o of opportunities) {
    if (!Array.isArray(o.projects)) continue;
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
        strength = typeof legacyStrengths[slug] === 'number' ? Math.max(0, Math.min(1, legacyStrengths[slug])) : DEFAULT_LINK_STRENGTH;
        reason = legacyReasons[slug] || null;
      }
      links.push({ source: o.id, target: slug, strength, reason, justification, conditions, evidence, gaps, workPackages });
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
