/**
 * Grant Workspace — War Room Dashboard
 * Full-screen multi-view dashboard for portfolio management
 */

import { SimpleGraph } from 'spacegraphjs';

// ===== State =====
let graphData = { nodes: [], links: [] };
let sg = null; // Force graph
let tg = null; // Timeline graph
let currentView = 'war-room';
let searchTerm = '';
let sortConfig = { projects: 'updated', opportunities: 'amount' };
let pinnedNodes = new Set();
let filteredProjects = [];
let filteredOpportunities = [];

// DOM Elements
const loadingEl = document.getElementById('loading');
const viewTabs = document.querySelectorAll('.view-tab');
const views = document.querySelectorAll('.view');
const projectsList = document.getElementById('projects-list');
const opportunitiesList = document.getElementById('opportunities-list');
const projectsCount = document.getElementById('projects-count');
const opportunitiesCount = document.getElementById('opportunities-count');
const headerBadges = document.getElementById('header-badges');
const globalSearch = document.getElementById('global-search');
const btnRefresh = document.getElementById('btn-refresh');
const btnExport = document.getElementById('btn-export');
const modalOverlay = document.getElementById('modal-overlay');
const modalClose = document.getElementById('modal-close');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');

// Pipeline stages order
const PROGRESS_ORDER = ['discovered', 'drafting', 'submitted', 'awaiting', 'awarded', 'rejected', 'active', 'completed'];
const PROGRESS_COLORS = {
  discovered: '#6c5ce7',
  drafting: '#d6604d',
  submitted: '#d68c3a',
  awaiting: '#3a9bd5',
  awarded: '#4c9a6d',
  rejected: '#999999',
  active: '#4cbb5b',
  completed: '#2c9ab7',
};

const PROJECT_MATURITY_COLORS = {
  active: '#4cbb5b',
  prototype: '#e6b800',
  archived: '#848484',
};

const EVIDENCE_COLORS = {
  measured: '#4cbb5b',
  observed: '#2c9ab7',
  hypothesized: '#e6b800',
  asserted: '#d6604d',
};

// ===== Utility Functions =====
function formatDate(dateStr) {
  try {
    return new Date(dateStr).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch { return dateStr; }
}

function daysUntil(dateStr) {
  try {
    const deadline = new Date(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.ceil((deadline - today) / 86400000);
  } catch { return 999; }
}

function formatAmount(amount, currency) {
  if (!amount) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 0 }).format(amount);
}

function getEvidenceClasses(diffs) {
  const classes = new Set();
  diffs?.forEach(d => d.evidenceClass && classes.add(d.evidenceClass));
  return classes;
}

function getNodeColor(node) {
  if (node.type === 'project') {
    return PROJECT_MATURITY_COLORS[node.maturity] || '#2c9ab7';
  }
  return PROGRESS_COLORS[node.status] || '#d6604d';
}

function debounce(fn, ms) {
  let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function escapeHtml(str) {
  if (!str) return '';
  const map = { '&': '&', '<': '<', '>': '>', '"': '"', "'": "'" };
  return String(str).replace(/[<>"']/g, c => map[c]);
}

// ===== Data Loading =====
async function loadData() {
  loadingEl.style.display = 'flex';
  try {
    const res = await fetch('/api/data');
    graphData = await res.json();
    console.log('Loaded:', graphData.nodes.length, 'nodes,', graphData.links.length, 'links');
    applyFilters();
    renderAllViews();
    loadingEl.style.display = 'none';
  } catch (err) {
    console.error('Failed to load data:', err);
    loadingEl.textContent = 'Failed to load data';
    loadingEl.style.color = 'var(--danger)';
  }
}

// ===== Filtering & Sorting =====
function applyFilters() {
  const projects = graphData.nodes.filter(n => n.type === 'project');
  const opportunities = graphData.nodes.filter(n => n.type === 'opportunity');

  const search = searchTerm.toLowerCase();
  const matchesSearch = (node) => {
    const haystack = `${node.name} ${node.description || ''} ${node.tags?.join(' ') || ''} ${node.funder || ''} ${node.funderProfile?.priorities?.join(' ') || ''}`.toLowerCase();
    return haystack.includes(search);
  };

  filteredProjects = projects.filter(matchesSearch);
  filteredOpportunities = opportunities.filter(matchesSearch);

  filteredProjects.sort((a, b) => {
    switch (sortConfig.projects) {
      case 'maturity': {
        const order = { active: 0, prototype: 1, archived: 2 };
        return (order[a.maturity] || 3) - (order[b.maturity] || 3);
      }
      case 'name': return a.name.localeCompare(b.name);
      case 'updated': return new Date(b.updated) - new Date(a.updated);
      default: return 0;
    }
  });

  filteredOpportunities.sort((a, b) => {
    switch (sortConfig.opportunities) {
      case 'deadline': return new Date(a.deadline) - new Date(b.deadline);
      case 'status': {
        const order = { awarded: 0, active: 1, awaiting: 2, submitted: 3, drafting: 4, discovered: 5, rejected: 6, completed: 7 };
        return (order[a.status] || 8) - (order[b.status] || 8);
      }
      case 'amount': return (b.amount || 0) - (a.amount || 0);
      default: return 0;
    }
  });

  updateHeaderBadges();
}

function updateHeaderBadges() {
  const activeProjects = filteredProjects.filter(p => p.maturity === 'active').length;
  const urgentOps = filteredOpportunities.filter(o => {
    const d = daysUntil(o.deadline);
    return d >= 0 && d <= 14 && !['awarded', 'rejected', 'completed'].includes(o.status);
  }).length;

  headerBadges.innerHTML = `
    <span class="badge active">${activeProjects} Active Projects</span>
    ${urgentOps > 0 ? `<span class="badge urgent">${urgentOps} Due ≤14d</span>` : ''}
    <span class="badge">${filteredProjects.length} Projects</span>
    <span class="badge">${filteredOpportunities.length} Opportunities</span>
    <span class="badge">${graphData.links.length} Edges</span>
  `;

  projectsCount.textContent = filteredProjects.length;
  opportunitiesCount.textContent = filteredOpportunities.length;
}

// ===== Card Rendering =====
function createProjectCard(project) {
  const color = getNodeColor(project);
  const isPinned = pinnedNodes.has(project.id);
  const connectedCount = graphData.links.filter(l => {
    const s = typeof l.source === 'string' ? l.source : l.source?.id;
    const t = typeof l.target === 'string' ? l.target : l.target?.id;
    return s === project.id || t === project.id;
  }).length;
  const evidenceClasses = getEvidenceClasses(project.differentiators);

  const statusClass = `card ${project.maturity}${isPinned ? ' pinned' : ''}`;

  return `
    <article class="${statusClass}" data-id="${project.id}" data-type="project" style="--card-accent: ${color};">
      <div class="card-header">
        <div>
          <span class="card-type">Project</span>
          <h3 class="card-title" style="color: ${color};">${escapeHtml(project.name)}</h3>
        </div>
        <div class="card-status">
          <span class="status-badge" style="background: ${color};">${project.maturity}</span>
        </div>
      </div>
      <div class="card-body">
        <div class="card-field full">
          <span class="card-field-label">Description</span>
          <span class="card-field-value">${escapeHtml(project.description?.substring(0, 200) || '—')}${project.description?.length > 200 ? '…' : ''}</span>
        </div>
        <div class="card-field">
          <span class="card-field-label">Maturity</span>
          <span class="card-field-value">${project.maturity}</span>
        </div>
        <div class="card-field">
          <span class="card-field-label">Updated</span>
          <span class="card-field-value">${formatDate(project.updated)}</span>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Tech Stack</span>
          <span class="card-field-value">
            ${project.techStack?.languages?.join(', ') || '—'}
            ${project.techStack?.frameworks?.length ? ` · ${project.techStack.frameworks.join(', ')}` : ''}
          </span>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Tags</span>
          <div class="tag-row">
            ${project.tags?.slice(0, 6).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('') || '<span class="tag">—</span>'}
            ${project.tags?.length > 6 ? `<span class="tag more">+${project.tags.length - 6} more</span>` : ''}
          </div>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Evidence</span>
          <div class="evidence-row">
            ${[...evidenceClasses].map(ec => `<span class="evidence-badge ${ec}">${ec[0].toUpperCase()}</span>`).join('') || '<span style="color:var(--text-muted);font-size:0.65rem">No differentiators</span>'}
          </div>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Top Differentiators</span>
          <div class="diff-preview">
            ${project.differentiators?.slice(0, 3).map(d => `
              <div class="diff-item">
                ${d.evidenceClass ? `<span class="evidence-badge ${d.evidenceClass}">${d.evidenceClass[0].toUpperCase()}</span>` : ''}
                <span>${escapeHtml(d.claim.substring(0, 100))}${d.claim.length > 100 ? '…' : ''}</span>
              </div>
            `).join('') || '<span style="color:var(--text-muted);font-size:0.65rem">None</span>'}
          </div>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Connections</span>
          <div class="connections">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            <span>${connectedCount} edge${connectedCount !== 1 ? 's' : ''}</span>
            ${project.dependsOn?.length ? ` · Depends on: ${project.dependsOn.join(', ')}` : ''}
            ${project.dependedBy?.length ? ` · Required by: ${project.dependedBy.join(', ')}` : ''}
          </div>
        </div>
      </div>
      <div class="card-actions">
        <button class="card-btn primary" data-action="details" data-id="${project.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
          Details
        </button>
        <button class="card-btn${isPinned ? ' pinned' : ''}" data-action="pin" data-id="${project.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 17v5"/><path d="M19 14v1"/><path d="M5 14v1"/><path d="M9 10a7 7 0 0 1 7-7c3.5 0 5 3 7 4"/><path d="M15 10a5 5 0 0 1 0 10"/></svg>
          ${isPinned ? 'Pinned' : 'Pin'}
        </button>
        <button class="card-btn" data-action="graph-focus" data-id="${project.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>
          Focus Graph
        </button>
      </div>
    </article>
  `;
}

function createOpportunityCard(opp) {
  const color = getNodeColor(opp);
  const isPinned = pinnedNodes.has(opp.id);
  const days = daysUntil(opp.deadline);
  const isUrgent = days >= 0 && days <= 14 && !['awarded', 'rejected', 'completed'].includes(opp.status);
  const connectedCount = graphData.links.filter(l => {
    const s = typeof l.source === 'string' ? l.source : l.source?.id;
    const t = typeof l.target === 'string' ? l.target : l.target?.id;
    return s === opp.id || t === opp.id;
  }).length;
  const progressIdx = PROGRESS_ORDER.indexOf(opp.status);
  const progressPct = Math.max(0, Math.min(100, ((progressIdx + 1) / PROGRESS_ORDER.length) * 100));

  const statusClass = `card ${opp.status}${isPinned ? ' pinned' : ''}${isUrgent ? ' urgent' : ''}`;

  let eligibilityHtml = '';
  if (opp.funderProfile?.eligibility) {
    const elig = opp.funderProfile.eligibility;
    const blockers = [];
    if (elig.entityRequired && (opp.funder?.toLowerCase().includes('nsf') || opp.funder?.toLowerCase().includes('doe') || opp.funder?.toLowerCase().includes('sbir'))) blockers.push('US entity');
    if (elig.euEntityPreferred && opp.funder?.toLowerCase().includes('ngi')) blockers.push('EU entity');
    if (blockers.length) {
      eligibilityHtml = `<span class="eligibility-badge blocker" style="background:rgba(214,96,77,0.15);color:var(--danger);border-color:rgba(214,96,77,0.35);padding:2px 8px;border-radius:999px;font-size:0.55rem;font-weight:700;">🔴 ${blockers.join('/')}</span>`;
    } else {
      eligibilityHtml = `<span class="eligibility-badge ok" style="background:rgba(76,187,91,0.15);color:var(--success);border-color:rgba(76,187,91,0.35);padding:2px 8px;border-radius:999px;font-size:0.55rem;font-weight:700;">🟢 No blockers</span>`;
    }
  }

  return `
    <article class="${statusClass}" data-id="${opp.id}" data-type="opportunity" style="--card-accent: ${color};">
      <div class="card-header">
        <div>
          <span class="card-type">Opportunity</span>
          <h3 class="card-title" style="color: ${color};">${escapeHtml(opp.name)}</h3>
        </div>
        <div class="card-status">
          ${isUrgent ? '<span class="urgent-indicator" title="Deadline within 14 days"></span>' : ''}
          <span class="status-badge" style="background: ${color};">${opp.status}</span>
        </div>
      </div>
      <div class="card-body">
        <div class="card-field full">
          <span class="card-field-label">Funder</span>
          <span class="card-field-value">${escapeHtml(opp.funder)}</span>
        </div>
        <div class="card-field">
          <span class="card-field-label">Deadline</span>
          <span class="card-field-value">
            ${days >= 0 ? `${days}d — ${formatDate(opp.deadline)}` : `Passed: ${formatDate(opp.deadline)}`}
          </span>
        </div>
        <div class="card-field">
          <span class="card-field-label">Amount</span>
          <span class="card-field-value mono">${formatAmount(opp.amount, opp.currency)}</span>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Progress</span>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${progressPct}%; background: ${color};"></div>
          </div>
          <div class="progress-labels">
            ${PROGRESS_ORDER.map((p, i) => `<span style="color:${i <= progressIdx ? PROGRESS_COLORS[p] : 'var(--text-muted)'}">${p.substring(0,3)}</span>`).join('')}
          </div>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Strategic Fit</span>
          <span class="card-field-value">
            ${opp.strategicFitTags?.slice(0, 4).map(t => `<span class="tag primary">${escapeHtml(t)}</span>`).join('') || '<span style="color:var(--text-muted)">—</span>'}
            ${opp.strategicFitTags?.length > 4 ? `<span class="tag more">+${opp.strategicFitTags.length - 4}</span>` : ''}
          </span>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Eligibility</span>
          <span class="card-field-value">${eligibilityHtml || '<span style="color:var(--text-muted)">Not specified</span>'}</span>
        </div>
        <div class="card-field full">
          <span class="card-field-label">Connections</span>
          <div class="connections">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            <span>${connectedCount} project${connectedCount !== 1 ? 's' : ''}</span>
          </div>
        </div>
      </div>
      <div class="card-actions">
        <button class="card-btn primary" data-action="details" data-id="${opp.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
          Details
        </button>
        <button class="card-btn${isPinned ? ' pinned' : ''}" data-action="pin" data-id="${opp.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 17v5"/><path d="M19 14v1"/><path d="M5 14v1"/><path d="M9 10a7 7 0 0 1 7-7c3.5 0 5 3 7 4"/><path d="M15 10a5 5 0 0 1 0 10"/></svg>
          ${isPinned ? 'Pinned' : 'Pin'}
        </button>
        <button class="card-btn" data-action="graph-focus" data-id="${opp.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>
          Focus Graph
        </button>
      </div>
    </article>
  `;
}

// ===== View Rendering =====
function renderWarRoom() {
  projectsList.innerHTML = filteredProjects.map(createProjectCard).join('');
  opportunitiesList.innerHTML = filteredOpportunities.map(createOpportunityCard).join('');

  document.querySelectorAll('#projects-list .card-btn, #opportunities-list .card-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      if (action === 'details') openModal(id);
      else if (action === 'pin') togglePin(id, btn);
      else if (action === 'graph-focus') { switchView('force-graph'); setTimeout(() => focusGraphNode(id), 100); }
    });
  });

  document.querySelectorAll('.card').forEach(card => {
    card.addEventListener('click', () => openModal(card.dataset.id));
  });
}

function renderPipeline() {
  const stagesEl = document.getElementById('pipeline-stages');
  if (!stagesEl) return;

  const stageMap = {};
  PROGRESS_ORDER.forEach(p => stageMap[p] = []);

  graphData.links.forEach(edge => {
    const progress = edge.progress || 'discovered';
    if (stageMap[progress]) stageMap[progress].push(edge);
  });

  stagesEl.innerHTML = PROGRESS_ORDER.map(progress => {
    const edges = stageMap[progress];
    const color = PROGRESS_COLORS[progress];
    return `
      <section class="pipeline-stage" style="--card-accent: ${color};">
        <header class="pipeline-stage-header">
          <div class="pipeline-stage-title" style="color: ${color};">
            ${progress.charAt(0).toUpperCase() + progress.slice(1)}
            <span class="pipeline-stage-count">${edges.length}</span>
          </div>
        </header>
        <div class="pipeline-stage-list">
          ${edges.map(edge => {
            const project = graphData.nodes.find(n => n.id === edge.project);
            const opportunity = graphData.nodes.find(n => n.id === edge.opportunity);
            if (!project || !opportunity) return '';
            const fitPct = Math.round((edge.strength || 0) * 100);
            return `
              <div class="pipeline-mini-card" data-edge="${edge.id}" style="--card-accent: ${color};">
                <div class="pipeline-mini-title">${escapeHtml(project.name)} → ${escapeHtml(opportunity.name)}</div>
                <div class="pipeline-mini-meta">
                  <span>${fitPct}% fit</span>
                  <span>${escapeHtml(opportunity.funder)}</span>
                  <span>${formatAmount(opportunity.amount, opportunity.currency)}</span>
                </div>
              </div>
            `;
          }).join('') || '<div style="padding:12px;color:var(--text-muted);font-size:0.7rem;text-align:center">No edges</div>'}
        </div>
      </section>
    `;
  }).join('');

  document.querySelectorAll('.pipeline-mini-card').forEach(card => {
    card.addEventListener('click', () => openEdgeModal(card.dataset.edge));
  });
}

function renderHeatmap() {
  const gridEl = document.getElementById('heatmap-grid');
  if (!gridEl) return;

  const projects = graphData.nodes.filter(n => n.type === 'project');
  const opportunities = graphData.nodes.filter(n => n.type === 'opportunity');

  // Build fit matrix from edges
  const fitMatrix = {};
  graphData.links.forEach(edge => {
    fitMatrix[`${edge.project}--${edge.opportunity}`] = edge;
  });

  // Show ALL project-opportunity pairs, with fit score if connected, or "no edge" if not
  gridEl.innerHTML = projects.map(project => {
    const color = getNodeColor(project);
    return opportunities.map(opp => {
      const key = `${project.id}--${opp.id}`;
      const edge = fitMatrix[key];
      const isConnected = !!edge;

      let fitPct = 0;
      let fitColor = 'var(--text-muted)';
      let dims = {};
      let progress = 'none';
      let riskCount = 0;
      let milestoneCount = 0;

      if (isConnected) {
        fitPct = Math.round((edge.strength || 0) * 100);
        fitColor = fitPct >= 75 ? 'var(--success)' : fitPct >= 50 ? 'var(--warn)' : fitPct >= 25 ? '#d68c3a' : 'var(--danger)';
        dims = edge.fitAnalysis || edge.fitDimensions || {};
        progress = edge.progress?.toUpperCase() || 'DISCOVERED';
        riskCount = edge.riskAssessment?.length || 0;
        milestoneCount = edge.milestones?.length || 0;
      }

      const dimLabels = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
      const dimShort = ['Technical', 'Mission', 'Community', 'Timeline', 'Resource', 'Diff.'];

      return `
        <article class="heatmap-cell${!isConnected ? ' unconnected' : ''}" style="--card-accent: ${fitColor};" data-project="${project.id}" data-opportunity="${opp.id}">
          <div class="heatmap-cell-header">
            <div class="heatmap-cell-title" style="color: ${color};">${escapeHtml(project.name)} <span style="color:var(--text-muted);font-weight:400">×</span> ${escapeHtml(opp.name)}</div>
            <div class="heatmap-fit" style="color: ${fitColor};">${isConnected ? fitPct + '%' : '—'}</div>
          </div>
          <div class="heatmap-dims">
            ${dimLabels.map((dim, i) => {
              const d = dims[dim];
              const ec = d?.evidenceClass || 'asserted';
              const weight = { measured: 100, observed: 75, hypothesized: 50, asserted: 25 }[ec] || 0;
              return `
                <div class="heatmap-dim">
                  <div class="heatmap-dim-label">${dimShort[i]}</div>
                  <div class="heatmap-dim-bar"><div class="heatmap-dim-fill" style="width: ${weight}%; background: ${isConnected ? EVIDENCE_COLORS[ec] : 'var(--border)'};"></div></div>
                </div>
              `;
            }).join('')}
          </div>
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);font-size:0.65rem;color:var(--text-dim);display:flex;gap:12px;flex-wrap:wrap">
            <span>Progress: <strong>${progress}</strong></span>
            <span>Risks: <strong>${riskCount}</strong></span>
            <span>Milestones: <strong>${milestoneCount}</strong></span>
          </div>
        </article>
      `;
    }).join('');
  }).join('');

  // Click -> edge modal
  document.querySelectorAll('.heatmap-cell:not(.unconnected)').forEach(cell => {
    cell.addEventListener('click', () => {
      const projectId = cell.dataset.project;
      const opportunityId = cell.dataset.opportunity;
      const edge = graphData.links.find(e => e.project === projectId && e.opportunity === opportunityId);
      if (edge) openEdgeModal(edge.id);
    });
  });
}

function renderTimeline() {
  if (tg) return; // Already initialized
  initTimelineGraph();
}

// ===== Force Graph =====
function renderForceGraph() {
  if (sg) return;
  initForceGraph();
}

function renderAllViews() {
  renderWarRoom();
  renderPipeline();
  renderHeatmap();
  renderTimeline();
}

async function initForceGraph() {
  const container = document.getElementById('graph-canvas');
  if (!container) return;

  const spec = buildGraphSpec();
  sg = await SimpleGraph.create(container, spec, {
    theme: {
      background: '#0a0c10',
      node: { fill: '#2c9ab7', stroke: '#2c9ab7' },
      edge: { color: '#555555' },
    },
    layout: { spacing: 350, iterations: 300, seed: 42 },
    render: { antialias: true, backgroundColor: '#0a0c10' },
  });

  await sg.layoutOnce('ForceLayout', { spacing: 350, iterations: 300, seed: 42, randomize: true, repulsion: 25000, attraction: 0.005, minDistance: 200 });
  sg.fitView(120, 1.5);

  document.getElementById('graph-fit').addEventListener('click', () => sg?.fitView(100, 1.2));
  document.getElementById('graph-relayout').addEventListener('click', async () => {
    await sg?.layoutOnce('ForceLayout', { spacing: 350, iterations: 300, seed: Date.now(), randomize: true, repulsion: 25000, attraction: 0.005, minDistance: 200 });
    sg?.fitView(100, 1.0);
  });
  document.getElementById('graph-layout').addEventListener('change', async (e) => {
    const strategy = e.target.value;
    await sg?.layoutOnce(strategy, { spacing: 350, iterations: 300, seed: 42, repulsion: 25000, attraction: 0.005, minDistance: 200 });
    sg?.fitView(100, 1.0);
  });

  sg.events.on('node:click', ({ node }) => {
    const dataNode = graphData.nodes.find(n => n.id === node.id);
    if (dataNode) openModal(dataNode.id);
  });

  sg.events.on('background:click', () => closeModal());

  const updateStats = () => {
    if (sg) {
      document.getElementById('graph-nodes').textContent = sg.nodeCount;
      document.getElementById('graph-edges').textContent = sg.edgeCount;
      document.getElementById('graph-zoom').textContent = Math.round(sg.renderer.camera.zoom * 100);
    }
  };
  sg.events.on('camera:change', updateStats);
  sg.events.on('zoom:change', updateStats);
  updateStats();
}

// ===== Timeline Graph (SpaceGraphJS) =====
async function initTimelineGraph() {
  const container = document.getElementById('timeline-canvas');
  if (!container) return;

  const spec = buildTimelineSpec();
  tg = await SimpleGraph.create(container, spec, {
    theme: {
      background: '#0a0c10',
      node: { fill: '#2c9ab7', stroke: '#2c9ab7' },
      edge: { color: '#555555' },
    },
    layout: { spacing: 400, iterations: 200, seed: 42 },
    render: { antialias: true, backgroundColor: '#0a0c10' },
  });

  // Start with TreeLayout (timeline) - root at center, opportunities branch by date
  await tg.layoutOnce('TreeLayout', { spacing: 400, iterations: 200, seed: 42, rootId: 'timeline-root', direction: 'horizontal', layerGap: 300, siblingGap: 150 });
  tg.fitView(100, 1.2);

  document.getElementById('timeline-fit').addEventListener('click', () => tg?.fitView(100, 1.2));
  document.getElementById('timeline-relayout').addEventListener('click', async () => {
    await tg?.layoutOnce('TreeLayout', { spacing: 400, iterations: 200, seed: Date.now(), rootId: 'timeline-root', direction: 'horizontal', layerGap: 300, siblingGap: 150 });
    tg?.fitView(100, 1.0);
  });
  document.getElementById('timeline-layout').addEventListener('change', async (e) => {
    const strategy = e.target.value;
    const showEdges = document.getElementById('timeline-show-edges').checked;
    if (strategy === 'TreeLayout') {
      await tg?.layoutOnce('TreeLayout', { spacing: 400, iterations: 200, seed: 42, rootId: 'timeline-root', direction: 'horizontal', layerGap: 300, siblingGap: 150 });
    } else {
      await tg?.layoutOnce(strategy, { spacing: 350, iterations: 300, seed: 42, repulsion: 25000, attraction: 0.005, minDistance: 200 });
    }
    tg?.fitView(100, 1.0);
  });
  document.getElementById('timeline-show-edges').addEventListener('change', (e) => {
    const show = e.target.checked;
    tg?.edges.forEach(edge => {
      edge.data.opacity = show ? edge.data._opacity : 0;
    });
    tg?.render();
  });

  tg.events.on('node:click', ({ node }) => {
    const dataNode = graphData.nodes.find(n => n.id === node.id);
    if (dataNode) openModal(dataNode.id);
  });

  tg.events.on('background:click', () => closeModal());

  const updateStats = () => {
    if (tg) {
      document.getElementById('timeline-nodes').textContent = tg.nodeCount;
      document.getElementById('timeline-edges').textContent = tg.edgeCount;
      document.getElementById('timeline-zoom').textContent = Math.round(tg.renderer.camera.zoom * 100);
    }
  };
  tg.events.on('camera:change', updateStats);
  tg.events.on('zoom:change', updateStats);
  updateStats();
}

function buildTimelineSpec() {
  const nodes = [];
  const edges = [];

  // Root node for timeline (invisible anchor)
  nodes.push({
    id: 'timeline-root',
    type: 'HtmlNode',
    label: 'Timeline',
    position: [0, 0, 0],
    data: {
      html: '<div style="opacity:0">Timeline Root</div>',
      width: 1, height: 1, opacity: 0,
      backgroundColor: 'transparent', borderColor: 'transparent',
    },
  });

  // Add opportunity nodes as event nodes on timeline
  // Position them by date along X axis
  const opportunities = [...filteredOpportunities].sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  opportunities.forEach((opp, i) => {
    const deadline = new Date(opp.deadline);
    const daysDiff = Math.ceil((deadline - today) / 86400000);
    const color = getNodeColor(opp);
    const isUrgent = daysDiff >= 0 && daysDiff <= 14 && !['awarded', 'rejected', 'completed'].includes(opp.status);

    // X position based on deadline (normalized)
    const xPos = Math.max(-2000, Math.min(2000, daysDiff * 8)); // ~8px per day
    const yPos = (i % 2 === 0 ? 1 : -1) * (150 + (i % 3) * 100); // Stagger vertically

    const connectedCount = graphData.links.filter(l => {
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      return t === opp.id;
    }).length;

    const html = `
      <div class="node-root" style="--node-color: ${color};">
        <div class="node-header">
          <span class="node-type-badge">OPPORTUNITY</span>
          <span class="node-status">${opp.status}${isUrgent ? ' ⚠' : ''}</span>
        </div>
        <div class="node-title" style="color: ${color};">${escapeHtml(opp.name)}</div>
        <div class="node-funder">${escapeHtml(opp.funder)}</div>
        <div class="node-deadline">
          ${isUrgent
            ? `<span class="deadline urgent">${daysDiff}d left — ${formatDate(opp.deadline)}</span>`
            : daysDiff >= 0
              ? `<span class="deadline">${daysDiff}d — ${formatDate(opp.deadline)}</span>`
              : `<span class="deadline">${formatDate(opp.deadline)} (passed)</span>`}
        </div>
        <div class="node-amount">${formatAmount(opp.amount, opp.currency)}</div>
        <div class="node-meta"><span>${connectedCount} project${connectedCount !== 1 ? 's' : ''}</span></div>
        <div class="node-actions">
          <button class="node-btn expand" data-action="expand" data-node="${opp.id}">□ Details</button>
          <button class="node-btn grow" data-action="grow" data-node="${opp.id}">⬤ Focus</button>
        </div>
      </div>
    `;

    nodes.push({
      id: opp.id,
      type: 'HtmlNode',
      label: opp.name,
      position: [xPos, yPos, 0],
      data: {
        html,
        backgroundColor: color + '15',
        borderColor: color,
        color: color,
        width: 300,
        height: 280,
        padding: 12,
        borderRadius: 10,
        fontSize: 11,
        lineHeight: 1.35,
        _v2: opp,
      },
    });

    // Edge from root to opportunity
    edges.push({
      id: `timeline-root-${opp.id}`,
      source: 'timeline-root',
      target: opp.id,
      type: 'Edge',
      data: {
        color: 0x444444,
        thickness: 1,
        opacity: 0.3,
        _opacity: 0.3,
        directed: false,
      },
    });

    // Edges to connected projects
    graphData.links
      .filter(l => {
        const t = typeof l.target === 'string' ? l.target : l.target?.id;
        return t === opp.id;
      })
      .forEach(l => {
        const s = typeof l.source === 'string' ? l.source : l.source?.id;
        const project = graphData.nodes.find(n => n.id === s);
        if (!project) return;
        const progIdx = PROGRESS_ORDER.indexOf(l.progress || 'discovered');
        const thickness = 1 + (progIdx / (PROGRESS_ORDER.length - 1)) * 2;
        edges.push({
          id: `${s}-${opp.id}`,
          source: s,
          target: opp.id,
          type: 'Edge',
          data: {
            color: 0x666666,
            thickness,
            opacity: 0.4,
            _opacity: 0.4,
            label: l.progress?.toUpperCase() || 'DISCOVERED',
            labelColor: '#888',
            fontSize: 9,
            directed: true,
            arrowSize: 6,
          },
        });
      });
  });

  // Add project nodes (connected to their opportunities)
  const connectedProjectIds = new Set();
  graphData.links.forEach(l => {
    const t = typeof l.target === 'string' ? l.target : l.target?.id;
    const s = typeof l.source === 'string' ? l.source : l.source?.id;
    if (opportunities.some(o => o.id === t)) connectedProjectIds.add(s);
  });

  connectedProjectIds.forEach(pid => {
    const project = graphData.nodes.find(n => n.id === pid);
    if (!project) return;

    const color = getNodeColor(project);
    const connectedOpps = graphData.links
      .filter(l => {
        const s = typeof l.source === 'string' ? l.source : l.source?.id;
        return s === project.id;
      })
      .map(l => {
        const t = typeof l.target === 'string' ? l.target : l.target?.id;
        return opportunities.find(o => o.id === t);
      })
      .filter(Boolean);

    // Position project nodes near their connected opportunities
    const avgX = connectedOpps.length > 0
      ? connectedOpps.reduce((sum, o) => sum + (Math.max(-2000, Math.min(2000, Math.ceil((new Date(o.deadline) - today) / 86400000) * 8))), 0) / connectedOpps.length
      : 0;
    const avgY = connectedOpps.length > 0
      ? connectedOpps.reduce((sum, o, i) => sum + ((opportunities.indexOf(o) % 2 === 0 ? 1 : -1) * (150 + (opportunities.indexOf(o) % 3) * 100)), 0) / connectedOpps.length
      : 0;

    const html = buildGraphNodeHtml(project, graphData.links.filter(l => {
      const s = typeof l.source === 'string' ? l.source : l.source?.id;
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      return s === project.id || t === project.id;
    }).length, color);

    nodes.push({
      id: project.id,
      type: 'HtmlNode',
      label: project.name,
      position: [avgX - 500, avgY, 0], // Offset left of opportunities
      data: {
        html,
        backgroundColor: color + '15',
        borderColor: color,
        color: color,
        width: 280,
        height: Math.min(280 * 0.9, 450),
        padding: 12,
        borderRadius: 10,
        fontSize: 11,
        lineHeight: 1.35,
        _v2: project,
      },
    });
  });

  return { nodes, edges };
}

function buildGraphSpec() {
  const nodes = [];
  const edges = [];

  const visibleProjects = filteredProjects;
  const visibleOpportunities = filteredOpportunities;
  const visibleNodeIds = new Set([...visibleProjects, ...visibleOpportunities].map(n => n.id));

  for (const node of [...visibleProjects, ...visibleOpportunities]) {
    const color = getNodeColor(node);
    const isProject = node.type === 'project';
    const size = isProject
      ? (node.maturity === 'active' ? 320 : node.maturity === 'prototype' ? 280 : 240)
      : (['awarded', 'submitted', 'awaiting'].includes(node.status) ? 330 : 290);

    const connectedCount = graphData.links.filter(l => {
      const s = typeof l.source === 'string' ? l.source : l.source?.id;
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      return s === node.id || t === node.id;
    }).length;

    const html = buildGraphNodeHtml(node, connectedCount, color);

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
        _v2: node,
      },
    });
  }

  for (const link of graphData.links) {
    const s = typeof link.source === 'string' ? link.source : link.source?.id;
    const t = typeof link.target === 'string' ? link.target : link.target?.id;
    if (visibleNodeIds.has(s) && visibleNodeIds.has(t)) {
      const sourceNode = graphData.nodes.find(n => n.id === s);
      const targetNode = graphData.nodes.find(n => n.id === t);
      const isProjectToOpp = sourceNode?.type === 'project' && targetNode?.type === 'opportunity';
      const progIdx = PROGRESS_ORDER.indexOf(link.progress || 'discovered');
      const thickness = 1 + (progIdx / (PROGRESS_ORDER.length - 1)) * 3;
      const opacity = 0.3 + (progIdx / (PROGRESS_ORDER.length - 1)) * 0.5;

      edges.push({
        id: `${s}-${t}`,
        source: s,
        target: t,
        type: 'Edge',
        data: {
          color: 0x666666,
          thickness,
          opacity,
          label: link.progress?.toUpperCase() || 'DISCOVERED',
          labelColor: '#888',
          fontSize: 10,
          dashed: (link.progress || 'discovered') === 'discovered',
          directed: isProjectToOpp,
          arrowSize: isProjectToOpp ? 8 : 0,
        },
      });
    }
  }

  return { nodes, edges };
}

function buildGraphNodeHtml(node, connectedCount, color) {
  const isProject = node.type === 'project';
  const days = !isProject && node.deadline ? daysUntil(node.deadline) : null;
  const isUrgent = days !== null && days >= 0 && days <= 14;
  const evidenceClasses = getEvidenceClasses(node.differentiators);

  let html = `
    <div class="node-root" style="--node-color: ${color};">
      <div class="node-header">
        <span class="node-type-badge">${isProject ? 'PROJECT' : 'OPPORTUNITY'}</span>
        <span class="node-status">${isProject ? node.maturity : node.status}${isUrgent ? ' ⚠' : ''}</span>
      </div>
      <div class="node-title" style="color: ${color};">${escapeHtml(node.name)}</div>
  `;

  if (isProject) {
    if (node.tags?.length) {
      html += `<div class="node-tags">${node.tags.slice(0, 6).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}${node.tags.length > 6 ? `<span class="tag more">+${node.tags.length - 6}</span>` : ''}</div>`;
    }
    if (node.description) {
      html += `<div class="node-desc">${escapeHtml(node.description.substring(0, 160))}${node.description.length > 160 ? '…' : ''}</div>`;
    }
    if (node.techStack?.languages?.length) {
      html += `<div class="node-tech">Lang: ${node.techStack.languages.join(', ')}</div>`;
    }
    if (evidenceClasses.size) {
      html += '<div class="evidence-row">' + [...evidenceClasses].map(ec => `<span class="evidence-badge ${ec}">${ec[0].toUpperCase()}</span>`).join('') + '</div>';
    }
    html += `<div class="node-meta"><span>${connectedCount} connection${connectedCount !== 1 ? 's' : ''}</span></div>`;
  } else {
    html += `<div class="node-funder">${escapeHtml(node.funder)}</div>`;
    const deadlineHtml = isUrgent
      ? `<span class="deadline urgent">${days}d left — ${formatDate(node.deadline)}</span>`
      : days !== null && days >= 0
        ? `<span class="deadline">${days}d — ${formatDate(node.deadline)}</span>`
        : `<span class="deadline">${formatDate(node.deadline)}</span>`;
    html += `<div class="node-deadline">${deadlineHtml}</div>`;
    html += `<div class="node-amount">${formatAmount(node.amount, node.currency)}</div>`;
    html += `<div class="node-meta"><span>${connectedCount} project${connectedCount !== 1 ? 's' : ''}</span></div>`;
  }

  html += `</div>`;
  return html;
}

function focusGraphNode(nodeId) {
  if (!sg) return;
  sg.focusNode(nodeId, 100, 0.8);
  openModal(nodeId);
}

// ===== Modal =====
function openModal(nodeId) {
  const node = graphData.nodes.find(n => n.id === nodeId);
  if (!node) return;

  const color = getNodeColor(node);
  const isProject = node.type === 'project';
  const days = !isProject && node.deadline ? daysUntil(node.deadline) : null;
  const isUrgent = days !== null && days >= 0 && days <= 14;
  const connectedEdges = graphData.links.filter(l => {
    const s = typeof l.source === 'string' ? l.source : l.source?.id;
    const t = typeof l.target === 'string' ? l.target : l.target?.id;
    return s === node.id || t === node.id;
  });
  const connectedNodes = connectedEdges.map(e => {
    const s = typeof e.source === 'string' ? e.source : e.source?.id;
    const t = typeof e.target === 'string' ? e.target : e.target?.id;
    const otherId = s === node.id ? t : s;
    return graphData.nodes.find(n => n.id === otherId);
  }).filter(Boolean);

  modalTitle.textContent = node.name;
  modalTitle.style.color = color;

  let html = `
    <div class="modal-section">
      <div class="modal-section-title">${isProject ? 'Project' : 'Opportunity'} Overview</div>
      <div class="modal-row"><span class="modal-label">Type</span><span class="modal-value" style="color:${color};font-weight:600">${isProject ? 'Project' : 'Opportunity'}</span></div>
      <div class="modal-row"><span class="modal-label">${isProject ? 'Maturity' : 'Status'}</span><span class="modal-value">${isProject ? node.maturity : node.status}</span></div>
      ${isProject ? `
        <div class="modal-row"><span class="modal-label">Updated</span><span class="modal-value">${formatDate(node.updated)}</span></div>
        <div class="modal-row"><span class="modal-label">Created</span><span class="modal-value">${formatDate(node.created)}</span></div>
        ${node.repo ? `<div class="modal-row"><span class="modal-label">Repo</span><span class="modal-value mono">${escapeHtml(node.repo)}</span></div>` : ''}
      ` : `
        <div class="modal-row"><span class="modal-label">Funder</span><span class="modal-value">${escapeHtml(node.funder)}</span></div>
        <div class="modal-row"><span class="modal-label">Deadline</span><span class="modal-value">${isUrgent ? `<span class="urgent-badge">${days}d left</span> ` : ''}${formatDate(node.deadline)}</span></div>
        <div class="modal-row"><span class="modal-label">Amount</span><span class="modal-value">${formatAmount(node.amount, node.currency)}</span></div>
        ${node.url ? `<div class="modal-row"><span class="modal-label">URL</span><span class="modal-value"><a href="${node.url}" target="_blank" style="color:var(--accent)">Open →</a></span></div>` : ''}
      `}
    </div>
  `;

  if (isProject) {
    if (node.tags?.length) {
      html += `<div class="modal-section"><div class="modal-section-title">Tags</div><div class="modal-tags">${node.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div></div>`;
    }
    if (node.techStack) {
      html += `<div class="modal-section"><div class="modal-section-title">Tech Stack</div>`;
      if (node.techStack.languages?.length) html += `<div class="modal-row"><span class="modal-label">Languages</span><span class="modal-value">${node.techStack.languages.join(', ')}</span></div>`;
      if (node.techStack.frameworks?.length) html += `<div class="modal-row"><span class="modal-label">Frameworks</span><span class="modal-value">${node.techStack.frameworks.join(', ')}</span></div>`;
      if (node.techStack.runtime) html += `<div class="modal-row"><span class="modal-label">Runtime</span><span class="modal-value">${Object.entries(node.techStack.runtime).map(([k,v])=>k+': '+v).join(', ')}</span></div>`;
      if (node.techStack.deployment?.length) html += `<div class="modal-row"><span class="modal-label">Deployment</span><span class="modal-value">${node.techStack.deployment.join(', ')}</span></div>`;
      html += `</div>`;
    }
    if (node.description) {
      html += `<div class="modal-section"><div class="modal-section-title">Description</div><div style="color:var(--text);line-height:1.6">${escapeHtml(node.description)}</div></div>`;
    }
    if (node.dependsOn?.length) html += `<div class="modal-section"><div class="modal-section-title">Depends On</div><div class="modal-linked">${node.dependsOn.map(id => `<div class="modal-link">${escapeHtml(id)}</div>`).join('')}</div></div>`;
    if (node.dependedBy?.length) html += `<div class="modal-section"><div class="modal-section-title">Required By</div><div class="modal-linked">${node.dependedBy.map(id => `<div class="modal-link">${escapeHtml(id)}</div>`).join('')}</div></div>`;
    if (node.compatibleWith?.length) html += `<div class="modal-section"><div class="modal-section-title">Compatible With</div><div class="modal-linked">${node.compatibleWith.map(id => `<div class="modal-link">${escapeHtml(id)}</div>`).join('')}</div></div>`;
  } else {
    if (node.strategicFitTags?.length) {
      html += `<div class="modal-section"><div class="modal-section-title">Strategic Fit Tags</div><div class="modal-tags">${node.strategicFitTags.map(t => `<span class="tag primary">${escapeHtml(t)}</span>`).join('')}</div></div>`;
    }
    if (node.funderProfile?.priorities?.length) {
      html += `<div class="modal-section"><div class="modal-section-title">Funder Priorities</div><div class="modal-tags">${node.funderProfile.priorities.map(p => `<span class="tag">${escapeHtml(p)}</span>`).join('')}</div></div>`;
    }
    if (node.funderProfile?.reviewCriteria?.length) {
      html += `<div class="modal-section"><div class="modal-section-title">Review Criteria</div>`;
      node.funderProfile.reviewCriteria.forEach(c => {
        html += `<div class="modal-row"><span class="modal-label">${escapeHtml(c.criterion)}</span><span class="modal-value">${c.weight ? (c.weight * 100).toFixed(0) + '%' : '—'}</span></div>`;
      });
      html += `</div>`;
    }
    if (node.funderProfile?.budgetCategories?.length) {
      html += `<div class="modal-section"><div class="modal-section-title">Budget Categories</div>`;
      node.funderProfile.budgetCategories.forEach(c => {
        html += `<div class="modal-row"><span class="modal-label">${escapeHtml(c.category)}</span><span class="modal-value">${c.maxPercent ? '≤' + c.maxPercent + '%' : ''} ${c.required ? '(required)' : ''}</span></div>`;
      });
      html += `</div>`;
    }
    if (node.funderProfile?.deliverables?.length) {
      html += `<div class="modal-section"><div class="modal-section-title">Required Deliverables</div>`;
      node.funderProfile.deliverables.forEach(d => {
        html += `<div class="modal-row"><span class="modal-label">${escapeHtml(d.type)}</span><span class="modal-value">${escapeHtml(d.description || '')} ${d.required ? '<span style="color:var(--danger)">(required)</span>' : ''}</span></div>`;
      });
      html += `</div>`;
    }
  }

  if (node.differentiators?.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Differentiators & Evidence</div>`;
    const classes = getEvidenceClasses(node.differentiators);
    if (classes.size) {
      html += `<div class="modal-evidence">${[...classes].map(ec => `<span class="evidence-badge ${ec}">${ec}</span>`).join('')}</div>`;
    }
    node.differentiators.forEach(d => {
      const ec = d.evidenceClass ? `<span class="evidence-badge ${d.evidenceClass}">${d.evidenceClass[0].toUpperCase()}</span>` : '';
      html += `<div class="modal-diff">${ec} ${escapeHtml(d.claim)}</div>`;
    });
    html += `</div>`;
  }

  if (connectedEdges.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Connected Edges (${connectedEdges.length})</div>`;
    connectedEdges.forEach(edge => {
      const otherId = typeof edge.source === 'string' ? (edge.source === node.id ? edge.target : edge.source) : (edge.source?.id === node.id ? edge.target?.id : edge.source?.id);
      const otherNode = graphData.nodes.find(n => n.id === otherId);
      if (!otherNode) return;
      const otherColor = getNodeColor(otherNode);
      const fitPct = Math.round((edge.strength || 0) * 100);

      html += `
        <div class="modal-diff" style="border-left:3px solid ${otherColor};">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
            <span style="color:${otherColor};font-weight:600">${escapeHtml(otherNode.name)}</span>
            <span style="font-size:0.6rem;color:var(--text-muted);text-transform:uppercase">${otherNode.type}</span>
            <span class="status-badge" style="background:${PROGRESS_COLORS[edge.progress] || '#666'}">${edge.progress?.toUpperCase() || 'DISCOVERED'}</span>
            <span style="font-family:var(--font-mono);color:${fitPct >= 75 ? 'var(--success)' : fitPct >= 50 ? 'var(--warn)' : 'var(--danger)'};font-weight:700">${fitPct}% fit</span>
          </div>
          ${edge.justification ? `<div style="font-size:0.7rem;color:var(--text-dim);margin-bottom:6px">${escapeHtml(edge.justification)}</div>` : ''}
          ${edge.gaps?.length ? `<div style="font-size:0.65rem;color:var(--danger)"><strong>Gaps:</strong> ${edge.gaps.map(g => escapeHtml(g)).join('; ')}</div>` : ''}
          ${edge.conditions?.length ? `<div style="font-size:0.65rem;color:var(--warn)"><strong>Conditions:</strong> ${edge.conditions.map(c => escapeHtml(c)).join('; ')}</div>` : ''}
          ${edge.riskAssessment?.length ? `<div style="font-size:0.65rem"><strong>Risks:</strong> ${edge.riskAssessment.map(r => `${r.risk} (${r.likelihood}/${r.impact})`).join('; ')}</div>` : ''}
          ${edge.milestones?.length ? `<div style="font-size:0.65rem"><strong>Milestones:</strong> ${edge.milestones.map(m => `${m.name} [${m.status}]`).join('; ')}</div>` : ''}
        </div>
      `;
    });
    html += `</div>`;
  }

  if (node.fitAnalysis) {
    html += `<div class="modal-section"><div class="modal-section-title">Fit Analysis</div><div class="modal-fit-bars">`;
    const dimLabels = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
    const dimNames = ['Technical Alignment', 'Mission Alignment', 'Community Fit', 'Timeline Feasibility', 'Resource Match', 'Differentiation'];
    dimLabels.forEach((dim, i) => {
      const d = node.fitAnalysis[dim];
      const ec = d?.evidenceClass || 'asserted';
      const weight = { measured: 100, observed: 75, hypothesized: 50, asserted: 25 }[ec] || 0;
      html += `
        <div class="modal-fit-bar">
          <span class="modal-fit-bar-label">${dimNames[i]}</span>
          <div class="modal-fit-bar-track"><div class="modal-fit-bar-fill" style="width: ${weight}%; background: ${EVIDENCE_COLORS[ec]};"></div></div>
          <span class="modal-fit-bar-value">${ec.charAt(0).toUpperCase()}</span>
        </div>
      `;
    });
    html += `</div></div>`;
  }

  if (connectedNodes.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Linked Items (${connectedNodes.length})</div><div class="modal-linked">`;
    connectedNodes.forEach(cnode => {
      const ccolor = getNodeColor(cnode);
      html += `<div class="modal-link" data-node="${cnode.id}" style="border-left:3px solid ${ccolor}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg> ${escapeHtml(cnode.name)} <span style="color:var(--text-muted);font-size:0.65rem;margin-left:auto">${cnode.type}</span></div>`;
    });
    html += `</div></div>`;
  }

  modalBody.innerHTML = html;
  modalOverlay.classList.add('open');
  document.body.style.overflow = 'hidden';

  modalBody.querySelectorAll('[data-node]').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.dataset.node;
      closeModal();
      setTimeout(() => openModal(id), 50);
    });
  });
}

function openEdgeModal(edgeId) {
  const edge = graphData.links.find(l => l.id === edgeId || `${l.project}--${l.opportunity}` === edgeId);
  if (!edge) return;

  const project = graphData.nodes.find(n => n.id === edge.project);
  const opportunity = graphData.nodes.find(n => n.id === edge.opportunity);
  if (!project || !opportunity) return;

  const pColor = getNodeColor(project);
  const oColor = getNodeColor(opportunity);
  const fitPct = Math.round((edge.strength || 0) * 100);

  modalTitle.textContent = `${project.name} × ${opportunity.name}`;
  modalTitle.style.color = pColor;

  let html = `
    <div class="modal-section">
      <div class="modal-section-title">Edge Overview</div>
      <div class="modal-row"><span class="modal-label">Project</span><span class="modal-value" style="color:${pColor}">${escapeHtml(project.name)}</span></div>
      <div class="modal-row"><span class="modal-label">Opportunity</span><span class="modal-value" style="color:${oColor}">${escapeHtml(opportunity.name)}</span></div>
      <div class="modal-row"><span class="modal-label">Progress</span><span class="modal-value"><span class="status-badge" style="background:${PROGRESS_COLORS[edge.progress] || '#666'}">${edge.progress?.toUpperCase() || 'DISCOVERED'}</span></div>
      <div class="modal-row"><span class="modal-label">Fit Score</span><span class="modal-value" style="font-family:var(--font-mono);color:${fitPct >= 75 ? 'var(--success)' : fitPct >= 50 ? 'var(--warn)' : 'var(--danger)'};font-weight:700;font-size:1.1rem">${fitPct}%</span></div>
      ${edge.justification ? `<div class="modal-row"><span class="modal-label">Justification</span><span class="modal-value">${escapeHtml(edge.justification)}</span></div>` : ''}
    </div>
  `;

  if (edge.gaps?.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Gaps</div>`;
    edge.gaps.forEach(g => html += `<div class="modal-diff" style="border-left-color:var(--danger)"><span class="evidence-badge asserted">GAP</span> ${escapeHtml(g)}</div>`);
    html += `</div>`;
  }
  if (edge.conditions?.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Conditions</div>`;
    edge.conditions.forEach(c => html += `<div class="modal-diff" style="border-left-color:var(--warn)"><span class="evidence-badge hypothesized">COND</span> ${escapeHtml(c)}</div>`);
    html += `</div>`;
  }
  if (edge.riskAssessment?.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Risk Assessment</div>`;
    edge.riskAssessment.forEach(r => {
      const impactColor = r.impact === 'blocking' ? 'var(--danger)' : r.impact === 'high' ? 'var(--warn)' : 'var(--info)';
      html += `<div class="modal-diff" style="border-left-color:${impactColor}"><span style="font-size:0.6rem;font-weight:700;color:${impactColor}">${r.impact.toUpperCase()}</span> <strong>${escapeHtml(r.risk)}</strong> — ${escapeHtml(r.mitigation)} <span style="color:var(--text-muted);font-size:0.65rem">(${r.likelihood})</span></div>`;
    });
    html += `</div>`;
  }
  if (edge.milestones?.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Milestones</div>`;
    edge.milestones.forEach(m => {
      const statusColor = m.status === 'completed' ? 'var(--success)' : m.status === 'active' ? 'var(--accent)' : 'var(--text-muted)';
      html += `<div class="modal-diff"><span style="font-family:var(--font-mono);color:${statusColor}">${m.targetDate || 'TBD'}</span> <strong>${escapeHtml(m.name)}</strong> <span style="color:${statusColor}">${m.status}</span></div>`;
    });
    html += `</div>`;
  }
  if (edge.fitAnalysis) {
    html += `<div class="modal-section"><div class="modal-section-title">Fit Analysis</div><div class="modal-fit-bars">`;
    const dimLabels = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
    const dimNames = ['Technical Alignment', 'Mission Alignment', 'Community Fit', 'Timeline Feasibility', 'Resource Match', 'Differentiation'];
    dimLabels.forEach((dim, i) => {
      const d = edge.fitAnalysis[dim];
      const ec = d?.evidenceClass || 'asserted';
      const weight = { measured: 100, observed: 75, hypothesized: 50, asserted: 25 }[ec] || 0;
      html += `
        <div class="modal-fit-bar">
          <span class="modal-fit-bar-label">${dimNames[i]}</span>
          <div class="modal-fit-bar-track"><div class="modal-fit-bar-fill" style="width: ${weight}%; background: ${EVIDENCE_COLORS[ec]};"></div></div>
          <span class="modal-fit-bar-value">${ec.charAt(0).toUpperCase()}</span>
        </div>
      `;
    });
    html += `</div></div>`;
  }
  if (edge.submissionHistory?.length) {
    html += `<div class="modal-section"><div class="modal-section-title">Submission History</div>`;
    edge.submissionHistory.forEach(h => {
      html += `<div class="modal-diff"><span style="font-family:var(--font-mono);color:var(--accent)">${h.date}</span> <strong>${h.from || '—'}</strong> → <strong>${h.to}</strong> <span style="color:var(--text-dim)">${escapeHtml(h.note || '')}</span></div>`;
    });
    html += `</div>`;
  }

  modalBody.innerHTML = html;
  modalOverlay.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  modalOverlay.classList.remove('open');
  document.body.style.overflow = '';
}

function togglePin(nodeId, btn) {
  const isPinned = pinnedNodes.has(nodeId);
  if (isPinned) {
    pinnedNodes.delete(nodeId);
    btn.classList.remove('pinned');
    btn.innerHTML = btn.innerHTML.replace('Pinned', 'Pin');
  } else {
    pinnedNodes.add(nodeId);
    btn.classList.add('pinned');
    btn.innerHTML = btn.innerHTML.replace('Pin', 'Pinned');
  }
  renderWarRoom();
}

// ===== View Switching =====
function switchView(viewName) {
  currentView = viewName;

  viewTabs.forEach(tab => {
    const isActive = tab.dataset.view === viewName;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', isActive);
  });

  views.forEach(view => {
    const isActive = view.id === `view-${viewName}`;
    view.classList.toggle('active', isActive);
  });

  if (viewName === 'force-graph' && !sg) {
    setTimeout(initForceGraph, 0);
  }
  if (viewName === 'timeline' && !tg) {
    setTimeout(initTimelineGraph, 0);
  }
}

// ===== Event Listeners =====
viewTabs.forEach(tab => {
  tab.addEventListener('click', () => switchView(tab.dataset.view));
});

globalSearch.addEventListener('input', debounce(e => {
  searchTerm = e.target.value;
  applyFilters();
  renderAllViews();
  if (sg) { sg.clear(); sg.loadSpec(buildGraphSpec()).render(); }
  if (tg) { tg.clear(); tg.loadSpec(buildTimelineSpec()).render(); }
}, 150));

btnRefresh.addEventListener('click', () => {
  btnRefresh.style.transform = 'rotate(360deg)';
  loadData().finally(() => { btnRefresh.style.transform = ''; });
});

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

modalClose.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });

document.querySelectorAll('#projects-column .btn-sort').forEach(btn => {
  btn.addEventListener('click', () => {
    sortConfig.projects = btn.dataset.sort;
    document.querySelectorAll('#projects-column .btn-sort').forEach(b => b.classList.toggle('active', b === btn));
    applyFilters();
    renderWarRoom();
  });
});

document.querySelectorAll('#opportunities-column .btn-sort').forEach(btn => {
  btn.addEventListener('click', () => {
    sortConfig.opportunities = btn.dataset.sort;
    document.querySelectorAll('#opportunities-column .btn-sort').forEach(b => b.classList.toggle('active', b === btn));
    applyFilters();
    renderWarRoom();
  });
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); return; }
  const target = e.target;
  if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return;

  switch (e.key.toLowerCase()) {
    case 'r': loadData(); break;
    case '1': switchView('war-room'); break;
    case '2': switchView('force-graph'); break;
    case '3': switchView('pipeline'); break;
    case '4': switchView('heatmap'); break;
    case '5': switchView('timeline'); break;
    case '/': e.preventDefault(); globalSearch.focus(); break;
  }
});

// ===== Init =====
loadData();