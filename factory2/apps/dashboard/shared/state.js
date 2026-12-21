// Shared state and UI views — no circular dependencies

import { createQueuePane } from '../panes/queue.js';
import { createOutputPane } from '../panes/output.js';
import { createEnqueuePane } from '../panes/enqueue.js';
import { fmtTime } from './dom.js';

export const STATUS_ICONS = {
  running: '🏃', queued: '⏳', waiting: '🕒', blocked: '🚫', done: '✅', failed: '❌', stopped: '⏹️',
  idle: '⚪', pending: '⏳', error: '❌', warn: '⚠️', info: 'ℹ️', ready: '✅', cooling: '⏳', disabled: '⏸️',
  next: '▶', plan: '📝', prompt: '💬',
};

export const DISPATCHES = ['continue', 'fresh', 'fork'];

export function icon(symbol) {
  return document.createElement('span').replaceWith?.() || Object.assign(document.createElement('span'), { className: 'emoji', 'aria-hidden': 'true', textContent: symbol });
}

export function badgeIcon(status) {
  return icon(STATUS_ICONS[status] ?? '•');
}

export function statusBadge(status, extra = '') {
  return h('span', { class: `badge ${status}${extra ? ` ${extra}` : ''}` },
    badgeIcon(status), ' ', status);
}

export function dispatchLabel(value) {
  return value === 'continue'
    ? '🔗 continue session'
    : value === 'fresh' ? '🆕 fresh (new session)' : '🌿 fork session';
}

export function dispatchOptions(labels = false) {
  return DISPATCHES.map((v) => h('option', { value: v }, labels ? dispatchLabel(v) : v));
}

export function taskLabel(task) {
  return `${task.kind === 'plan' ? icon('📝') : icon('💬')} ${task.path ?? task.prompt ?? ''}`;
}

export function planContextOf(projectId) {
  const info = state.info?.projectId === projectId ? state.info : null;
  return info?.plan;
}

export function planContextNode(plan) {
  if (!plan) return null;
  const { percent, checked, total, next } = plan;
  return h('span', { class: 'plan-context' },
    icon('📝'), ` ${checked}/${total} (${percent}%)` + (next ? ` · next: ${next}` : ''));
}

export function shortText(text, max = 48) {
  if (!text) return '';
  return text.length <= max ? text : text.slice(0, max - 1).trim() + '…';
}

export function modelHintNode(project) {
  const summary = modelSummary(project);
  const now = Date.now();
  const preferredModel = summary.preferred;
  const until = preferredModel?.cooldown_until ?? 0;
  const label = until > now ? `cooling (${coolingLeft(until)}s)` : 'cooling';
  const coolingEl = h('span', { class: 'warn', 'data-cooldown': until || '', 'data-before': 'cooling (', 'data-after': ')' }, label);
  if (!preferredModel) return [icon('🧠'), ' auto (queue)', summary.ready.length ? ` · ${summary.ready.length} ready` : ''];
  return [icon('🧠'), ` prefers ${project.model} (`, coolingEl, `) · ${summary.ready.length} ready · ${summary.cooling.length} cooling`];
}

export function modelSummary(project) {
  const models = queueSummary().models;
  const preferred = project.model ? models.find((m) => m.identifier === project.model) : null;
  const ready = models.filter((m) => m.enabled && !m.cooldown_until);
  const cooling = models.filter((m) => m.enabled && m.cooldown_until);
  const disabled = models.filter((m) => !m.enabled);
  const next = ready[0] ?? cooling[0] ?? null;
  return { models, preferred, ready, cooling, disabled, next };
}

export function modelCandidates(project) {
  let queue = listModels();
  const byName = new Map(queue.map((model) => [model.identifier, model]));
  const enabled = queue.filter((m) => m.enabled);
  const candidates = [];
  const add = (identifier) => {
    if (!identifier) return;
    const row = byName.get(identifier);
    if (row && !row.enabled) return;
    if (!candidates.includes(identifier)) candidates.push(identifier);
  };
  add(project.model);
  for (const identifier of enabled) add(identifier);
  return candidates;
}

export function nextReadyModel(project) {
  const now = Date.now();
  const candidates = modelCandidates(project);
  const ready = candidates.find((model) => {
    const m = listModels().find((mm) => mm.identifier === model);
    return m && !m.cooldown_until;
  });
  return ready ?? null;
}

export let state = {
  snapshot: { projects: [], tasks: [], runs: [], model: '', models: [], limits: {} },
  events: [],
  draft: { repoPath: '', newModel: '', apiProvider: '', planPath: '' },
  filter: { projectId: '', level: '' },
  runFilter: { q: '', status: '', model: '', from: '', to: '' },
  theme: localStorage.getItem('factory2.theme') ?? 'auto',
  fontSize: 1,
  ready: false,
  modal: { type: null, data: null },
  presets: [],
  toasts: [],
  outputRunId: null,
  expandedTools: new Set(),
  outputs: new Map(),
  outputFilter: '',
  outputMeta: new Map(),
  lastOutputAt: 0,
  queuePaused: false,
  queueKnown: false,
  selectedEntryIndex: -1,
  outputLoading: new Set(),
  viewTaskId: null,
  scrollLock: false,
  info: null,
};

export function resolvedTheme() {
  if (state.theme === 'dark' || state.theme === 'light') return state.theme;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches
    ? 'light' : 'dark';
}

export function applyTheme() {
  const root = document.documentElement;
  if (state.theme === 'dark' || state.theme === 'light') root.setAttribute('data-theme', state.theme);
  else root.removeAttribute('data-theme');
}

export function toggleTheme() {
  state.theme = resolvedTheme() === 'light' ? 'dark' : 'light';
  localStorage.setItem('factory2.theme', state.theme);
  applyTheme();
  render();
}

export let ws;
let nextId = 1;
let outputFrame = 0;
const pending = new Map();

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key === 'on') for (const [event, fn] of Object.entries(value)) node.addEventListener(event, fn);
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    if (typeof child === 'string' || typeof child === 'number') node.appendChild(document.createTextNode(String(child)));
    else node.appendChild(child);
  }
  return node;
}

export function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

export function currentProject(projectId) {
  return state.snapshot.projects.find((p) => p.id === projectId);
}

export function runsOf(projectId) {
  return state.snapshot.runs.filter((r) => r.project_id === projectId);
}

export function laneData(projectId) {
  const project = currentProject(projectId);
  const tasks = state.snapshot.tasks.filter((t) => t.project_id === projectId);
  const runs = runsOf(projectId);
  const running = tasks.some((t) => t.status === 'running');
  const queued = tasks.filter((t) => t.status === 'queued').sort((a, b) => a.priority - b.priority || a.created_at - b.created_at);
  const done = tasks.filter((t) => t.status === 'done').length;
  const failed = tasks.filter((t) => t.status === 'failed').length;
  const stopped = tasks.filter((t) => t.status === 'stopped').length;
  const retryable = tasks.some((t) => t.status === 'failed' || t.status === 'stopped');
  return { project, status: running ? 'running' : queued.length ? 'queued' : done && !failed ? 'done' : 'idle', tasks, queued, runs, running, done, failed, stopped, retryable };
}

export function displayedRun(projectId) {
  const runs = runsOf(projectId).filter((r) => r.status === 'running');
  if (runs.length) return runs[0];
  return runsOf(projectId).toSorted((a, b) => b.started_at - a.started_at)[0] ?? null;
}

export function appendOutput(runId, text) {
  const next = (state.outputs.get(runId) ?? '') + text;
  state.outputs.set(runId, next);
  state.lastOutputAt = Date.now();
}

export function ensureInfo(projectId) {
  const project = currentProject(projectId);
  if (!project || state.info?.projectId === projectId) return;
  call('project.info', { id: projectId }).then((info) => {
    state.info = { ...info, projectId };
    render();
  }).catch(() => { /* info optional */ });
}

export function continuePlan() {
  const r = parseRoute();
  const { tasks } = laneData(r.projectId);
  const plan = tasks.find((t) => t.kind === 'plan' && t.status === 'done');
  if (!plan) { fail(new Error('No completed plan to continue.')); return; }
  call('task.add', { projectId: r.projectId, kind: 'prompt', path: null, prompt: `Continue from ${plan.path}`, dispatch: 'continue' }).catch(fail);
}

export function retryLast() {
  const r = parseRoute();
  const { tasks } = laneData(r.projectId);
  const task = tasks.find((t) => t.status === 'failed' || t.status === 'stopped');
  if (!task) { fail(new Error('No failed or stopped task to retry.')); return; }
  call('task.retry', { id: task.id }).catch(fail);
}

export function wrapUp() {
  const r = parseRoute();
  const { tasks } = laneData(r.projectId);
  const plan = tasks.find((t) => t.kind === 'plan' && (t.status === 'done' || t.status === 'running'));
  if (!plan) { fail(new Error('No plan to wrap up.')); return; }
  call('task.addPrompt', { projectId: r.projectId, planPath: plan.path, dispatch: 'continue' }).catch(fail);
}

export function focusEnqueue() {
  const el = document.querySelector('.enqueue-form input[name="planPath"], .enqueue-form input, .enqueue-form textarea, .enqueue-form select');
  if (el) { el.focus(); el.scrollIntoView?.({ block: 'nearest' }); }
}

export function focusQueue() {
  const el = document.querySelector('.lane-queue li.task');
  if (el) el.focus?.();
}

let appShell, sidebarEl, mainEl, navEl, statusEl;

function ensureShell() {
  if (appShell) return;
  const app = document.getElementById('app');
  navEl = h('nav', { class: 'app-nav' });
  statusEl = h('div', { class: 'app-status' });
  sidebarEl = h('aside', { class: 'app-sidebar' });
  mainEl = h('main', { class: 'app-main' });
  appShell = h('div', { class: 'app' },
    h('header', { class: 'app-bar' }, navEl, statusEl),
    sidebarEl,
    mainEl,
  );
  app.replaceChildren(appShell);
}

function focusDescriptor(el) {
  if (!(el instanceof HTMLElement)) return null;
  const tag = el.tagName.toLowerCase();
  if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') return null;
  const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.id;
  return { tag, type: el.type, label };
}

function findFocusable(root, desc) {
  if (!desc || !root) return null;
  for (const el of root.querySelectorAll('input, textarea, select')) {
    if (el.tagName.toLowerCase() !== desc.tag) continue;
    if (desc.type && el.type !== desc.type) continue;
    const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.id;
    if (desc.label && label === desc.label) return el;
    if (!desc.label && !label && !el.getAttribute('aria-label') && !el.getAttribute('placeholder') && !el.name && !el.id) return el;
  }
  return null;
}

export function render() {
  const r = parseRoute();
  const previouslyFocused = document.activeElement;
  const focusDesc = focusDescriptor(previouslyFocused);

  ensureShell();

  // App bar: navigation + status
  navEl.replaceChildren(appNav(r));
  statusEl.replaceChildren(appStatus());

  // Sidebar: lanes list
  sidebarEl.replaceChildren(appSidebar(r));

  // Main: route view
  mainEl.replaceChildren(h('div', { class: 'view' }, mainView(r)));

  // Modals / toasts (appended to body so they overlay everything)
  for (const stale of document.querySelectorAll(':scope > .modal, :scope > .toast-container')) stale.remove();
  if (state.modal.type === 'addLane') document.body.appendChild(createAddLaneModal());
  else if (state.modal.type === 'hotkeys') document.body.appendChild(createHotkeysModal());
  else if (state.modal.type === 'commandPalette') document.body.appendChild(createCommandPalette());
  if (state.toasts.length) {
    document.body.appendChild(h('div', { class: 'toast-container' },
      ...state.toasts.map((t) => h('div', { class: `toast ${t.type}` },
        h('span', {}, t.message),
        h('button', { class: 'toast-close', on: { click: () => { state.toasts = state.toasts.filter((x) => x.id !== t.id); render(); } } }, '✕'),
      )),
    ));
  }

  // Restore focus to a matching input after a rebuild
  if (focusDesc && previouslyFocused && !previouslyFocused.isConnected) {
    const replacement = findFocusable(mainEl, focusDesc) ?? findFocusable(document.body, focusDesc);
    if (replacement) { replacement.focus(); replacement.scrollIntoView?.({ block: 'nearest' }); }
  }
  updateStatusLine();
}

export function appNav(r) {
  const view = (id, label, key, hash) => h('a', {
    class: `nav-item ${r.view === id ? 'active' : ''}`,
    href: hash || '#',
    on: { click: (e) => { if (hash) { e.preventDefault(); location.hash = hash; } } },
  }, icon(key), h('span', {}, label), key ? h('kbd', { class: 'key' }, key) : null);
  return h('div', { class: 'nav-group' },
    view('overview', 'Lanes', null, ''),
    view('models', 'Models', 'm', '#/models'),
    view('activity', 'Activity', null, '#/activity'),
    view('runs', 'Runs', null, '#/runs'),
  );
}

export function appStatus() {
  const snap = state.snapshot;
  const queued = snap.tasks.filter((t) => t.status === 'queued').length;
  const running = snap.runs.filter((r) => r.status === 'running').length;
  const failed = snap.tasks.filter((t) => t.status === 'failed').length;
  return h('div', { class: 'status-strip' },
    h('span', { class: `pill ${queued ? 'warn' : ''}` }, icon('⏳'), `${queued} queued`),
    h('span', { class: `pill ${running ? 'live' : ''}` }, icon('🏃'), `${running} running`),
    h('span', { class: `pill ${failed ? 'bad' : ''}` }, icon('❌'), `${failed} failed`),
    state.ready ? null : h('span', { class: 'pill bad' }, icon('⚠️'), ' disconnected'),
  );
}

export function appSidebar(r) {
  const projects = state.snapshot.projects;
  return h('div', { class: 'sidebar' },
    h('div', { class: 'brand' },
      h('h1', {}, icon('📁'), ' Lanes'),
      h('p', { class: 'brand-sub' }, projects.length ? `${projects.length} lane${projects.length === 1 ? '' : 's'}` : 'No lanes yet'),
    ),
    h('nav', { class: 'lane-list' },
      h('a', { class: `nav-overview ${r.view === 'overview' ? 'active' : ''}`, href: '#', on: { click: (e) => { e.preventDefault(); location.hash = ''; } } }, icon('🏠'), h('span', {}, 'Overview')),
      ...projects.map((project) => h('a', {
        class: `nav-lane ${r.view === 'lane' && r.projectId === project.id ? 'active' : ''}`,
        href: `#lane/${project.id}`,
        title: project.repo_path,
        on: { click: (e) => { e.preventDefault(); location.hash = `lane/${project.id}`; } },
      }, icon('📁'), h('span', {}, project.name))),
    ),
    h('div', { class: 'side-group' },
      h('button', { class: 'add-lane-btn', on: { click: () => { state.modal = { type: 'addLane', data: {} }; render(); } } }, icon('➕'), ' Add lane'),
    ),
    h('div', { class: 'side-group' },
      h('button', { class: 'help-btn', title: 'Keyboard shortcuts (?)', on: { click: () => { state.modal = { type: 'hotkeys', data: {} }; render(); } } }, '?'),
      h('button', { class: 'theme-btn', title: 'Toggle theme', on: { click: toggleTheme } }, icon(resolvedTheme() === 'light' ? '🌙' : '☀️')),
    ),
    state.notice ? h('p', { class: 'error small' }, icon('⚠️'), ' ', state.notice) : null,
  );
}

export function parseRoute() {
  const hash = location.hash.replace(/^#\/?/, '');
  if (!hash) return { view: 'overview' };
  if (hash.startsWith('lane/')) return { view: 'lane', projectId: hash.slice(5) };
  if (hash === 'models') return { view: 'models' };
  if (hash === 'activity') return { view: 'activity' };
  if (hash === 'runs') return { view: 'runs' };
  return { view: 'overview' };
}

export function updateStatusLine() {
  const el = document.getElementById('output-status');
  if (!el) return;
  const r = parseRoute();
  if (r.view !== 'lane') { el.textContent = ''; return; }
  const lane = laneData(r.projectId);
  if (lane.queued.length && !lane.running && lane.project) {
    const next = nextReadyModel(lane.project);
    if (!next) { el.textContent = `⛔ no ready model — ${lane.queued.length} queued · open 🧠 Models (M)`; return; }
  }
  const run = displayedRun(r.projectId);
  if (!run) { el.textContent = ''; return; }
  const model = run.model ? ` · ${run.model.split('/').pop()}` : '';
  if (run.status !== 'running') {
    const took = run.ended_at ? ` · took ${Math.round((run.ended_at - run.started_at) / 1000)}s` : '';
    const next = run.status === 'failed' ? ' — 🔄 Retry (R) or 🧠 switch model (M)' : run.status === 'stopped' ? ' — 🔄 Retry (R)' : '';
    el.textContent = `${STATUS_ICONS[run.status] ?? '•'} ${run.status}${model}${run.error ? `: ${run.error}` : ''}${took}${next}`;
    return;
  }
  const age = Math.max(0, Math.round((Date.now() - run.started_at) / 1000));
  const idle = state.outputRunId === run.id && state.lastOutputAt ? ` · last output ${Math.max(0, Math.round((Date.now() - state.lastOutputAt) / 1000))}s ago` : '';
  el.textContent = `🏃 running${model} · started ${age}s ago${idle}`;
}

// ── Views ──────────────────────────────────────────────────────────

function overviewModelText(project) {
  const summary = modelSummary(project);
  if (project.model) {
    const preferred = summary.preferred;
    const label = preferred ? (preferred.enabled ? (preferred.cooldown_until ? 'cooling' : 'ready') : 'disabled') : 'not in queue';
    const tail = summary.ready.length ? ` · next ${summary.next}` : summary.cooling.length ? ' · all cooling' : '';
    return `prefers ${project.model} (${label})${tail}`;
  }
  if (summary.ready.length) return `next ${summary.next}`;
  if (summary.cooling.length) return 'all cooling';
  return summary.models.length === 0 ? 'no models configured' : 'no model enabled';
}

function systemStatusBar() {
  const models = queueSummary().models;
  const enabled = models.filter((m) => m.enabled);
  const ready = enabled.filter((m) => !m.cooldown_until);
  const cooling = enabled.filter((m) => m.cooldown_until);
  const tasks = state.snapshot.tasks;
  const runs = state.snapshot.runs;
  const queued = tasks.filter((t) => t.status === 'queued').length;
  const failed = tasks.filter((t) => t.status === 'failed').length;
  const active = runs.filter((r) => r.status === 'running').length;
  const modelTone = enabled.length === 0 ? 'bad' : ready.length === 0 ? 'warn' : '';
  const nextCooling = cooling.toSorted((a, b) => a.cooldown_until - b.cooldown_until)[0];
  const modelDetail = models.length === 0 ? 'no models configured' : enabled.length === 0 ? 'no models enabled' : ready.length > 0 ? `${ready.length} ready · next ${ready[0].identifier}` : `all cooling · next ${nextCooling.identifier} in ${coolingLeft(nextCooling.cooldown_until)}s`;
  return h('div', { class: 'status-strip', role: 'status', 'aria-label': 'System status' },
    h('a', { class: `status-pill ${modelTone}`, href: '#/models', title: 'Open the model queue (M)' },
      h('span', { class: 'status-label' }, icon('🧠'), ' Models'), h('span', {}, modelDetail)),
    h('span', { class: `status-pill ${queued ? 'warn' : ''}` },
      h('span', { class: 'status-label' }, icon('⏳'), ' Queue'), h('span', {}, `${queued} waiting`)),
    h('span', { class: `status-pill ${active ? 'live' : ''}` },
      h('span', { class: 'status-label' }, icon('🏃'), ' Running'), h('span', {}, String(active))),
    h('span', { class: `status-pill ${failed ? 'bad' : ''}` },
      h('span', { class: 'status-label' }, icon('❌'), ' Failed'), h('span', {}, String(failed))),
  );
}

function overviewView() {
  const snap = state.snapshot;
  const cards = snap.projects.map((project) => {
    const data = laneData(project.id);
    const failed = data.tasks.filter((t) => t.status === 'failed').length;
    const plan = planContextOf(project.id);
    return h('a', { class: 'lane-card', href: `#lane/${project.id}`, on: { click: (e) => { e.preventDefault(); location.hash = `lane/${project.id}`; } } },
      h('div', { class: 'spread' },
        h('strong', {}, icon('📁'), ' ', project.name),
        statusBadge(data.status),
      ),
      h('div', { class: 'row small' },
        h('span', { class: 'muted' }, icon('🧠'), ' model'),
        h('span', {}, overviewModelText(project)),
      ),
      h('div', { class: 'row small muted' },
        h('span', {}, icon('⏳'), ` ${data.queued.length} queued`),
        h('span', {}, icon('❌'), ` ${data.failed} failed`),
        h('span', {}, icon('📊'), ` ${data.runs.length} run${data.runs.length === 1 ? '' : 's'}`),
        project.session_id ? h('span', {}, icon('🔗'), ` session ${project.session_id.slice(0, 10)}…`) : h('span', {}, icon('⚪'), ' no session'),
      ),
      planContextNode(plan) ? h('div', { class: 'row small muted plan-context-row' }, planContextNode(plan)) : null,
    );
  });
  return h('div', { class: 'stack' },
    h('header', { class: 'spread' },
      h('h2', {}, icon('📁'), ' Lanes'),
      h('span', { class: 'muted small' }, `${snap.projects.length} lane${snap.projects.length === 1 ? '' : 's'}`),
    ),
    systemStatusBar(),
    snap.projects.length === 0 ? h('p', { class: 'empty' }, 'No lanes yet — register a repository in the sidebar.') : h('div', { class: 'lane-cards' }, ...cards),
  );
}

function runsView() {
  const filter = state.runFilter;
  const models = [...new Set(state.snapshot.runs.map((run) => run.model).filter(Boolean))].sort();
  const statuses = ['running', 'done', 'failed', 'stopped', 'yielded'];
  const tbody = h('tbody');
  const countEl = h('span', { class: 'muted small' });

  const qInput = h('input', { type: 'search', placeholder: 'Task or run ID…', 'aria-label': 'Search runs by task or run ID', value: filter.q, on: { input: (event) => { filter.q = event.target.value; applyRuns(); } } });
  const statusSelect = h('select', { 'aria-label': 'Filter runs by status', on: { change: (event) => { filter.status = event.target.value; applyRuns(); } } }, h('option', { value: '' }, 'Any status'), ...statuses.map((status) => h('option', { value: status }, status)));
  statusSelect.value = filter.status;
  const modelSelect = h('select', { 'aria-label': 'Filter runs by model', on: { change: (event) => { filter.model = event.target.value; applyRuns(); } } }, h('option', { value: '' }, 'Any model'), ...models.map((model) => h('option', { value: model }, model)));
  modelSelect.value = filter.model;
  const fromInput = h('input', { type: 'date', 'aria-label': 'Runs started on or after', value: filter.from, on: { change: (event) => { filter.from = event.target.value; applyRuns(); } } });
  const toInput = h('input', { type: 'date', 'aria-label': 'Runs started on or before', value: filter.to, on: { change: (event) => { filter.to = event.target.value; applyRuns(); } } });

  const timeOf = (ms) => (ms ? new Date(ms).toLocaleString() : '—');
  const row = (run) => {
    const project = currentProject(run.project_id);
    const took = run.started_at && run.ended_at ? fmtDuration(run.ended_at - run.started_at) : '—';
    return h('tr', { class: 'run-row', title: run.error ?? '' },
      h('td', {}, statusBadge(run.status)),
      h('td', { class: 'mono small' }, run.task_id ? run.task_id.slice(0, 8) : '—'),
      h('td', { class: 'mono small' }, run.id.slice(0, 8)),
      h('td', { class: 'small' }, run.model ?? '—'),
      h('td', { class: 'small' }, project?.name ?? run.project_id),
      h('td', { class: 'small muted' }, timeOf(run.started_at)),
      h('td', { class: 'small' }, took),
      h('td', { class: 'small muted' }, run.error ?? ''),
    );
  };
  function matches(run) {
    if (filter.status && run.status !== filter.status) return false;
    if (filter.model && run.model !== filter.model) return false;
    if (filter.q) {
      const needle = filter.q.toLowerCase();
      if (!`${run.task_id ?? ''} ${run.id}`.toLowerCase().includes(needle)) return false;
    }
    const started = run.started_at ?? 0;
    if (filter.from && started < new Date(`${filter.from}T00:00:00`).getTime()) return false;
    if (filter.to && started > new Date(`${filter.to}T23:59:59.999`).getTime()) return false;
    return true;
  }
  function applyRuns() {
    const runs = state.snapshot.runs.filter(matches);
    tbody.replaceChildren(...(runs.length ? runs.map(row) : [h('tr', {}, h('td', { colspan: '8', class: 'empty' }, 'No runs match these filters.'))]));
    countEl.textContent = `${runs.length} of ${state.snapshot.runs.length} runs`;
  }
  applyRuns();
  return h('div', { class: 'stack' },
    h('header', { class: 'spread' },
      h('h2', {}, icon('📊'), ' Runs'), countEl),
    h('div', { class: 'row filter-bar run-filters' }, qInput, statusSelect, modelSelect, fromInput, toInput),
    h('div', { class: 'run-table-wrap' },
      h('table', { class: 'run-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Status'), h('th', {}, 'Task'), h('th', {}, 'Run'), h('th', {}, 'Model'), h('th', {}, 'Lane'), h('th', {}, 'Started'), h('th', {}, 'Took'), h('th', {}, 'Error'))),
        tbody,
      ),
    ),
  );
}

let laneQueuePane, laneOutputPane, laneEnqueuePane;

function laneView() {
  const r = parseRoute();
  const projectId = r.projectId;
  const data = laneData(projectId);
  const { project, tasks, queued, runs, running, done, failed, stopped, retryable } = data;
  if (!project) {
    return h('div', { class: 'stack' },
      h('header', { class: 'spread' },
        h('h2', {}, icon('📁'), ' Lane'),
        h('a', { class: 'back', href: '#', on: { click: (e) => { e.preventDefault(); location.hash = ''; } } }, icon('←'), ' Lanes'),
      ),
      h('p', { class: 'empty' }, 'Lane not found.'),
    );
  }

  // Header
  const header = h('header', { class: 'lane-header' },
    h('div', { class: 'lane-identity' },
      h('a', { class: 'back', href: '#', on: { click: (e) => { e.preventDefault(); location.hash = ''; } } }, icon('←'), ' Lanes'),
      h('div', { class: 'lane-title' },
        h('h2', {}, project.name),
        h('span', { class: 'small muted path', title: project.repo_path }, project.repo_path),
      ),
    ),
    h('div', { class: 'lane-meta' },
      statusBadge(data.status),
      project.session_id ? h('span', { title: project.session_id }, icon('🔗'), ` session ${project.session_id.slice(0, 14)}…`) : h('span', {}, icon('⚪'), ' no session'),
      modelSelect(project),
      h('span', { class: 'small muted model-hint' }, ...modelHintNode(project)),
      h('span', { class: 'lane-counts' }, icon('⏳'), ` ${queued.length} queued · `, icon('✅'), ` ${done} done · `, icon('❌'), ` ${failed} failed · `, icon('⏹️'), ` ${stopped} stopped`),
    ),
    h('div', { class: 'lane-actions' },
      h('button', { class: 'wrap-up', title: 'Wrap Up (W) — finish the plan and commit', on: { click: () => wrapUp() } }, icon('✅'), ' Wrap Up'),
      h('button', { class: 'continue', title: 'Continue Plan (C)', on: { click: () => continuePlan() } }, icon('🔗'), ' Continue'),
      h('button', { class: 'retry', title: 'Retry Last (R)', on: { click: () => retryLast() } }, icon('🔄'), ' Retry'),
      h('button', { class: 'stop', disabled: !running, title: 'Stop run (Esc)', on: { click: () => call('task.stop').catch(fail) } }, icon('⏹'), ' Stop'),
    ),
  );

  // Body: enqueue + queue (left) + output (right)
  const body = h('div', { class: 'lane-body' },
    h('div', { class: 'lane-col queue-col' },
      laneEnqueuePane ? laneEnqueuePane.el : null,
      laneQueuePane ? laneQueuePane.el : null,
    ),
    h('div', { class: 'lane-col output-col' },
      laneOutputPane ? laneOutputPane.el : null,
    ),
  );

  if (!laneQueuePane) laneQueuePane = createQueuePane();
  if (!laneOutputPane) laneOutputPane = createOutputPane();
  if (!laneEnqueuePane) laneEnqueuePane = createEnqueuePane();

  laneQueuePane.update?.(projectId, data);
  laneOutputPane.update?.(projectId, data);
  laneEnqueuePane.update?.(projectId);

  return h('div', { class: 'lane-view' },
    header,
    body,
    h('div', { id: 'output-status', class: 'status-line' }),
  );
}

function modelSelect(project) {
  const select = h('select', {
    class: 'model-select',
    'aria-label': 'Lane model preference',
    on: { change: (event) => { if (!project) return; call('project.setModel', { id: project.id, model: event.target.value || null }).catch(fail); } },
  });
  fillModelSelect(select, project);
  return select;
}

export function fillModelSelect(select, project) {
  const models = state.snapshot.models;
  const marker = project.model && models.some((m) => m.identifier === project.model) ? '⭐ ' : '';
  const now = Date.now();
  select.replaceChildren(
    h('option', { value: '' }, marker + 'Auto (queue)'),
    ...models.map((model) => {
      let label = `${model.enabled ? '' : '⏸️ '}${model.identifier}`;
      if (model.enabled && model.cooldown_until && model.cooldown_until > now) {
        const secs = Math.ceil((model.cooldown_until - now) / 1000);
        label += ` ⏳ ${secs}s`;
      }
      return h('option', { value: model.identifier, 'data-cooldown': model.cooldown_until || '', 'data-before': label.split('⏳')[0].trim() + ' ⏳ ', 'data-after': '' }, label);
    }),
  );
  select.value = project.model ?? '';
}

function activityView() {
  const projectFilter = h('select', { 'aria-label': 'Project filter', on: { change: (event) => { state.filter.projectId = event.target.value; render(); } } },
    h('option', { value: '' }, 'all lanes'),
    ...state.snapshot.projects.map((project) => h('option', { value: project.id }, project.name)));
  projectFilter.value = state.filter.projectId;
  const levelFilter = h('select', { 'aria-label': 'Level filter', on: { change: (event) => { state.filter.level = event.target.value; render(); } } },
    h('option', { value: '' }, 'all levels'),
    ...['info', 'warn', 'error'].map((level) => h('option', { value: level }, `${STATUS_ICONS[level]} ${level}`)));
  levelFilter.value = state.filter.level;
  return h('div', { class: 'stack' },
    h('header', { class: 'spread' },
      h('h2', {}, icon('📜'), ' Activity'),
      h('span', { class: 'muted small' }, icon('📊'), ` ${state.events.length} events`),
    ),
    h('div', { class: 'row filter-bar' }, projectFilter, levelFilter),
    h('ul', { class: 'events', id: 'all-events' }),
  );
}

function modelsView() {
  const summary = queueSummary();
  const models = summary.models;
  const ids = models.map((model) => model.id);
  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    call('model.reorder', { ids: next }).catch(fail);
  };
  const addInput = h('input', { 'aria-label': 'New model identifier', placeholder: 'provider/model-id (as opencode --model prints it)', value: state.draft.newModel, on: { input: (event) => { state.draft.newModel = event.target.value; } } });
  const addForm = h('form', { class: 'row add-model', on: { submit: (event) => {
    event.preventDefault();
    const identifier = addInput.value.trim();
    if (!identifier) return;
    call('model.add', { identifier }).then(() => { state.notice = ''; state.draft.newModel = ''; addInput.value = ''; state.notice = '✅ Model added'; setTimeout(() => { if (state.notice === '✅ Model added') { state.notice = ''; render(); } }, 2000); render(); }).catch(fail);
  } } }, addInput, h('button', { type: 'submit' }, icon('➕'), ' Add'));
  const apiProviderInput = h('input', { 'aria-label': 'Provider ID (e.g., openai, anthropic, openscale)', placeholder: 'provider-id', value: state.draft.apiProvider, on: { input: (event) => { state.draft.apiProvider = event.target.value; } } });
  const apiFetchBtn = h('button', { type: 'button', on: { click: async () => {
    const provider = apiProviderInput.value.trim();
    if (!provider) return;
    apiFetchBtn.disabled = true; apiFetchBtn.textContent = '⏳ Fetching…';
    const apiModels = await fetchModelsFromApi(provider);
    if (apiModels.length > 0) {
      let added = 0;
      for (const model of apiModels) { try { await call('model.add', { identifier: model }); added++; } catch { /* already exists */ } }
      state.notice = `✅ Added ${added} model(s) from ${provider}`;
    } else { state.notice = `⚠️ No models found for provider "${provider}"`; }
    setTimeout(() => { if (state.notice?.startsWith('✅') || state.notice?.startsWith('⚠️')) { state.notice = ''; render(); } }, 3000);
    apiFetchBtn.disabled = false; apiFetchBtn.textContent = '🔄 Fetch from API'; render();
  } } }, '🔄 Fetch from API');
  const apiForm = h('form', { class: 'row add-model', on: { submit: (event) => { event.preventDefault(); apiFetchBtn.click(); } } }, apiProviderInput, apiFetchBtn);
  const rows = models.map((model, index) => {
    const availability = modelAvailability(model);
    const badge = h('span', { class: `badge ${availability}` }, badgeIcon(availability), ` ${availability}`);
    const up = h('button', { class: 'small', title: `Move ${model.identifier} up`, disabled: index === 0, on: { click: () => move(index, -1) } }, '↑');
    const down = h('button', { class: 'small', title: `Move ${model.identifier} down`, disabled: index === ids.length - 1, on: { click: () => move(index, 1) } }, '↓');
    const retry = availability === 'cooling' ? h('button', { class: 'small', title: 'Clear the cooldown and make this model available now', on: { click: () => call('model.retry', { id: model.id }).catch(fail) } }, icon('🔄'), ' Retry now') : null;
    const remove = h('button', { class: 'small', title: `Remove ${model.identifier} from the queue`, on: { click: () => { if (!confirm(`Remove ${model.identifier} from the model queue?`)) return; call('model.remove', { id: model.id }).catch(fail); } } }, icon('🗑'), ' Remove');
    return h('li', { class: `model ${availability}` },
      h('div', { class: 'row' }, h('code', { class: 'model-id' }, model.identifier), h('span', { class: 'model-rank small muted' }, `#${index + 1}`)),
      h('div', { class: 'row' }, badge),
      h('label', { class: 'row model-enabled', title: 'Enabled models take part in the selection queue' },
        h('input', { type: 'checkbox', checked: model.enabled, 'aria-label': `Enable ${model.identifier}`, on: { change: (event) => { call('model.setEnabled', { id: model.id, enabled: event.target.checked }).catch(fail); } } }),
        h('span', { class: 'small muted' }, icon(model.enabled ? '✅' : '⚪'), ' enabled'),
      ),
      h('span', { class: 'row' }, up, down, retry, remove),
    );
  });
  let note = null;
  if (models.length === 0) { note = h('p', { class: 'notice' }, icon('💡'), ' No models in the queue yet. Add one below. The first model is the default; failures trigger cooldown and fallback to the next enabled model.'); }
  const counts = [icon('✅'), ` ${summary.enabled.length} enabled · `, icon('🟢'), ` ${summary.ready.length} ready · `, icon('⏳'), ` ${summary.cooling.length} cooling · `, icon('⏸️'), ` ${summary.disabled.length} disabled`];
  return h('div', { class: 'stack models-page' },
    h('header', { class: 'spread' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('🧠'), ' Models'),
        h('p', { class: 'muted small' }, 'Top to bottom is the model queue. Each task uses the first ready model; a failed model cools down and is skipped until its timer ends.'),
      ),
      h('span', { class: 'muted small', role: 'status' }, ...counts),
    ),
    note,
    h('section', { class: 'panel stack' },
      h('div', { class: 'side-group' }, icon('➕'), ' Add to queue'),
      addForm,
      h('p', { class: 'small muted' }, 'Models are enabled when added. Use ↑↓ to set priority; a lane model preference is tried first, then the queue takes over.'),
    ),
    h('section', { class: 'panel stack' },
      h('div', { class: 'side-group' }, icon('🔄'), ' Fetch from opencode API'),
      apiForm,
      h('p', { class: 'small muted' }, 'Enter a provider ID (e.g., openai, anthropic, openscale) to fetch available models and add them to the queue.'),
    ),
    models.length === 0 ? null : h('ul', { class: 'model-list', 'aria-label': 'Model selection queue' }, ...rows),
  );
}

export function mainView(r) {
  if (r.view === 'lane') return laneView();
  if (r.view === 'activity') return activityView();
  if (r.view === 'models') return modelsView();
  if (r.view === 'runs') return runsView();
  return overviewView();
}

// ── Model queue ────────────────────────────────────────────────────

export function queueSummary() {
  const models = listModels();
  const enabled = models.filter((m) => m.enabled);
  const ready = enabled.filter((m) => !m.cooldown_until);
  const cooling = enabled.filter((m) => m.cooldown_until);
  const disabled = models.filter((m) => !m.enabled);
  return { models, enabled, ready, cooling, disabled, summary: { enabled, ready, cooling, disabled } };
}

export function listModels() { return state.snapshot.models; }

async function fetchModelsFromApi(provider) {
  try { const result = await call('model.fetch', { provider }); return result.models ?? []; }
  catch (error) { fail(error); return []; }
}

export function modelAvailability(model) {
  return !model.enabled ? 'disabled' : model.cooldown_until && model.cooldown_until > Date.now() ? 'cooling' : 'ready';
}

// ── Modals ─────────────────────────────────────────────────────────

export function createAddLaneModal() {
  const input = h('input', { placeholder: '/path/to/repo', 'aria-label': 'Repository path', value: state.draft.repoPath, on: { input: (event) => { state.draft.repoPath = event.target.value; } } });
  return h('div', { class: 'modal' },
    h('div', { class: 'modal-overlay', on: { click: (e) => { if (e.target === e.currentTarget) { state.modal = { type: null, data: null }; render(); } } } }),
    h('div', { class: 'modal-content', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 },
      h('h3', {}, icon('➕'), ' Add Lane'),
      h('p', { class: 'small muted' }, 'Register a new repository as a lane.'),
      h('div', { class: 'modal-form' }, input),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'secondary', on: { click: () => { state.modal = { type: null, data: null }; render(); } } }, 'Cancel'),
        h('button', { type: 'submit', on: { click: (event) => {
          event.preventDefault();
          const value = input.value.trim();
          if (!value) return;
          call('project.add', { repoPath: value }).then(() => { state.draft.repoPath = ''; input.value = ''; state.modal = { type: null, data: null }; render(); }).catch(fail);
        } } }, 'Register'),
      ),
    ),
  );
}

export function createHotkeysModal() {
  const commands = [
    { key: 'Enter', label: 'Submit form (when focused)', tone: 'queue' },
    { key: 'Ctrl+Enter', label: 'Submit the surrounding form (prompt, model, lane)', tone: 'queue' },
    { key: 'Ctrl+K', label: 'Open the command palette', tone: 'queue' },
    { key: 'Esc', label: 'Stop run / close modal / blur', tone: 'stop' },
    { key: 'C', label: 'Continue Plan (lane)', tone: 'continue', action: continuePlan },
    { key: 'R', label: 'Retry Last (lane)', tone: 'retry', action: retryLast },
    { key: 'W', label: 'Wrap Up (lane)', tone: 'wrap', action: wrapUp },
    { key: 'A', label: 'Focus Add task (lane)', tone: 'add', action: focusEnqueue },
    { key: 'T', label: 'Focus Tasks (lane)', tone: 'queue', action: focusQueue },
    { key: 'M', label: 'Open Models', tone: 'models', action: () => { location.hash = '#/models'; } },
    { key: '?', label: 'Show Hotkeys', tone: 'help', action: () => { state.modal = { type: 'hotkeys', data: {} }; render(); } },
    { key: 'N', label: 'New Lane', tone: 'add', action: () => { state.modal = { type: 'addLane', data: {} }; render(); } },
  ];
  return h('div', { class: 'modal' },
    h('div', { class: 'modal-overlay', on: { click: (e) => { if (e.target === e.currentTarget) { state.modal = { type: null, data: null }; render(); } } } }),
    h('div', { class: 'modal-content', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 },
      h('h3', {}, icon('⌨️'), ' Keyboard Shortcuts'),
      h('div', { class: 'hotkeys-scroll' },
        h('table', { class: 'hotkeys-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Key'), h('th', {}, 'Action'))),
          h('tbody', {},
            ...commands.map((cmd) => h('tr', {
              on: { click: () => { cmd.action?.(); state.modal = { type: null, data: null }; render(); } },
            }, h('kbd', { class: `key key-${cmd.tone || 'muted'}` }, cmd.key), h('td', {}, cmd.label))),
          ),
        ),
      ),
    ),
  );
}

export function createCommandPalette() {
  const commands = [
    { key: 'Enter', label: 'Submit form', action: () => {}, tone: 'queue' },
    { key: 'Esc', label: 'Stop run / close modal', action: () => {}, tone: 'stop' },
    { key: 'C', label: 'Continue Plan', action: continuePlan, tone: 'continue' },
    { key: 'R', label: 'Retry Last', action: retryLast, tone: 'retry' },
    { key: 'W', label: 'Wrap Up', action: wrapUp, tone: 'wrap' },
    { key: 'M', label: 'Open Models', action: () => { location.hash = '#/models'; } },
    { key: '?', label: 'Show Hotkeys', action: () => { state.modal = { type: 'hotkeys', data: {} }; render(); }, tone: 'help' },
    { key: 'N', label: 'New Lane', action: () => { state.modal = { type: 'addLane', data: {} }; render(); }, tone: 'add' },
  ];
  const input = h('input', { placeholder: 'Type a command…', 'aria-label': 'Command palette', on: { input: (e) => { state.commandFilter = e.target.value; renderCommandPalette(); } } });
  const list = h('ul', { class: 'command-list' });
  function renderCommandPalette() {
    const filter = (state.commandFilter || '').toLowerCase();
    const filtered = commands.filter((c) => c.label.toLowerCase().includes(filter) || c.key.toLowerCase().includes(filter));
    list.replaceChildren(...filtered.map((cmd) => h('li', { class: 'command-item', on: { click: () => { cmd.action(); state.modal = { type: null, data: null }; render(); } } },
      h('kbd', { class: `key key-${cmd.tone || 'muted'}` }, cmd.key), h('span', {}, cmd.label),
    )));
  }
  setTimeout(() => { input.focus(); renderCommandPalette(); }, 0);
  return h('div', { class: 'modal' },
    h('div', { class: 'modal-overlay', on: { click: (e) => { if (e.target === e.currentTarget) { state.modal = { type: null, data: null }; render(); } } } }),
    h('div', { class: 'modal-content', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 },
      h('h3', {}, icon('⌘'), ' Command Palette'),
      h('div', { class: 'modal-form' }, input),
      list,
    ),
  );
}

// ── WebSocket ──────────────────────────────────────────────────────

export function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const banner = () => document.querySelector('.conn-banner');
  ws = new WebSocket(`${protocol}//${location.host}/ws`);
  ws.onopen = () => {
    banner()?.classList.add('hidden');
    state.ready = true;
    call('prompt.presets').then((list) => { state.presets = list; render(); }).catch(() => { /* presets optional */ });
    call('event.list', { limit: 200 }).then((list) => { state.events = list; applyFilters(); }).catch(() => { /* retried on reconnect */ });
    render();
  };
  ws.onclose = () => {
    banner()?.classList.remove('hidden');
    state.ready = false;
    setTimeout(connect, 1500);
  };
  ws.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.type === 'snapshot') {
      state.snapshot = msg.snapshot;
      state.snapshot.limits = msg.snapshot.limits;
      render();
    } else if (msg.type === 'event') {
      state.events.unshift(msg.event);
      if (state.events.length > 2000) state.events.length = 2000;
      applyFilters();
    } else if (msg.type === 'output') {
      appendOutput(msg.runId, msg.text);
    } else if (msg.type === 'context') {
      const run = state.snapshot.runs?.find((r) => r.id === msg.runId);
      if (run) { run.context_tokens = msg.contextTokens; run.context_window = msg.contextWindow; run.context_source = msg.source; }
      if (msg.runId === state.outputRunId) { laneOutputPane?.setContext?.(msg.contextTokens, msg.contextWindow, msg.source); }
      laneQueuePane?.onContext?.(msg.runId);
    } else if ('id' in msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error));
      else entry.resolve(msg.result);
    }
  };
}

export function tick() {
  const now = Date.now();
  let expired = false;
  for (const el of document.querySelectorAll('[data-cooldown]')) {
    const until = Number(el.getAttribute('data-cooldown'));
    if (!until) continue;
    const before = el.getAttribute('data-before') ?? '';
    const after = el.getAttribute('data-after') ?? '';
    if (until <= now) { el.removeAttribute('data-cooldown'); el.removeAttribute('data-before'); el.removeAttribute('data-after'); render(); }
    else { el.textContent = `${before}${coolingLeft(until)}s${after}`; }
  }
  for (const el of document.querySelectorAll('[data-started]')) { const started = Number(el.getAttribute('data-started')); if (started) el.textContent = `${fmtDuration(now - started)} elapsed`; }
  for (const el of document.querySelectorAll('[data-stall-last]')) {
    const last = Number(el.getAttribute('data-stall-last')); const stallMs = Number(el.getAttribute('data-stall-ms'));
    if (!last || !stallMs) continue;
    const idle = now - last; const stalled = idle >= stallMs * 0.8;
    el.hidden = !stalled;
    if (stalled) el.textContent = `⚠️ stalled (${fmtDuration(idle)})`;
  }
  if (expired) render();
  applyFilters();
}

export function applyFilters() {
  const projectName = (id) => currentProject(id)?.name ?? id;
  const matches = (entry, projectId) => (!projectId || entry.project_id === projectId) && (!state.filter.level || entry.level === state.filter.level);
  const fill = (id, entries) => {
    const list = document.getElementById(id);
    if (!list) return;
    list.replaceChildren(...entries.slice(0, 300).map((entry) => h('li', { class: `event ${entry.level}` },
      h('span', { class: 'muted small' }, fmtTime(entry.ts)),
      statusBadge(entry.level),
      h('span', { class: 'small' }, entry.type),
      entry.project_id ? h('span', { class: 'small muted' }, projectName(entry.project_id)) : null,
      entry.payload ? h('span', { class: 'small muted event-payload' }, JSON.stringify(entry.payload).slice(0, 140)) : null,
    )));
  };
  fill('all-events', state.events.filter((entry) => matches(entry, state.filter.projectId)));
  const live = document.getElementById('output-live');
  if (live) {
    const r = parseRoute();
    const running = r.view === 'lane' && runsOf(r.projectId).some((run) => run.status === 'running');
    live.textContent = running ? '● live' : '';
  }
}

export function coolingLeft(until) { return Math.max(1, Math.ceil((until - Date.now()) / 1000)); }
