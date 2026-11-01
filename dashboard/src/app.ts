import { SimpleGraph } from 'spacegraphjs';
import type { GraphSpec, NodeSpec, EdgeSpec } from 'spacegraphjs';

const container = document.getElementById('canvas')!;
const tip = document.getElementById('tip')!;
const statsEl = document.getElementById('stats')!;
const panel = document.getElementById('panel')!;
const sidebar = document.getElementById('sidebar')!;
const sidebarContent = document.getElementById('sidebar-content')!;
const sidebarClose = document.getElementById('sidebar-close')!;
const btnFit = document.getElementById('btn-fit')!;
const btnLayout = document.getElementById('btn-layout')!;
const layoutSelect = document.getElementById('layout-select') as HTMLSelectElement;
const deadlineCountEl = document.getElementById('deadline-count')!;
const activeCountEl = document.getElementById('active-count')!;
const filterProject = document.getElementById('filter-project') as HTMLInputElement;
const filterOpportunity = document.getElementById('filter-opportunity') as HTMLInputElement;
const filterStatus = document.getElementById('filter-status') as HTMLSelectElement;
const searchInput = document.getElementById('search-input') as HTMLInputElement;

let sg: Awaited<ReturnType<typeof SimpleGraph.create>> | null = null;
let graphData: { nodes: any[]; links: any[] } = { nodes: [], links: [] };
let selectedNodeId: string | null = null;
let searchTerm = '';
let showProjects = true;
let showOpportunities = true;
let statusFilter = 'all';

// Color schemes
const PROJECT_COLORS = {
  active: '#4cbb5b',
  prototype: '#e6b800',
  archived: '#848484',
};

const OPPORTUNITY_COLORS = {
  drafting: '#d6604d',
  submitted: '#d68c3a',
  awaiting: '#3a9bd5',
  awarded: '#4c9a6d',
  rejected: '#999999',
  discovered: '#6c5ce7',
};

function getNodeColor(node: any): string {
  if (node.type === 'project') {
    return PROJECT_COLORS[node.maturity as keyof typeof PROJECT_COLORS] || '#2c9ab7';
  }
  return OPPORTUNITY_COLORS[node.status as keyof typeof OPPORTUNITY_COLORS] || '#d6604d';
}

function getNodeSize(node: any): number {
  if (node.type === 'project') {
    switch (node.maturity) {
      case 'active': return 280;
      case 'prototype': return 240;
      case 'archived': return 200;
      default: return 240;
    }
  } else {
    switch (node.status) {
      case 'awarded': return 320;
      case 'submitted': return 290;
      case 'awaiting': return 270;
      default: return 260;
    }
  }
}

function formatDate(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return dateStr;
  }
}

function daysUntil(dateStr: string): number {
  try {
    const deadline = new Date(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = deadline.getTime() - today.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  } catch {
    return 999;
  }
}

function getNodeContent(node: any) {
  const isProject = node.type === 'project';
  const color = getNodeColor(node);
  const title = node.name;
  const details: { label: string; value: string }[] = [];

  if (isProject) {
    details.push({ label: 'Type', value: 'Project' });
    details.push({ label: 'Maturity', value: node.maturity ?? 'unknown' });
    if (node.tags?.length) details.push({ label: 'Tags', value: node.tags.join(', ') });
    if (node.description) details.push({ label: 'Description', value: node.description });
    if (node.repo) details.push({ label: 'Repo', value: node.repo });
  } else {
    details.push({ label: 'Type', value: 'Opportunity' });
    details.push({ label: 'Funder', value: node.funder ?? 'unknown' });
    const days = daysUntil(node.deadline);
    const deadlineStr = `${formatDate(node.deadline)} ${days <= 14 && days >= 0 ? `(${days}d)` : days < 0 ? '(past)' : ''}`;
    details.push({ label: 'Deadline', value: deadlineStr });
    details.push({ label: 'Amount', value: `${node.amount?.toLocaleString() ?? 0} ${node.currency ?? ''}` });
    details.push({ label: 'Status', value: node.status });
    if (node.projects?.length) details.push({ label: 'Projects', value: node.projects.join(', ') });
  }

  return {
    label: title,
    type: isProject ? 'project' : 'opportunity',
    color,
    details,
    isProject,
    daysUntil: isProject ? null : daysUntil(node.deadline),
    url: node.url,
    repo: node.repo,
  };
}

function buildTooltipContent(node: any): string {
  const content = getNodeContent(node);
  const urgent = content.daysUntil !== null && content.daysUntil >= 0 && content.daysUntil <= 14;

  let html = `
    <div class="tip-header">
      <div class="tip-title" style="color: ${content.color}">
        ${content.isProject ? '🏗️' : '💰'} ${content.label}
      </div>
    </div>
    <div class="tip-body">
  `;

  for (const row of content.details) {
    html += `
      <div class="tip-row">
        <span class="tip-label">${row.label}</span>
        <span class="tip-value">${row.value}</span>
      </div>
    `;
  }

  if (content.isProject && node.tags?.length) {
    html += `<div class="tip-tags">`;
    for (const tag of node.tags) {
      html += `<span class="tip-tag">${tag}</span>`;
    }
    html += `</div>`;
  }

  if (!content.isProject && content.daysUntil !== null && content.daysUntil <= 14 && content.daysUntil >= 0) {
    html += `<div class="tip-row"><span class="tip-label"></span><span class="urgent-badge">⚠ ${content.daysUntil} days left</span></div>`;
  }

  if (content.url) {
    html += `<a class="tip-link" href="${content.url}" target="_blank" rel="noopener">View Opportunity →</a>`;
  }
  if (content.repo) {
    html += `<a class="tip-link" href="${content.repo}" target="_blank" rel="noopener">Open Repository →</a>`;
  }

  html += `</div>`;
  return html;
}

function buildSidebarContent(node: any): string {
  const content = getNodeContent(node);
  const urgent = content.daysUntil !== null && content.daysUntil >= 0 && content.daysUntil <= 14;

  let html = `
    <div class="sidebar-section">
      <div class="sidebar-section-title">${content.isProject ? 'Project' : 'Opportunity'}</div>
      <div class="sidebar-detail-row">
        <span class="sidebar-detail-label">Name</span>
        <span class="sidebar-detail-value" style="color: ${content.color}; font-weight: 600;">${content.label}</span>
      </div>
  `;

  for (const row of content.details) {
    if (row.label === 'Description' || row.label === 'Projects') continue;
    html += `
      <div class="sidebar-detail-row">
        <span class="sidebar-detail-label">${row.label}</span>
        <span class="sidebar-detail-value">${row.value}</span>
      </div>
    `;
  }

  if (content.isProject && node.description) {
    html += `
      <div class="sidebar-detail-row">
        <span class="sidebar-detail-label">Description</span>
        <span class="sidebar-detail-value">${node.description}</span>
      </div>
    `;
  }

  if (content.isProject && node.tags?.length) {
    html += `
      <div class="sidebar-detail-row">
        <span class="sidebar-detail-label">Tags</span>
        <span class="sidebar-detail-value">
          <div class="sidebar-tags">
            ${node.tags.map((t: string) => `<span class="sidebar-tag">${t}</span>`).join('')}
          </div>
        </span>
      </div>
    `;
  }

  if (!content.isProject && content.daysUntil !== null) {
    const deadlineHtml = urgent
      ? `<span class="urgent-badge">${content.daysUntil}d left</span> ${formatDate(node.deadline)}`
      : formatDate(node.deadline);
    html += `
      <div class="sidebar-detail-row">
        <span class="sidebar-detail-label">Deadline</span>
        <span class="sidebar-detail-value">${deadlineHtml}</span>
      </div>
    `;
  }

  html += `</div>`;

  // Links section
  if (content.url || content.repo || (!content.isProject && node.projects?.length)) {
    html += `
      <div class="sidebar-section">
        <div class="sidebar-section-title">Links</div>
        <div class="sidebar-links">
    `;
    if (content.url) {
      html += `<a class="sidebar-link" href="${content.url}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>Opportunity Page</a>`;
    }
    if (content.repo) {
      html += `<a class="sidebar-link" href="${content.repo}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/></svg>Repository</a>`;
    }
    if (!content.isProject && node.projects?.length) {
      for (const proj of node.projects) {
        html += `<a class="sidebar-link" data-project="${proj}" style="cursor:pointer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>${proj}</a>`;
      }
    }
    html += `</div></div>`;
  }

  // Connected nodes
  const connected = graphData.links
    .filter((l: any) => (typeof l.source === 'string' ? l.source : l.source?.id) === node.id || (typeof l.target === 'string' ? l.target : l.target?.id) === node.id)
    .map((l: any) => typeof l.source === 'string' ? (l.source === node.id ? l.target : l.source) : (l.source?.id === node.id ? l.target?.id : l.source?.id))
    .filter(Boolean);

  if (connected.length) {
    html += `
      <div class="sidebar-section">
        <div class="sidebar-section-title">Connected (${connected.length})</div>
        <div class="sidebar-links">
    `;
    for (const cid of connected) {
      const cnode = graphData.nodes.find((n: any) => n.id === cid);
      if (cnode) {
        const ccolor = getNodeColor(cnode);
        html += `<a class="sidebar-link" data-node="${cid}" style="cursor:pointer;border-left:3px solid ${ccolor}"><span style="color:${ccolor};font-weight:600">${cnode.name}</span> <span style="color:#6a6a8a;font-size:.7rem">${cnode.type}</span></a>`;
      }
    }
    html += `</div></div>`;
  }

  return html;
}

async function buildGraphSpec(): Promise<GraphSpec> {
  const res = await fetch('/api/data');
  graphData = await res.json() as { nodes: any[]; links: any[] };

  const nodes: NodeSpec[] = [];
  const edges: EdgeSpec[] = [];

  // Update header stats
  const projects = graphData.nodes.filter((n: any) => n.type === 'project');
  const opportunities = graphData.nodes.filter((n: any) => n.type === 'opportunity');
  const activeProjects = projects.filter((p: any) => p.maturity === 'active').length;
  const urgentOpportunities = opportunities.filter((o: any) => {
    const days = daysUntil(o.deadline);
    return days >= 0 && days <= 14 && o.status !== 'awarded' && o.status !== 'rejected';
  }).length;

  activeCountEl.textContent = `${activeProjects} Active`;
  if (urgentOpportunities > 0) {
    deadlineCountEl.textContent = `${urgentOpportunities} Due Soon`;
    deadlineCountEl.style.display = 'inline-flex';
  } else {
    deadlineCountEl.style.display = 'none';
  }

  // Build nodes with filtering
  for (const node of graphData.nodes) {
    // Type filter
    if (node.type === 'project' && !showProjects) continue;
    if (node.type === 'opportunity' && !showOpportunities) continue;

    // Status filter
    if (statusFilter !== 'all') {
      const nodeStatus = node.type === 'project' ? node.maturity : node.status;
      if (nodeStatus !== statusFilter) continue;
    }

    // Search filter
    if (searchTerm) {
      const searchable = `${node.name} ${node.description || ''} ${node.tags?.join(' ') || ''} ${node.funder || ''} ${node.projects?.join(' ') || ''}`.toLowerCase();
      if (!searchable.includes(searchTerm.toLowerCase())) continue;
    }

    const color = getNodeColor(node);
    const size = getNodeSize(node);
    const content = getNodeContent(node);

    // Add pulse animation for urgent deadlines
    const isUrgent = node.type === 'opportunity' && content.daysUntil !== null && content.daysUntil >= 0 && content.daysUntil <= 14;

    nodes.push({
      id: node.id,
      type: 'HtmlNode',
      label: content.label,
      position: [0, 0, 0],
      data: {
        html: content.details.map(d => `<div style="display:flex;gap:12px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.08);font-size:12px;"><span style="color:#8a8aa8;min-width:80px;font-weight:500;">${d.label}</span><span style="color:#e8e8ed;word-break:break-word;">${d.value}</span></div>`).join(''),
        backgroundColor: color + '22',
        borderColor: color,
        color: color,
        width: size,
        height: size * 0.65,
        padding: 14,
        borderRadius: 10,
        fontSize: 12,
        lineHeight: 1.4,
        // Custom properties for urgent pulse
        urgent: isUrgent,
      },
    } as NodeSpec);
  }

  // Build edges - only for visible nodes
  const visibleNodeIds = new Set(nodes.map(n => n.id));
  for (const link of graphData.links || []) {
    const s = typeof link.source === 'string' ? link.source : (link.source as any)?.id;
    const t = typeof link.target === 'string' ? link.target : (link.target as any)?.id;
    if (s && t && visibleNodeIds.has(s) && visibleNodeIds.has(t)) {
      edges.push({
        id: `${s}-${t}`,
        source: s,
        target: t,
        type: 'Edge',
        data: {
          color: 0x555555,
          thickness: 1 + (link.strength || 0.5) * 2.5,
          opacity: 0.25 + (link.strength || 0.5) * 0.45,
          label: link.reason ? `${link.reason}` : `${Math.round((link.strength || 0.5) * 100)}%`,
          labelColor: '#777',
          fontSize: 10,
          dashed: (link.strength || 1) < 0.6,
        },
      });
    }
  }

  return { nodes, edges };
}

async function init() {
  const spec = await buildGraphSpec();

  sg = await SimpleGraph.create(container, spec, {
    theme: {
      background: '#0a0c10',
      node: { fill: '#2c9ab7', stroke: '#2c9ab7' },
      edge: { color: '#444444' },
    },
    layout: { spacing: 300, iterations: 300, seed: 42 },
    render: { antialias: true, backgroundColor: '#0a0c10' },
  });

  // SimpleGraph applied initial layout; re-run with full ForceLayout options for better spacing
  await sg.layoutOnce('ForceLayout', { spacing: 300, iterations: 300, seed: 42, randomize: true, repulsion: 20000, attraction: 0.005, minDistance: 150 } as any);
  sg.fitView(100, 1.5);

  // Wire up events
  btnFit.addEventListener('click', () => sg?.fitView(100, 1.2));
  btnLayout.addEventListener('click', async () => {
    await sg?.layoutOnce('ForceLayout', { spacing: 300, iterations: 300, seed: Date.now(), randomize: true, repulsion: 20000, attraction: 0.005, minDistance: 150 } as any);
    sg?.fitView(100, 1.0);
  });
  layoutSelect.addEventListener('change', async () => {
    const strategy = layoutSelect.value;
    await sg?.layoutOnce(strategy, { spacing: 300, iterations: 300, seed: 42, repulsion: 20000, attraction: 0.005, minDistance: 150 } as any);
    sg?.fitView(100, 1.0);
  });
  sidebarClose.addEventListener('click', () => sidebar.classList.remove('open'));

  // Tooltip + sidebar via events
  let hoverNodeId: string | null = null;

  sg.events.on('node:pointerenter', ({ node }: any) => {
    hoverNodeId = node.id;
    const dataNode = graphData.nodes.find((n: any) => n.id === node.id);
    if (dataNode) {
      tip.style.opacity = '1';
      tip.innerHTML = buildTooltipContent(dataNode);
    }
  });

  sg.events.on('node:pointerleave', ({ node }: any) => {
    if (hoverNodeId === node.id) {
      hoverNodeId = null;
      tip.style.opacity = '0';
    }
  });

  sg.events.on('node:click', ({ node }: any) => {
    const dataNode = graphData.nodes.find((n: any) => n.id === node.id);
    if (dataNode) {
      selectedNodeId = node.id;
      sidebarContent.innerHTML = buildSidebarContent(dataNode);
      sidebar.classList.add('open');

      // Handle clicks on sidebar links
      sidebarContent.querySelectorAll('[data-node]').forEach(el => {
        el.addEventListener('click', (ev) => {
          ev.preventDefault();
          const targetId = (ev.currentTarget as HTMLElement).dataset.node!;
          const targetNode = graphData.nodes.find((n: any) => n.id === targetId);
          if (targetNode) {
            sidebarContent.innerHTML = buildSidebarContent(targetNode);
            selectedNodeId = targetId;
            sg?.focusNode(targetId, 80, 0.8);
          }
        });
      });
      sidebarContent.querySelectorAll('[data-project]').forEach(el => {
        el.addEventListener('click', (ev) => {
          ev.preventDefault();
          const targetId = (ev.currentTarget as HTMLElement).dataset.project!;
          const targetNode = graphData.nodes.find((n: any) => n.id === targetId);
          if (targetNode) {
            sidebarContent.innerHTML = buildSidebarContent(targetNode);
            selectedNodeId = targetId;
            sg?.focusNode(targetId, 80, 0.8);
          }
        });
      });
    }
  });

  sg.events.on('background:click', () => {
    sidebar.classList.remove('open');
    selectedNodeId = null;
  });

  // Update tooltip position on pointer move
  container.addEventListener('pointermove', (e: PointerEvent) => {
    if (tip.style.opacity === '1') {
      const rect = container.getBoundingClientRect();
      tip.style.left = `${Math.min(e.clientX + 16, rect.right - 340)}px`;
      tip.style.top = `${Math.min(e.clientY + 8, rect.bottom - 280)}px`;
    }
  });

  // Close sidebar on escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      sidebar.classList.remove('open');
      selectedNodeId = null;
      return;
    }
    // Keyboard shortcuts (when not typing in input)
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return;

    switch (e.key.toLowerCase()) {
      case 'f': sg?.fitView(100, 1.2); break;
      case 'l': sg?.layoutOnce('ForceLayout', { spacing: 300, iterations: 300, seed: Date.now(), randomize: true, repulsion: 20000, attraction: 0.005, minDistance: 150 } as any).then(() => sg?.fitView(100, 1.0)); break;
      case 'r': { sg?.layoutOnce('ForceLayout', { spacing: 300, iterations: 300, seed: Date.now(), randomize: true, repulsion: 20000, attraction: 0.005, minDistance: 150 } as any).then(() => sg?.fitView(100, 1.0)); } break;
      case '/': { e.preventDefault(); searchInput?.focus(); } break;
    }
  });

  // Filter event listeners
  filterProject?.addEventListener('change', () => { showProjects = filterProject.checked; rebuildGraph(); });
  filterOpportunity?.addEventListener('change', () => { showOpportunities = filterOpportunity.checked; rebuildGraph(); });
  filterStatus?.addEventListener('change', () => { statusFilter = filterStatus.value; rebuildGraph(); });
  searchInput?.addEventListener('input', (e) => { searchTerm = (e.target as HTMLInputElement).value; rebuildGraph(); });

  async function rebuildGraph() {
    if (!sg) return;
    const spec = await buildGraphSpec();
    sg.clear();
    sg.loadSpec(spec).render();
    await sg.layoutOnce('ForceLayout', { spacing: 300, iterations: 300, seed: 42, randomize: true, repulsion: 20000, attraction: 0.005, minDistance: 150 } as any);
    sg.fitView(100, 1.0);
  }

  // Stats update
  const updateStats = () => {
    if (sg) {
      statsEl.innerHTML = `
        <span class="stat"><span class="stat-value">${sg.nodeCount}</span> nodes</span>
        <span class="stat-divider">·</span>
        <span class="stat"><span class="stat-value">${sg.edgeCount}</span> links</span>
        <span class="stat-divider">·</span>
        <span class="stat"><span class="stat-value">${sg.renderer.camera.position.z.toFixed(0)}</span> zoom</span>
      `;
    }
  };

  // Update stats on camera change
  sg.events.on('camera:change', updateStats);
  sg.events.on('zoom:change', updateStats);
  sg.events.on('node:added', updateStats);
  sg.events.on('node:removed', updateStats);
  sg.events.on('edge:added', updateStats);
  sg.events.on('edge:removed', updateStats);

  // Initial stats
  updateStats();
}

init().catch(console.error);