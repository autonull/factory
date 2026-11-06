import { SimpleGraph } from 'spacegraphjs';
import type { GraphSpec, NodeSpec, EdgeSpec } from 'spacegraphjs';

const container = document.getElementById('canvas')!;
const statsEl = document.getElementById('stats')!;
const panel = document.getElementById('panel')!;
const sidebar = document.getElementById('sidebar')!;
const sidebarContent = document.getElementById('sidebar-content')!;
const sidebarClose = document.getElementById('sidebar-close')!;
const btnFit = document.getElementById('btn-fit')!;
const btnLayout = document.getElementById('btn-layout')!;
const btnWhatif = document.getElementById('btn-whatif')!;
const btnProgress = document.getElementById('btn-progress')!;
const btnExport = document.getElementById('btn-export')!;
const layoutSelect = document.getElementById('layout-select') as HTMLSelectElement;
const deadlineCountEl = document.getElementById('deadline-count')!;
const activeCountEl = document.getElementById('active-count')!;
const filterProject = document.getElementById('filter-project') as HTMLInputElement;
const filterOpportunity = document.getElementById('filter-opportunity') as HTMLInputElement;
const filterStatus = document.getElementById('filter-status') as HTMLSelectElement;
const searchInput = document.getElementById('search-input') as HTMLInputElement;

// Progress filter
const progressFilter = document.getElementById('progress-filter')!;
const progressSlider = document.getElementById('progress-slider') as HTMLInputElement;

// What-if panel
const whatifPanel = document.getElementById('whatif-panel')!;
const whatifStrength = document.getElementById('whatif-strength') as HTMLInputElement;
const whatifStrengthVal = document.getElementById('whatif-strength-val')!;
const whatifDeadline = document.getElementById('whatif-deadline') as HTMLInputElement;
const whatifDeadlineVal = document.getElementById('whatif-deadline-val')!;
const whatifProgress = document.getElementById('whatif-progress') as HTMLSelectElement;
const whatifTags = document.getElementById('whatif-tags') as HTMLInputElement;
const whatifApply = document.getElementById('whatif-apply')!;
const whatifClear = document.getElementById('whatif-clear')!;

let sg: Awaited<ReturnType<typeof SimpleGraph.create>> | null = null;
let graphData: { nodes: any[]; links: any[] } = { nodes: [], links: [] };
let selectedNodeId: string | null = null;
let searchTerm = '';
let showProjects = true;
let showOpportunities = true;
let statusFilter = 'all';
let progressFilterValue = 7;

let whatifFilters = {
  minStrength: 0,
  maxDeadline: 180,
  progressStages: ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'] as string[],
  tags: [] as string[],
};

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

const EVIDENCE_COLORS = {
  measured: '#4cbb5b',
  observed: '#2c9ab7',
  hypothesized: '#e6b800',
  asserted: '#d6604d',
};

const FIT_DIMENSIONS = [
  'technicalAlignment',
  'missionAlignment',
  'communityFit',
  'timelineFeasibility',
  'resourceMatch',
  'differentiation',
];

const FIT_DIM_LABELS: Record<string, string> = {
  technicalAlignment: 'Technical',
  missionAlignment: 'Mission',
  communityFit: 'Community',
  timelineFeasibility: 'Timeline',
  resourceMatch: 'Resource',
  differentiation: 'Diff.',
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
      case 'active': return 320;
      case 'prototype': return 280;
      case 'archived': return 240;
      default: return 280;
    }
  } else {
    switch (node.status) {
      case 'awarded': return 360;
      case 'submitted': return 330;
      case 'awaiting': return 300;
      default: return 290;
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

function countEvidenceClasses(differentiators: any[]): Record<string, number> {
  const counts = { measured: 0, observed: 0, hypothesized: 0, asserted: 0 };
  if (differentiators?.length) {
    for (const d of differentiators) {
      const ec = d.evidenceClass;
      if (ec && ec in counts) counts[ec as keyof typeof counts]++;
    }
  }
  return counts;
}

function getEvidenceHtml(node: any): string {
  const counts = countEvidenceClasses(node.differentiators || []);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0) return '';
  
  let html = '<div class="evidence-row">';
  for (const [ec, count] of Object.entries(counts)) {
    if (count > 0) {
      html += `<span class="evidence-badge ${ec}" title="${count} ${ec} claim${count > 1 ? 's' : ''}">${ec[0].toUpperCase()}:${count}</span>`;
    }
  }
  html += '</div>';
  return html;
}

function getFitBarsHtml(fitDimensions: Record<string, number | null> | null | undefined): string {
  if (!fitDimensions) return '';
  const dims = FIT_DIMENSIONS.filter(d => fitDimensions[d] !== null);
  if (dims.length === 0) return '';
  
  let html = '<div class="fit-bars">';
  for (const dim of dims) {
    const val = fitDimensions[dim] || 0;
    const pct = Math.round(val * 100);
    const label = FIT_DIM_LABELS[dim] || dim;
    const color = val >= 0.7 ? '#4cbb5b' : val >= 0.5 ? '#e6b800' : '#d6604d';
    html += `
      <div class="fit-bar" title="${label}: ${pct}%">
        <span class="fit-bar-label">${label}</span>
        <div class="fit-bar-track"><div class="fit-bar-fill" style="width:${pct}%;background:${color}"></div></div>
        <span class="fit-bar-value">${pct}%</span>
      </div>`;
  }
  html += '</div>';
  return html;
}

function buildNodeHtml(node: any, edgeData: any): string {
  const color = getNodeColor(node);
  const isProject = node.type === 'project';
  const isUrgent = !isProject && node.deadline && daysUntil(node.deadline) >= 0 && daysUntil(node.deadline) <= 14;
  const days = !isProject && node.deadline ? daysUntil(node.deadline) : null;
  
  // Count connected edges for this node
  const connectedCount = graphData.links.filter((l: any) => {
    const s = typeof l.source === 'string' ? l.source : l.source?.id;
    const t = typeof l.target === 'string' ? l.target : l.target?.id;
    return s === node.id || t === node.id;
  }).length;

  // Build main content
  let html = `
    <div class="node-root" style="--node-color: ${color};">
      <div class="node-header">
        <span class="node-type-badge">${isProject ? 'PROJECT' : 'OPPORTUNITY'}</span>
        <span class="node-status">${isProject ? node.maturity : node.status}${isUrgent ? ' ⚠' : ''}</span>
      </div>
      <div class="node-title" style="color: ${color};">${node.name}</div>
  `;

  if (isProject) {
    // Project node content
    if (node.tags?.length) {
      html += `<div class="node-tags">${node.tags.slice(0, 6).map((t: string) => `<span class="tag">${t}</span>`).join('')}${node.tags.length > 6 ? `<span class="tag more">+${node.tags.length - 6}</span>` : ''}</div>`;
    }
    if (node.description) {
      html += `<div class="node-desc">${node.description.substring(0, 160)}${node.description.length > 160 ? '…' : ''}</div>`;
    }
    if (node.techStack?.languages?.length) {
      html += `<div class="node-tech">Lang: ${node.techStack.languages.join(', ')}</div>`;
    }
    html += getEvidenceHtml(node);
    html += `
      <div class="node-meta">
        <span>${connectedCount} connection${connectedCount !== 1 ? 's' : ''}</span>
        ${node.repo ? `<span>📁 Repo</span>` : ''}
      </div>
    `;
  } else {
    // Opportunity node content
    html += `<div class="node-funder">${node.funder}</div>`;
    
    const deadlineHtml = isUrgent 
      ? `<span class="deadline urgent">${days}d left — ${formatDate(node.deadline)}</span>`
      : days !== null && days >= 0 
        ? `<span class="deadline">${days}d — ${formatDate(node.deadline)}</span>`
        : `<span class="deadline">${formatDate(node.deadline)}</span>`;
    html += `<div class="node-deadline">${deadlineHtml}</div>`;
    html += `<div class="node-amount">${node.amount?.toLocaleString() ?? 0} ${node.currency ?? ''}</div>`;
    
    // Show fit bars for first connected edge (representative)
    const firstEdge = graphData.links.find((l: any) => {
      const s = typeof l.source === 'string' ? l.source : l.source?.id;
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      return (s === node.id || t === node.id) && l.fitDimensions;
    });
    if (firstEdge?.fitDimensions) {
      html += getFitBarsHtml(firstEdge.fitDimensions);
    }
    
    html += `
      <div class="node-meta">
        <span>${connectedCount} project${connectedCount !== 1 ? 's' : ''}</span>
        ${node.url ? `<span>🔗 Link</span>` : ''}
      </div>
    `;
  }

  // Action buttons
  html += `
      <div class="node-actions">
        <button class="node-btn expand" data-action="expand" data-node="${node.id}" title="Show details in sidebar">□ Details</button>
        <button class="node-btn grow" data-action="grow" data-node="${node.id}" title="Focus + show neighbors">⬤ Grow</button>
        <button class="node-btn pin" data-action="pin" data-node="${node.id}" title="Pin this node">📌 Pin</button>
      </div>
    </div>
  `;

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

  const progressOrder = ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'];

  for (const node of graphData.nodes) {
    if (node.type === 'project' && !showProjects) continue;
    if (node.type === 'opportunity' && !showOpportunities) continue;

    if (statusFilter !== 'all') {
      const nodeStatus = node.type === 'project' ? node.maturity : node.status;
      if (nodeStatus !== statusFilter) continue;
    }

    if (node.type === 'opportunity') {
      const nodeProgress = node.status || 'discovered';
      const progressIdx = progressOrder.indexOf(nodeProgress);
      if (progressIdx > progressFilterValue) continue;
    }

    if (whatifFilters.minStrength > 0) {
      const connectedEdges = graphData.links.filter((l: any) => {
        const s = typeof l.source === 'string' ? l.source : l.source?.id;
        const t = typeof l.target === 'string' ? l.target : l.target?.id;
        return (s === node.id || t === node.id) && (l.strength || 0) >= whatifFilters.minStrength / 100;
      });
      if (connectedEdges.length === 0 && node.type === 'project') continue;
    }

    if (whatifFilters.maxDeadline < 180 && node.type === 'opportunity') {
      const days = daysUntil(node.deadline);
      if (days !== null && days > whatifFilters.maxDeadline) continue;
    }

    if (whatifFilters.progressStages.length < 8 && node.type === 'opportunity') {
      const nodeProgress = node.status || 'discovered';
      if (!whatifFilters.progressStages.includes(nodeProgress)) continue;
    }

    if (whatifFilters.tags.length > 0 && node.type === 'project') {
      const nodeTags = node.tags || [];
      const hasTag = whatifFilters.tags.some((t: string) => nodeTags.some((nt: string) => nt.toLowerCase().includes(t.toLowerCase())));
      if (!hasTag) continue;
    }

    if (searchTerm) {
      const searchable = `${node.name} ${node.description || ''} ${node.tags?.join(' ') || ''} ${node.funder || ''} ${node.projects?.join(' ') || ''}`.toLowerCase();
      if (!searchable.includes(searchTerm.toLowerCase())) continue;
    }

    const color = getNodeColor(node);
    const size = getNodeSize(node);
    const isUrgent = node.type === 'opportunity' && node.deadline && daysUntil(node.deadline) >= 0 && daysUntil(node.deadline) <= 14;

    // Find representative edge for fit dimensions
    const firstEdge = graphData.links.find((l: any) => {
      const s = typeof l.source === 'string' ? l.source : l.source?.id;
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      return (s === node.id || t === node.id) && l.fitDimensions;
    });

    const html = buildNodeHtml(node, firstEdge);

    nodes.push({
      id: node.id,
      type: 'HtmlNode',
      label: node.name,
      position: [0, 0, 0],
      data: {
        html,
        backgroundColor: color + '15',
        borderColor: color,
        color: color,
        width: size,
        height: Math.min(size * 0.9, 500),
        padding: 16,
        borderRadius: 12,
        fontSize: 12,
        lineHeight: 1.4,
        urgent: isUrgent,
        _v2: node,
      },
    } as NodeSpec);
  }

  const visibleNodeIds = new Set(nodes.map(n => n.id));
  for (const link of graphData.links || []) {
    const s = typeof link.source === 'string' ? link.source : (link.source as any)?.id;
    const t = typeof link.target === 'string' ? link.target : (link.target as any)?.id;
    if (s && t && visibleNodeIds.has(s) && visibleNodeIds.has(t)) {
      if (whatifFilters.minStrength > 0 && (link.strength || 0) < whatifFilters.minStrength / 100) continue;

      const sourceNode = graphData.nodes.find((n: any) => n.id === s);
      const targetNode = graphData.nodes.find((n: any) => n.id === t);
      const isProjectToOpp = sourceNode?.type === 'project' && targetNode?.type === 'opportunity';
      
      edges.push({
        id: `${s}-${t}`,
        source: s,
        target: t,
        type: 'Edge',
        data: {
          color: 0x666666,
          thickness: 1 + (link.strength || 0.5) * 2.5,
          opacity: 0.3 + (link.strength || 0.5) * 0.4,
          label: `${Math.round((link.strength || 0.5) * 100)}%`,
          labelColor: '#888',
          fontSize: 10,
          dashed: (link.strength || 1) < 0.6,
          // Arrow from project to opportunity
          directed: isProjectToOpp,
          arrowSize: isProjectToOpp ? 8 : 0,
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
      edge: { color: '#555555' },
    },
    layout: { spacing: 350, iterations: 300, seed: 42 },
    render: { antialias: true, backgroundColor: '#0a0c10' },
  });

  await sg.layoutOnce('ForceLayout', { spacing: 350, iterations: 300, seed: 42, randomize: true, repulsion: 25000, attraction: 0.005, minDistance: 200 } as any);
  sg.fitView(120, 1.5);

  // Wire up events
  btnFit.addEventListener('click', () => sg?.fitView(100, 1.2));
  btnLayout.addEventListener('click', async () => {
    await sg?.layoutOnce('ForceLayout', { spacing: 350, iterations: 300, seed: Date.now(), randomize: true, repulsion: 25000, attraction: 0.005, minDistance: 200 } as any);
    sg?.fitView(100, 1.0);
  });
  layoutSelect.addEventListener('change', async () => {
    const strategy = layoutSelect.value;
    await sg?.layoutOnce(strategy, { spacing: 350, iterations: 300, seed: 42, repulsion: 25000, attraction: 0.005, minDistance: 200 } as any);
    sg?.fitView(100, 1.0);
  });
  sidebarClose.addEventListener('click', () => sidebar.classList.remove('open'));

  // Progress filter
  btnProgress.addEventListener('click', () => progressFilter.classList.toggle('open'));
  progressSlider.addEventListener('input', () => {
    progressFilterValue = parseInt(progressSlider.value);
    rebuildGraph();
  });

  // What-if panel
  btnWhatif.addEventListener('click', () => whatifPanel.classList.toggle('open'));
  whatifStrength.addEventListener('input', () => {
    whatifStrengthVal.textContent = `${whatifStrength.value}%`;
  });
  whatifDeadline.addEventListener('input', () => {
    whatifDeadlineVal.textContent = `${whatifDeadline.value}d`;
  });
  whatifProgress.addEventListener('change', () => {
    const selected = Array.from(whatifProgress.selectedOptions).map(o => o.value);
    whatifFilters.progressStages = selected.length > 0 ? selected : ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'];
  });
  whatifTags.addEventListener('input', () => {
    whatifFilters.tags = whatifTags.value.split(',').map(t => t.trim()).filter(Boolean);
  });
  whatifApply.addEventListener('click', () => {
    whatifFilters.minStrength = parseInt(whatifStrength.value);
    whatifFilters.maxDeadline = parseInt(whatifDeadline.value);
    rebuildGraph();
  });
  whatifClear.addEventListener('click', () => {
    whatifStrength.value = '0';
    whatifStrengthVal.textContent = '0%';
    whatifDeadline.value = '180';
    whatifDeadlineVal.textContent = '180d';
    Array.from(whatifProgress.options).forEach(o => o.selected = true);
    whatifFilters.progressStages = ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'];
    whatifTags.value = '';
    whatifFilters.tags = [];
    whatifFilters.minStrength = 0;
    whatifFilters.maxDeadline = 180;
    rebuildGraph();
  });

  // Export
  btnExport.addEventListener('click', () => {
    const exportData = {
      nodes: graphData.nodes,
      links: graphData.links,
      exportedAt: new Date().toISOString(),
      version: '2.0',
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `grant-workspace-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Handle node action buttons via event delegation on container
  container.addEventListener('click', (e: MouseEvent) => {
    const btn = (e.target as HTMLElement).closest('.node-btn');
    if (!btn) return;
    e.stopPropagation();
    const action = btn.dataset.action;
    const nodeId = btn.dataset.node;
    if (!nodeId) return;
    
    const dataNode = graphData.nodes.find((n: any) => n.id === nodeId);
    if (!dataNode) return;

    switch (action) {
      case 'expand':
        openSidebar(dataNode);
        break;
      case 'grow':
        growNode(nodeId);
        break;
      case 'pin':
        pinNode(nodeId, btn);
        break;
    }
  });

  // Node click -> open sidebar
  sg.events.on('node:click', ({ node }: any) => {
    const dataNode = graphData.nodes.find((n: any) => n.id === node.id);
    if (dataNode) openSidebar(dataNode);
  });

  sg.events.on('background:click', () => {
    sidebar.classList.remove('open');
    selectedNodeId = null;
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      sidebar.classList.remove('open');
      selectedNodeId = null;
      progressFilter.classList.remove('open');
      whatifPanel.classList.remove('open');
      return;
    }
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return;

    switch (e.key.toLowerCase()) {
      case 'f': sg?.fitView(100, 1.2); break;
      case 'l': sg?.layoutOnce('ForceLayout', { spacing: 350, iterations: 300, seed: Date.now(), randomize: true, repulsion: 25000, attraction: 0.005, minDistance: 200 } as any).then(() => sg?.fitView(100, 1.0)); break;
      case 'r': { sg?.layoutOnce('ForceLayout', { spacing: 350, iterations: 300, seed: Date.now(), randomize: true, repulsion: 25000, attraction: 0.005, minDistance: 200 } as any).then(() => sg?.fitView(100, 1.0)); } break;
      case '/': { e.preventDefault(); searchInput?.focus(); } break;
    }
  });

  filterProject?.addEventListener('change', () => { showProjects = filterProject.checked; rebuildGraph(); });
  filterOpportunity?.addEventListener('change', () => { showOpportunities = filterOpportunity.checked; rebuildGraph(); });
  filterStatus?.addEventListener('change', () => { statusFilter = filterStatus.value; rebuildGraph(); });
  searchInput?.addEventListener('input', (e) => { searchTerm = (e.target as HTMLInputElement).value; rebuildGraph(); });

  async function rebuildGraph() {
    if (!sg) return;
    const spec = await buildGraphSpec();
    sg.clear();
    sg.loadSpec(spec).render();
    await sg.layoutOnce('ForceLayout', { spacing: 350, iterations: 300, seed: 42, randomize: true, repulsion: 25000, attraction: 0.005, minDistance: 200 } as any);
    sg.fitView(100, 1.0);
  }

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

  sg.events.on('camera:change', updateStats);
  sg.events.on('zoom:change', updateStats);
  sg.events.on('node:added', updateStats);
  sg.events.on('node:removed', updateStats);
  sg.events.on('edge:added', updateStats);
  sg.events.on('edge:removed', updateStats);

  updateStats();
}

function openSidebar(node: any) {
  selectedNodeId = node.id;
  sidebarContent.innerHTML = buildSidebarContent(node);
  sidebar.classList.add('open');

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

function growNode(nodeId: string) {
  sg?.focusNode(nodeId, 100, 0.8);
  // Could also highlight neighbors here
}

function pinNode(nodeId: string, btn: HTMLElement) {
  const isPinned = btn.classList.toggle('pinned');
  btn.textContent = isPinned ? '📌 Pinned' : '📌 Pin';
  // SpaceGraphJS doesn't have built-in pin, but we could fix position
  const node = sg?.getNode(nodeId);
  if (node) {
    // Fix position by setting velocity to zero
    node.fx = node.x;
    node.fy = node.y;
    node.fz = node.z;
  }
}

function buildSidebarContent(node: any): string {
  const color = getNodeColor(node);
  const isProject = node.type === 'project';
  const days = !isProject && node.deadline ? daysUntil(node.deadline) : null;
  const isUrgent = days !== null && days >= 0 && days <= 14;

  let html = `
    <div class="sidebar-section">
      <div class="sidebar-section-title">${isProject ? 'Project' : 'Opportunity'}</div>
      <div class="sidebar-detail-row">
        <span class="sidebar-detail-label">Name</span>
        <span class="sidebar-detail-value" style="color: ${color}; font-weight: 600;">${node.name}</span>
      </div>
  `;

  if (isProject) {
    html += `
      <div class="sidebar-detail-row"><span class="sidebar-detail-label">Maturity</span><span class="sidebar-detail-value">${node.maturity}</span></div>
      <div class="sidebar-detail-row"><span class="sidebar-detail-label">Tags</span><span class="sidebar-detail-value"><div class="sidebar-tags">${node.tags?.map((t: string) => `<span class="sidebar-tag">${t}</span>`).join('') || '—'}</div></span></div>
    `;
    if (node.techStack?.languages?.length) {
      html += `<div class="sidebar-detail-row"><span class="sidebar-detail-label">Languages</span><span class="sidebar-detail-value">${node.techStack.languages.join(', ')}</span></div>`;
    }
    if (node.techStack?.frameworks?.length) {
      html += `<div class="sidebar-detail-row"><span class="sidebar-detail-label">Frameworks</span><span class="sidebar-detail-value">${node.techStack.frameworks.join(', ')}</span></div>`;
    }
    if (node.description) {
      html += `<div class="sidebar-detail-row"><span class="sidebar-detail-label">Description</span><span class="sidebar-detail-value">${node.description}</span></div>`;
    }
  } else {
    html += `
      <div class="sidebar-detail-row"><span class="sidebar-detail-label">Funder</span><span class="sidebar-detail-value">${node.funder}</span></div>
      <div class="sidebar-detail-row"><span class="sidebar-detail-label">Status</span><span class="sidebar-detail-value">${node.status}</span></div>
      <div class="sidebar-detail-row"><span class="sidebar-detail-label">Deadline</span><span class="sidebar-detail-value">${isUrgent ? `<span class="urgent-badge">${days}d left</span> ` : ''}${formatDate(node.deadline)}</span></div>
      <div class="sidebar-detail-row"><span class="sidebar-detail-label">Amount</span><span class="sidebar-detail-value">${node.amount?.toLocaleString() ?? 0} ${node.currency ?? ''}</span></div>
    `;
    if (node.url) {
      html += `<div class="sidebar-detail-row"><span class="sidebar-detail-label">URL</span><span class="sidebar-detail-value"><a href="${node.url}" target="_blank" style="color:#4db5d6">Open →</a></span></div>`;
    }
  }

  html += `</div>`;

  // Differentiators / Evidence
  if (node.differentiators?.length) {
    html += `<div class="sidebar-section"><div class="sidebar-section-title">Differentiators (Evidence)</div>`;
    html += getEvidenceHtml(node);
    for (const d of node.differentiators) {
      const ec = d.evidenceClass ? `<span class="sidebar-evidence-badge ${d.evidenceClass}">${d.evidenceClass[0].toUpperCase()}</span>` : '';
      html += `<div class="sidebar-diff">${ec} ${d.claim}</div>`;
    }
    html += `</div>`;
  }

  // Fit dimensions for connected edges
  if (!isProject) {
    const connectedEdges = graphData.links.filter((l: any) => {
      const s = typeof l.source === 'string' ? l.source : l.source?.id;
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      return (s === node.id || t === node.id) && l.fitDimensions;
    });
    for (const edge of connectedEdges) {
      const otherId = typeof edge.source === 'string' 
        ? (edge.source === node.id ? edge.target : edge.source)
        : (edge.source?.id === node.id ? edge.target?.id : edge.source?.id);
      const otherNode = graphData.nodes.find((n: any) => n.id === otherId);
      if (otherNode && edge.fitDimensions) {
        html += `
          <div class="sidebar-section">
            <div class="sidebar-section-title">Fit: ${otherNode.name}</div>
            ${getFitBarsHtml(edge.fitDimensions)}
          </div>
        `;
      }
    }
  }

  // Connected nodes
  const connected = graphData.links
    .filter((l: any) => {
      const s = typeof l.source === 'string' ? l.source : l.source?.id;
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      return s === node.id || t === node.id;
    })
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
        html += `<a class="sidebar-link" data-node="${cid}" style="border-left:3px solid ${ccolor}"><span style="color:${ccolor};font-weight:600">${cnode.name}</span> <span style="color:#6a6a8a;font-size:.7rem">${cnode.type}</span></a>`;
      }
    }
    html += `</div></div>`;
  }

  return html;
}

init().catch(console.error);