import { defineConfig } from 'vite';
import fs from 'fs';
import path from 'path';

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
  for (const d of fs.readdirSync(oppDir, { withFileTypes: true })) {
    if (d.isDirectory()) {
      const f = path.join(oppDir, d.name, 'data.json');
      if (fs.existsSync(f)) try { const o = JSON.parse(fs.readFileSync(f,'utf8')); nodes.push({ id:o.id, name:o.name, type:'opportunity', status:o.status, funder:o.funder, deadline:o.deadline, amount:o.amount, currency:o.currency, url:o.url, projects:o.projects||[] }); o.projects?.forEach((slug:string)=>links.push({source:o.id,target:slug,strength:0.8,reason:null})); } catch(e){/*ignore*/}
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
