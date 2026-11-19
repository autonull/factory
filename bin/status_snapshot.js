const fs = require('fs');
function load(dir) {
  return fs.readdirSync(dir).map(name => {
    const d = JSON.parse(fs.readFileSync(dir + '/' + name + '/data.json', 'utf8'));
    return { name, id: d.id, maturity: d.maturity, tags: d.tags, updated: d.updated, repo: d.repo, differentiators: d.differentiators.length };
  });
}
const projects = load('projects');
const opps = load('opportunities');
const edges = fs.readdirSync('project_opportunity').map(name => {
  const d = JSON.parse(fs.readFileSync('project_opportunity/' + name + '/data.json', 'utf8'));
  return { name, project: d.project, opportunity: d.opportunity, progress: d.progress, updated: d.updated, fit: d.fitAnalysis };
});

const lines = [];
lines.push('=== PROJECTS (' + projects.length + ') ===');
projects.forEach(p => {
  lines.push(p.name + ' — ' + (p.maturity || '?') + ' — ' + (p.updated || '?') + ' — diff:' + (p.differentiators || 0) + ' tags: ' + (p.tags || []).join(', ')));
});
lines.push('');
lines.push('=== OPPORTUNITIES (' + opps.length + ') ===');
opps.forEach(o => {
  lines.push(o.name + ' — status:' + (o.status || '?') + ' — ' + (o.updated || '?') + ' — amount:' + (o.amount || 0) + ' — deadline:' + (o.deadline || '?') + ' — source:' + (o.source || '-') + ' — funding:' + (o.fundingType || '-'));
});
lines.push('');
lines.push('=== EDGES (' + edges.length + ') ===');
edges.forEach(e => {
  lines.push(e.name + ' — ' + (e.project || '?') + ' + ' + (e.opportunity || '?') + ' — progress:' + (e.progress || '?') + ' — updated:' + (e.updated || '?') + ' — fit:' + JSON.stringify(e.fit || {})));
});
console.log(lines.join('\n'));
