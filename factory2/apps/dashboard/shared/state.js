// Shared state and utilities - no circular dependencies

import { GoldenLayout, LayoutConfig } from '../vendor/golden-layout.js';
import { fmtTime } from './dom.js';
import { createOutputPane } from '../panes/output.js';
import { createEnqueuePane } from '../panes/enqueue.js';
import { createQueuePane } from '../panes/queue.js';
import { createAdvancedPane } from '../panes/advanced.js';
import { createEventsPane } from '../panes/events.js';
import { createSidebarPane } from '../panes/sidebar.js';
import { createLaneHeaderPane } from '../panes/lane-header.js';
import { createPlanPane } from '../panes/plan.js';

const app = document.getElementById('app');
let appShell = null;
let sidebarShell = null;
let mainShell = null;

function ensureAppShell() {
  if (!appShell) {
    sidebarShell = h('div', { class: 'sidebar-shell' });
    mainShell = h('div', { class: 'main-shell' });
    appShell = h('div', { class: 'app' }, sidebarShell, mainShell);
    app.replaceChildren(appShell);
  }
  return { sidebarShell, mainShell };
}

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
  return DISPATCHES.map((value) => h('option', { value }, labels ? dispatchLabel(value) : value));
}

export function taskLabel(task) {
  if (task.kind !== 'prompt') return task.path;
  if (task.plan_path && task.prompt === 'continue') return `continue ${task.plan_path}`;
  if (task.plan_path && (task.iteration ?? 1) > 1) return `fresh ${task.plan_path}`;
  return task.prompt;
}

export function planContextOf(projectId) {
  const info = state.info?.projectId === projectId ? state.info : null;
  return info?.plan ?? null;
}

export function planContextNode(plan) {
  if (!plan) return null;
  const { percent, checked, total, next } = plan;
  if (percent !== undefined) {
    return h('span', { class: 'plan-progress' }, icon('📈'), ` ${percent}%`);
  }
  if (checked !== undefined && total !== undefined) {
    return h('span', { class: 'plan-progress' }, icon('📋'), ` ${checked}/${total}`);
  }
  if (next?.text) {
    return h('span', { class: 'plan-progress' }, icon('⏭️'), ` ${shortText(next.text)}`);
  }
  return null;
}

export function shortText(text, max = 48) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function modelHintNode(project) {
  if (!project.model) return [icon('⚙️'), ' Auto'];
  const summary = modelSummary(project);
  const now = Date.now();
  if (summary.preferredReady) {
    return [icon('✅'), ` ${project.model} preferred · next ready ${summary.next}`];
  }
  if (summary.preferredCooling) {
    const preferredModel = summary.preferred;
    const until = preferredModel?.cooldown_until ?? 0;
    const label = until > now ? `cooling (${coolingLeft(until)}s)` : 'cooling';
    const coolingEl = h('span', { class: 'warn', 'data-cooldown': until || '', 'data-before': 'cooling (', 'data-after': ')' }, label);
    return [icon('⏳'), ` prefers ${project.model} (`, coolingEl, `) · waiting for ${summary.waitingFor}`];
  }
  if (summary.preferredDisabled) {
    return [icon('⛔'), ` prefers ${project.model} (`, stateNode(summary.preferredDisabled), ') · disabled'];
  }
  if (summary.ready.length) {
    return [icon('✅'), ` ${summary.ready.length} ready · `, icon('⏳'), ` ${summary.cooling.length} cooling · `, icon('⏸️'), ` ${summary.disabled.length} disabled`];
  }
  if (summary.cooling.length) {
    return [icon('⏳'), ` all enabled models cooling down · next ${summary.waitingFor}`];
  }
  return summary.models.length === 0
    ? [icon('⚙️'), ' no models configured — open Models (M)']
    : [icon('⛔'), ' no model enabled — open Models (M)'];
}

function stateNode(state) {
  if (state === 'ready') return h('span', {}, 'ready');
  if (state === 'cooling') return h('span', { class: 'warn' }, 'cooling');
  return h('span', { class: 'muted' }, 'disabled');
}

export function modelSummary(project) {
  const models = queueSummary().models;
  const preferred = project.model ? models.find(m => m.identifier === project.model) : null;
  const ready = models.filter(m => m.enabled && !m.cooldown_until);
  const cooling = models.filter(m => m.enabled && m.cooldown_until);
  const disabled = models.filter(m => !m.enabled);
  const next = ready[0] ?? cooling[0] ?? null;
  return {
    preferred,
    preferredReady: preferred?.enabled && !preferred?.cooldown_until,
    preferredCooling: preferred?.enabled && preferred?.cooldown_until,
    preferredDisabled: preferred && !preferred.enabled,
    ready,
    cooling,
    disabled,
    next: next?.identifier,
    waitingFor: next?.identifier ?? 'none',
  };
}

export function modelCandidates(project) {
  let queue = listModels();
  if (queue.length === 0) return [];
  const byName = new Map(queue.map((model) => [model.identifier, model]));
  const enabled = queue
    .filter((model) => model.enabled)
    .toSorted((left, right) => left.priority - right.priority || left.created_at - right.created_at)
    .map((model) => model.identifier);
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
  if (candidates.length === 0) return null;
  return candidates.find((model) => {
    const m = listModels().find(m => m.identifier === model);
    return m && !m.cooldown_until;
  }) ?? null;
}

// Will be initialized by app.js
export let laneDock = null;
export let state = {
  snapshot: { projects: [], tasks: [], runs: [], model: '', models: [] },
  events: [],
  filter: { projectId: '', level: '' },
  eventFilter: '',
  eventLevelFilter: '',
  viewTaskId: null,
  outputRunId: null,
  outputs: new Map(),
  outputLoading: new Set(),
  outputEntries: [],
  expandedTools: new Set(),
  selectedEntryIndex: -1,
  outputFilter: '',
  scrollLock: false,
  fontSize: 1.0,
  info: null,
  notice: '',
  presets: [],
  draft: { repoPath: '', planPath: '', prompt: '', dispatch: 'continue', presetId: '', newModel: '' },
  outputEl: null,
  lastOutputAt: 0,
  ready: false,
  dock: { sidebar: localStorage.getItem('factory2.dock.sidebar') !== '0' },
  modal: { type: null, data: null },
  toasts: [],
  layout: {},
  focusedBeforeModal: null,
  selectedPlan: '',
  outputMeta: new Map(),
  runActivity: new Map(),
  queuePaused: false,
  queueKnown: false,
  theme: localStorage.getItem('factory2.theme') ?? 'auto',
  runFilter: { q: '', status: '', model: '', from: '', to: '' },
};

export function resolvedTheme() {
  if (state.theme === 'dark' || state.theme === 'light') return state.theme;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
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

export function setStateRefs(refs) {
  if (refs.state) state = refs.state;
  if (refs.listModels) listModels = refs.listModels;
}

let ws;
let nextId = 1;
let outputFrame = 0;
const pending = new Map();

// DOM helpers
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'on') for (const [event, fn] of Object.entries(value)) node.addEventListener(event, fn);
    else if (key === 'text') node.textContent = value;
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

export function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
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
  const queued = tasks.filter((t) => t.status === 'queued')
    .toSorted((left, right) => (left.priority ?? 0) - (right.priority ?? 0) || left.created_at - right.created_at);
  const retryable = tasks.some((t) => t.status === 'failed' || t.status === 'stopped');
  return { project, status: running ? 'running' : queued.length ? 'queued' : 'idle', tasks, queued, runs, running, retryable };
}

export function displayedRun(projectId) {
  const runs = runsOf(projectId).filter((r) => r.status === 'running');
  if (runs.length) return runs[0];
  return runsOf(projectId).toSorted((a, b) => b.started_at - a.started_at)[0] ?? null;
}

export function appendOutput(runId, text) {
  const next = (state.outputs.get(runId) ?? '') + text;
  if (next.length > 512_000) state.outputs.set(runId, next.slice(-512_000));
  else state.outputs.set(runId, next);
  if (runId === state.outputRunId) scheduleOutputRender();
  state.runActivity.set(runId, Date.now());
  laneDock?.components.get('queue')?.onOutput?.(runId);
}

export function ensureInfo(projectId) {
  if (state.info?.projectId === projectId) return;
  call('project.info', { id: projectId })
    .then((info) => { state.info = { ...info, projectId }; render(); })
    .catch(() => { /* info stays null */ });
}

export function continuePlan() {
  const r = parseRoute();
  if (r.view !== 'lane') return;
  const { tasks } = laneData(r.projectId);
  const lastPlan = tasks.toReversed().find((t) => t.kind === 'plan' && t.path);
  const info = state.info?.projectId === r.projectId ? state.info : null;
  const plan = state.draft.planPath.trim() || lastPlan?.path || info?.todoFiles?.[0];
  if (!plan) { fail(new Error('Pick a plan in the sidebar first, or type a plan path.')); return; }
  const prompt = state.draft.prompt.trim() || `Continue implementing the \`${plan}\` plan
- After completing work:
  - Update the plan to track progress and facilitate/clarify remaining work
  - git commit

- Minimize/batch unnecessary/redundant test executions, saving time/energy
- End your reply with one line: \`Plan progress: <N>%\` (estimated percentage of the plan completed so far).`;
  call('task.addPrompt', {
    projectId: r.projectId,
    prompt,
    planPath: plan,
    dispatch: state.draft.dispatch,
  }).catch(fail);
}

export function retryLast() {
  const r = parseRoute();
  if (r.view !== 'lane') return;
  const { tasks } = laneData(r.projectId);
  const last = tasks.toReversed().find((t) => t.status === 'failed' || t.status === 'stopped');
  if (!last) return;
  call('task.retry', { id: last.id }).catch(fail);
}

export function wrapUp() {
  const r = parseRoute();
  if (r.view !== 'lane') return;
  const { tasks } = laneData(r.projectId);
  const lastPlan = tasks.toReversed().find((t) => t.kind === 'plan' && t.path);
  const info = state.info?.projectId === r.projectId ? state.info : null;
  const plan = state.draft.planPath.trim() || lastPlan?.path || info?.todoFiles?.[0];
  if (!plan) { fail(new Error('Pick a plan in the sidebar first, or type a plan path.')); return; }
  const prompt = `Wrap it up — finish the ${plan} plan. Complete any remaining items, verify the changes, and commit.`;
  toast('Wrap-up queued — finishing current plan', 'info');
  call('task.addPrompt', {
    projectId: r.projectId,
    prompt,
    planPath: plan,
    dispatch: state.draft.dispatch,
  }).catch(fail);
}

export function toggleSidebar() {
  state.dock.sidebar = !state.dock.sidebar;
  localStorage.setItem('factory2.dock.sidebar', state.dock.sidebar ? '1' : '0');
  destroyDock();
  render();
}

export function registerLaneForm() {
  return h('button', {
    class: 'add-lane-btn',
    on: { click: () => { state.modal = { type: 'addLane', data: {} }; render(); } },
  }, icon('➕'), ' Add lane');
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

export function modelSelect(project) {
  const select = h('select', {
    class: 'model-select',
    'aria-label': 'Lane model preference',
    title: 'Auto follows the model queue. A specific model is tried first; if it cools down, the next ready model takes over.',
    on: { change: (event) => {
      if (!project) return;
      call('project.setModel', { id: project.id, model: event.target.value || null }).catch(fail);
    } },
  });
  fillModelSelect(select, project);
  return select;
}

export function scheduleOutputRender() {
  if (outputFrame) return;
  outputFrame = requestAnimationFrame(() => {
    outputFrame = 0;
    laneDock?.components.get('output')?.render?.();
  });
}

export function ensureRunOutput(runId) {
  if (!runId || state.outputs.has(runId) || state.outputLoading.has(runId)) return;
  state.outputLoading.add(runId);
  call('run.get', { id: runId })
    .then((run) => {
      if (!state.outputs.has(run.id)) state.outputs.set(run.id, run.output ?? '');
      if (state.outputRunId === run.id) scheduleOutputRender();
      laneDock?.components.get('queue')?.onOutput?.(run.id);
    })
    .catch(() => { /* output stays empty until the run streams */ })
    .finally(() => state.outputLoading.delete(runId));
}

export function call(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    if (!ws || ws.readyState !== 1) { pending.delete(id); reject(new Error('not connected')); return; }
    ws.send(JSON.stringify({ id, method, params }));
  });
}

export function fail(error) {
  state.notice = error instanceof Error ? error.message : String(error);
  render();
}

export function toast(message, type = 'info', duration = 3000) {
  const id = Date.now() + Math.random();
  state.toasts.push({ id, message, type, duration });
  render();
  setTimeout(() => {
    state.toasts = state.toasts.filter((t) => t.id !== id);
    render();
  }, duration);
}

export function destroyDock() {
  if (!laneDock) return;
  laneDock.observer?.disconnect();
  laneDock.media?.removeEventListener('change', laneDock.onMedia);
  try { laneDock.layout.destroy(); } catch { /* already gone */ }
  laneDock = null;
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
  if (r.view === 'lane') {
    if (!laneDock) initDock(r.projectId);
    else if (laneDock.projectId !== r.projectId) { destroyDock(); initDock(r.projectId); }
    else updateDock(r.projectId);
  } else {
    destroyDock();
    const { sidebarShell, mainShell } = ensureAppShell();
    sidebarShell.replaceChildren(sidebar(r));
    mainShell.replaceChildren(h('main', {}, mainView(r)));
  }
  for (const stale of app.querySelectorAll(':scope > .modal, :scope > .toast-container')) stale.remove();
  if (state.modal.type === 'addLane') {
    app.appendChild(createAddLaneModal());
  } else if (state.modal.type === 'hotkeys') {
    app.appendChild(createHotkeysModal());
  } else if (state.modal.type === 'commandPalette') {
    app.appendChild(createCommandPalette());
  }
  if (state.toasts.length) {
    const toastContainer = h('div', { class: 'toast-container' },
      ...state.toasts.map((t) => h('div', { class: `toast ${t.type}` },
        h('span', {}, t.message),
        h('button', { class: 'toast-close', on: { click: () => { state.toasts = state.toasts.filter((x) => x.id !== t.id); render(); } } }, '✕'),
      )),
    );
    app.appendChild(toastContainer);
  }
  if (focusDesc && previouslyFocused && !previouslyFocused.isConnected) {
    const replacement = findFocusable(app, focusDesc) ?? findFocusable(document.body, focusDesc);
    if (replacement) {
      replacement.focus();
      replacement.scrollIntoView?.({ block: 'nearest' });
    }
  }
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
    if (!next) {
      el.textContent = `⛔ no ready model — ${lane.queued.length} queued · open 🧠 Models (M)`;
      return;
    }
  }
  const run = displayedRun(r.projectId);
  if (!run) { el.textContent = ''; return; }
  const model = run.model ? ` · ${run.model.split('/').pop()}` : '';
  if (run.status !== 'running') {
    const took = run.ended_at ? ` · took ${Math.round((run.ended_at - run.started_at) / 1000)}s` : '';
    const next = run.status === 'failed'
      ? ' — 🔄 Retry (R) or 🧠 switch model (M)'
      : run.status === 'stopped' ? ' — 🔄 Retry (R)' : '';
    el.textContent = `${STATUS_ICONS[run.status] ?? '•'} ${run.status}${model}${run.error ? `: ${run.error}` : ''}${took}${next}`;
    return;
  }
  const age = Math.max(0, Math.round((Date.now() - run.started_at) / 1000));
  const idle = state.outputRunId === run.id && state.lastOutputAt
    ? ` · last output ${Math.max(0, Math.round((Date.now() - state.lastOutputAt) / 1000))}s ago`
    : '';
  el.textContent = `🏃 running${model} · started ${age}s ago${idle}`;
}

function overviewModelText(project) {
  const summary = modelSummary(project);
  if (project.model) {
    const preferred = summary.preferred;
    const label = preferred
      ? (preferred.enabled ? (preferred.cooldown_until ? 'cooling' : 'ready') : 'disabled')
      : 'not in queue';
    const tail = summary.ready.length ? ` · next ${summary.next}` : summary.cooling.length ? ' · all cooling' : '';
    return `prefers ${project.model} (${label})${tail}`;
  }
  if (summary.ready.length) return `next ${summary.next}`;
  if (summary.cooling.length) return 'all cooling';
  return summary.models.length === 0 ? 'no models configured' : 'no model enabled';
}

function systemStatusBar() {
  const models = queueSummary().models;
  const enabled = models.filter((model) => model.enabled);
  const ready = enabled.filter((model) => !model.cooldown_until);
  const cooling = enabled.filter((model) => model.cooldown_until);
  const tasks = state.snapshot.tasks;
  const runs = state.snapshot.runs;
  const queued = tasks.filter((task) => task.status === 'queued').length;
  const failed = tasks.filter((task) => task.status === 'failed').length;
  const active = runs.filter((run) => run.status === 'running').length;
  const modelTone = enabled.length === 0 ? 'bad' : ready.length === 0 ? 'warn' : '';
  const nextCooling = cooling.toSorted((a, b) => a.cooldown_until - b.cooldown_until)[0];
  const modelDetail = models.length === 0
    ? 'no models configured'
    : enabled.length === 0
      ? 'no models enabled'
      : ready.length > 0
        ? `${ready.length} ready · next ${ready[0].identifier}`
        : `all cooling · next ${nextCooling.identifier} in ${coolingLeft(nextCooling.cooldown_until)}s`;
  return h('div', { class: 'status-strip', role: 'status', 'aria-label': 'System status' },
    h('a', { class: `status-pill ${modelTone}`, href: '#/models', title: 'Open the model queue (M)' },
      h('span', { class: 'status-label' }, icon('🧠'), ' Models'),
      h('span', {}, modelDetail),
    ),
    h('span', { class: `status-pill ${queued ? 'warn' : ''}` },
      h('span', { class: 'status-label' }, icon('⏳'), ' Queue'),
      h('span', {}, `${queued} waiting`),
    ),
    h('span', { class: `status-pill ${active ? 'live' : ''}` },
      h('span', { class: 'status-label' }, icon('🏃'), ' Running'),
      h('span', {}, String(active)),
    ),
    h('span', { class: `status-pill ${failed ? 'bad' : ''}` },
      h('span', { class: 'status-label' }, icon('❌'), ' Failed'),
      h('span', {}, String(failed)),
    ),
  );
}

function overviewView() {
  const snap = state.snapshot;
  const cards = snap.projects.map((project) => {
    const data = laneData(project.id);
    const failed = data.tasks.filter((task) => task.status === 'failed').length;
    const plan = planContextOf(project.id);
    return h('a', { class: 'lane-card', href: `#lane/${project.id}` },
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
        h('span', {}, icon('❌'), ` ${failed} failed`),
        h('span', {}, icon('📊'), ` ${data.runs.length} run${data.runs.length === 1 ? '' : 's'}`),
        project.session_id
          ? h('span', {}, icon('🔗'), ` session ${project.session_id.slice(0, 10)}…`)
          : h('span', {}, icon('⚪'), ' no session'),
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
    snap.projects.length === 0
      ? h('p', { class: 'empty' }, 'No lanes yet — register a repository in the sidebar.')
      : h('div', { class: 'lane-cards' }, ...cards),
  );
}

function runsView() {
  const filter = state.runFilter;
  const models = [...new Set(state.snapshot.runs.map((run) => run.model).filter(Boolean))].sort();
  const statuses = ['running', 'done', 'failed', 'stopped', 'yielded'];
  const tbody = h('tbody');
  const countEl = h('span', { class: 'muted small' });

  const qInput = h('input', {
    type: 'search', placeholder: 'Task or run ID…', 'aria-label': 'Search runs by task or run ID',
    value: filter.q,
    on: { input: (event) => { filter.q = event.target.value; applyRuns(); } },
  });
  const statusSelect = h('select', {
    'aria-label': 'Filter runs by status',
    on: { change: (event) => { filter.status = event.target.value; applyRuns(); } },
  },
    h('option', { value: '' }, 'Any status'),
    ...statuses.map((status) => h('option', { value: status }, status)),
  );
  statusSelect.value = filter.status;
  const modelSelect = h('select', {
    'aria-label': 'Filter runs by model',
    on: { change: (event) => { filter.model = event.target.value; applyRuns(); } },
  },
    h('option', { value: '' }, 'Any model'),
    ...models.map((model) => h('option', { value: model }, model)),
  );
  modelSelect.value = filter.model;
  const fromInput = h('input', {
    type: 'date', 'aria-label': 'Runs started on or after',
    value: filter.from,
    on: { change: (event) => { filter.from = event.target.value; applyRuns(); } },
  });
  const toInput = h('input', {
    type: 'date', 'aria-label': 'Runs started on or before',
    value: filter.to,
    on: { change: (event) => { filter.to = event.target.value; applyRuns(); } },
  });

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
    tbody.replaceChildren(...(runs.length
      ? runs.map(row)
      : [h('tr', {}, h('td', { colspan: '8', class: 'empty' }, 'No runs match these filters.'))]));
    countEl.textContent = `${runs.length} of ${state.snapshot.runs.length} runs`;
  }

  applyRuns();
  return h('div', { class: 'stack' },
    h('header', { class: 'spread' },
      h('h2', {}, icon('📊'), ' Runs'),
      countEl,
    ),
    h('div', { class: 'row filter-bar run-filters' }, qInput, statusSelect, modelSelect, fromInput, toInput),
    h('div', { class: 'run-table-wrap' },
      h('table', { class: 'run-table' },
        h('thead', {}, h('tr', {},
          h('th', {}, 'Status'), h('th', {}, 'Task'), h('th', {}, 'Run'),
          h('th', {}, 'Model'), h('th', {}, 'Lane'), h('th', {}, 'Started'),
          h('th', {}, 'Took'), h('th', {}, 'Error'),
        )),
        tbody,
      ),
    ),
  );
}

export function mainView(r) {
  if (r.view === 'activity') return activityView();
  if (r.view === 'models') return modelsView();
  if (r.view === 'runs') return runsView();
  return overviewView();
}

export function sidebar(r) {
  const projects = state.snapshot.projects;
  return h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' },
      h('h1', {}, icon('📁'), ' Lanes'),
      h('p', { class: 'brand-sub' }, projects.length ? `${projects.length} lane${projects.length === 1 ? '' : 's'}` : 'No lanes yet'),
    ),
    h('nav', {},
      h('a', { class: 'nav-overview' + (r.view === 'overview' ? ' active' : ''), href: '#', on: { click: (e) => { e.preventDefault(); location.hash = ''; } } }, icon('🏠'), h('span', {}, 'Overview')),
      h('a', { class: 'nav-models' + (r.view === 'models' ? ' active' : ''), href: '#/models' }, icon('🧠'), h('span', {}, 'Models'), h('kbd', { class: 'key key-models' }, 'M')),
      h('a', { class: 'nav-activity' + (r.view === 'activity' ? ' active' : ''), href: '#/activity' }, icon('📜'), h('span', {}, 'Activity')),
      h('a', { class: 'nav-runs' + (r.view === 'runs' ? ' active' : ''), href: '#/runs' }, icon('📊'), h('span', {}, 'Runs')),
      ...projects.map((project) => h('a', { class: 'nav-lane' + (r.view === 'lane' && r.projectId === project.id ? ' active' : ''), href: `#lane/${project.id}` }, icon('📁'), h('span', {}, project.name))),
    ),
    h('div', { class: 'side-group' }, icon('➕'), ' Add lane'),
    registerLaneForm(),
    h('div', { class: 'side-group' }, icon('⌨️'), ' Help'),
    h('button', {
      class: 'help-btn',
      title: 'Keyboard shortcuts (?)',
      on: { click: () => { state.modal = { type: 'hotkeys', data: {} }; render(); } },
    }, '?'),
    h('button', {
      class: 'theme-btn',
      title: 'Toggle light/dark theme',
      on: { click: () => toggleTheme() },
    }, icon(resolvedTheme() === 'light' ? '🌙' : '☀️'), resolvedTheme() === 'light' ? ' Dark theme' : ' Light theme'),
    state.notice ? h('p', { class: 'error small' }, icon('⚠️'), ' ', state.notice) : null,
  );
}

export function activityView() {
  const projectFilter = h('select', {
    'aria-label': 'Project filter',
    on: { change: (event) => { state.filter.projectId = event.target.value; render(); } },
  },
    h('option', { value: '' }, 'all lanes'),
    ...state.snapshot.projects.map((project) => h('option', { value: project.id }, project.name)),
  );
  projectFilter.value = state.filter.projectId;
  const levelFilter = h('select', {
    'aria-label': 'Level filter',
    on: { change: (event) => { state.filter.level = event.target.value; render(); } },
  },
    h('option', { value: '' }, 'all levels'),
    ...['info', 'warn', 'error'].map((level) => h('option', { value: level }, `${STATUS_ICONS[level]} ${level}`)),
  );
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

export function modelsView() {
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
  const addInput = h('input', {
    'aria-label': 'New model identifier',
    placeholder: 'provider/model-id (as opencode --model prints it)',
    value: state.draft.newModel,
    on: { input: (event) => { state.draft.newModel = event.target.value; } },
  });
  const addForm = h('form', {
    class: 'row add-model',
    on: { submit: (event) => {
      event.preventDefault();
      const identifier = addInput.value.trim();
      if (!identifier) return;
      call('model.add', { identifier }).then(() => {
        state.notice = '';
        state.draft.newModel = '';
        addInput.value = '';
        state.notice = '✅ Model added';
        setTimeout(() => { if (state.notice === '✅ Model added') { state.notice = ''; render(); } }, 2000);
        render();
      }).catch(fail);
    } },
  }, addInput, h('button', { type: 'submit' }, icon('➕'), ' Add'));

  // Fetch from API
  const apiProviderInput = h('input', {
    'aria-label': 'Provider ID (e.g., openai, anthropic, openscale)',
    placeholder: 'provider-id',
    value: state.draft.apiProvider,
    on: { input: (event) => { state.draft.apiProvider = event.target.value; } },
  });
  const apiFetchBtn = h('button', {
    type: 'button',
    on: { click: async () => {
      const provider = apiProviderInput.value.trim();
      if (!provider) return;
      apiFetchBtn.disabled = true;
      apiFetchBtn.textContent = '⏳ Fetching...';
      const apiModels = await fetchModelsFromApi(provider);
      if (apiModels.length > 0) {
        let added = 0;
        for (const model of apiModels) {
          try {
            await call('model.add', { identifier: model });
            added++;
          } catch { /* already exists */ }
        }
        state.notice = `✅ Added ${added} model(s) from ${provider}`;
      } else {
        state.notice = `⚠️ No models found for provider "${provider}"`;
      }
      setTimeout(() => { if (state.notice?.startsWith('✅') || state.notice?.startsWith('⚠️')) { state.notice = ''; render(); } }, 3000);
      apiFetchBtn.disabled = false;
      apiFetchBtn.textContent = '🔄 Fetch from API';
      render();
    } },
  }, '🔄 Fetch from API');
  const apiForm = h('form', {
    class: 'row add-model',
    on: { submit: (event) => { event.preventDefault(); apiFetchBtn.click(); } },
  }, apiProviderInput, apiFetchBtn);
  const rows = models.map((model, index) => {
    const availability = modelAvailability(model);
    const badge = h('span', { class: `badge ${availability}` }, badgeIcon(availability), ` ${availability}`);
    const up = h('button', {
      class: 'small',
      title: `Move ${model.identifier} up`,
      'aria-label': `Move ${model.identifier} up`,
      disabled: index === 0,
      on: { click: () => move(index, -1) },
    }, '↑');
    const down = h('button', {
      class: 'small',
      title: `Move ${model.identifier} down`,
      'aria-label': `Move ${model.identifier} down`,
      disabled: index === ids.length - 1,
      on: { click: () => move(index, 1) },
    }, '↓');
    const retry = availability === 'cooling' ? h('button', {
      class: 'small',
      title: 'Clear the cooldown and make this model available now',
      on: { click: () => call('model.retry', { id: model.id }).catch(fail) },
    }, icon('🔄'), ' Retry now') : null;
    const remove = h('button', {
      class: 'small',
      title: `Remove ${model.identifier} from the queue`,
      on: { click: () => {
        if (!confirm(`Remove ${model.identifier} from the model queue?`)) return;
        call('model.remove', { id: model.id }).catch(fail);
      } },
    }, icon('🗑'), ' Remove');
    return h('li', { class: `model ${availability}` },
      h('div', { class: 'row' },
        h('code', { class: 'model-id' }, model.identifier),
        h('span', { class: 'model-rank small muted' }, `#${index + 1}`),
      ),
      h('div', { class: 'row' }, badge),
      h('label', { class: 'row model-enabled', title: 'Enabled models take part in the selection queue' },
        h('input', {
          type: 'checkbox',
          checked: model.enabled,
          'aria-label': `Enable ${model.identifier}`,
          on: { change: (event) => {
            call('model.setEnabled', { id: model.id, enabled: event.target.checked }).catch(fail);
          } },
        }),
        h('span', { class: 'small muted' }, icon(model.enabled ? '✅' : '⚪'), ' enabled'),
      ),
      h('span', { class: 'row' }, up, down, retry, remove),
    );
  });
  let note = null;
  if (models.length === 0) {
    note = h('p', { class: 'notice' }, icon('💡'), ' No models in the queue yet. Add one below. The first model is the default; failures trigger cooldown and fallback to the next enabled model.');
  }
  const counts = [
    icon('✅'), ` ${summary.enabled.length} enabled · `,
    icon('🟢'), ` ${summary.ready.length} ready · `,
    icon('⏳'), ` ${summary.cooling.length} cooling · `,
    icon('⏸️'), ` ${summary.disabled.length} disabled`,
  ];
  return h('div', { class: 'stack models-page' },
    h('header', { class: 'spread' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('🧠'), ' Models'),
        h('p', { class: 'muted small' },
          'Top to bottom is the model queue. Each task uses the first ready model; a failed model cools down and is skipped until its timer ends.'),
      ),
      h('span', { class: 'muted small', role: 'status' }, ...counts),
    ),
    note,
    h('section', { class: 'panel stack' },
      h('div', { class: 'side-group' }, icon('➕'), ' Add to queue'),
      addForm,
      h('p', { class: 'small muted' },
        'Models are enabled when added. Use ↑↓ to set priority; a lane model preference is tried first, then the queue takes over.'),
    ),
    h('section', { class: 'panel stack' },
      h('div', { class: 'side-group' }, icon('🔄'), ' Fetch from opencode API'),
      apiForm,
      h('p', { class: 'small muted' },
        'Enter a provider ID (e.g., openai, anthropic, openscale) to fetch available models and add them to the queue.'),
    ),
    models.length === 0
      ? null
      : h('ul', { class: 'model-list', 'aria-label': 'Model selection queue' }, ...rows),
  );
}

export function queueSummary() {
  const models = listModels();
  const enabled = models.filter((m) => m.enabled);
  const ready = enabled.filter((m) => !m.cooldown_until);
  const cooling = enabled.filter((m) => m.cooldown_until);
  const disabled = models.filter((m) => !m.enabled);
  return { models, enabled, ready, cooling, disabled, summary: { enabled, ready, cooling, disabled } };
}

export function listModels() {
  return state.snapshot.models;
}

async function fetchModelsFromApi(provider) {
  try {
    const result = await call('model.fetch', { provider });
    return result.models ?? [];
  } catch (error) {
    fail(error);
    return [];
  }
}

export function modelAvailability(model) {
  return !model.enabled ? 'disabled' : model.cooldown_until && model.cooldown_until > Date.now() ? 'cooling' : 'ready';
}

export function createAddLaneModal() {
  const input = h('input', {
    placeholder: '/path/to/repo',
    'aria-label': 'Repository path',
    value: state.draft.repoPath,
    on: { input: (event) => { state.draft.repoPath = event.target.value; } },
  });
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
          call('project.add', { repoPath: value }).then(() => {
            state.draft.repoPath = '';
            input.value = '';
            state.modal = { type: null, data: null };
            render();
          }).catch(fail);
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
    { key: 'A', label: 'Focus Add task (lane)', tone: 'add', action: () => { if (focusPane('enqueue')) laneDock?.components.get('enqueue')?.focus?.(); } },
    { key: 'T', label: 'Focus Tasks (lane)', tone: 'queue', action: () => focusPane('queue') },
    { key: 'S', label: 'Focus Settings (lane)', tone: 'models', action: () => focusPane('advanced') },
    { key: 'L', label: 'Focus Log (lane)', tone: 'muted', action: () => focusPane('events') },
    { key: 'M', label: 'Open Models', tone: 'models', action: () => { location.hash = '#/models'; } },
    { key: 'B', label: 'Toggle Sidebar', tone: 'sidebar', action: toggleSidebar },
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
    { key: 'B', label: 'Toggle Sidebar', action: toggleSidebar, tone: 'sidebar' },
    { key: '?', label: 'Show Hotkeys', action: () => { state.modal = { type: 'hotkeys', data: {} }; render(); }, tone: 'help' },
    { key: 'N', label: 'New Lane', action: () => { state.modal = { type: 'addLane', data: {} }; render(); }, tone: 'add' },
  ];
  const input = h('input', {
    placeholder: 'Type a command…',
    'aria-label': 'Command palette',
    on: { input: (e) => { state.commandFilter = e.target.value; renderCommandPalette(); } },
  });
  const list = h('ul', { class: 'command-list' });
  function renderCommandPalette() {
    const filter = (state.commandFilter || '').toLowerCase();
    const filtered = commands.filter((c) => c.label.toLowerCase().includes(filter) || c.key.toLowerCase().includes(filter));
    list.replaceChildren(...filtered.map((cmd) => h('li', {
      class: 'command-item',
      on: { click: () => { cmd.action(); state.modal = { type: null, data: null }; render(); } },
    },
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

export function initDock(projectId) {
  ensureInfo(projectId);
  const host = h('div', { id: 'lane-dock', class: 'lane-dock' });
  app.replaceChildren(h('main', { class: 'lane-host' }, host));
  laneDock = {
    projectId, host, components: new Map(), layout: null, narrow: false,
    media: null, onMedia: null, observer: null,
    projectsKey: state.snapshot.projects.map((p) => p.id).join(','),
  };
  try {
    laneDock.layout = new GoldenLayout(host);
  } catch (error) {
    console.error('[dock] init failed', error);
    return;
  }
  laneDock.media = window.matchMedia('(max-width: 50rem)');
  laneDock.narrow = laneDock.media.matches;
  laneDock.onMedia = () => {
    if (!laneDock || laneDock.media.matches === laneDock.narrow) return;
    laneDock.narrow = laneDock.media.matches;
    loadDockLayout(laneDock, laneDock.narrow
      ? outputOnlyDockConfig()
      : (state.dock.sidebar ? defaultDockConfig() : outputOnlyDockConfig()));
  };
  laneDock.media.addEventListener('change', laneDock.onMedia);
  laneDock.observer = new ResizeObserver(() => { laneDock?.layout?.updateSizeFromContainer(); });
  laneDock.observer.observe(host);
  registerDockComponents(laneDock);
  laneDock.layout.on('stateChanged', () => saveDockLayout(laneDock));
  loadDockLayout(laneDock, loadSavedLayouts()[projectId] ?? (state.dock.sidebar ? defaultDockConfig() : outputOnlyDockConfig()));
  updateDock(projectId);
}

export function focusPane(type) {
  if (!laneDock) return false;
  let item = null;
  try {
    item = laneDock.layout.getAllContentItems().find((entry) => entry.componentType === type) ?? null;
  } catch { return false; }
  if (!item) return false;
  try { laneDock.layout.focusComponent(item, true); } catch { return false; }
  return true;
}

export function updateDock(projectId) {
  const data = laneData(projectId);
  fillLaneHeader(laneDock, data);
  for (const [type, pane] of laneDock.components) {
    if (pane.update) pane.update(projectId, data);
  }
}

export function fillLaneHeader(dock, data) {
  const headerPane = dock.components.get('lane-header');
  if (headerPane && headerPane.update) {
    headerPane.update(dock.projectId, data);
  }
}

const LAYOUT_KEY = 'factory2.layouts.v3';

function normalizeDockConfig(config) {
  if (!config) return null;
  return config.resolved ? LayoutConfig.fromResolved(config) : config;
}

function loadDockLayout(dock, config) {
  dock.components.clear();
  try {
    dock.layout.loadLayout(normalizeDockConfig(config));
    return true;
  } catch (error) {
    console.error('[dock] loadLayout failed, falling back to default', error);
    try {
      dock.components.clear();
      dock.layout.loadLayout(state.dock.sidebar ? defaultDockConfig() : outputOnlyDockConfig());
      return true;
    } catch (fallbackError) {
      console.error('[dock] fallback loadLayout failed', fallbackError);
      return false;
    }
  }
}

function saveDockLayout(dock) {
  if (!dock.layout?.isInitialised) return;
  const layouts = loadSavedLayouts();
  try {
    layouts[dock.projectId] = dock.layout.saveLayout();
  } catch (error) {
    console.error('[dock] saveLayout failed', error);
    return;
  }
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(layouts));
}

export function loadSavedLayouts() {
  try {
    return JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function defaultDockConfig() {
  return {
    content: [{
      type: 'row',
      content: [
        { type: 'component', componentName: 'lane-header', componentState: {} },
        {
          type: 'column',
          width: 30,
          content: [
            { type: 'component', componentName: 'enqueue', componentState: {} },
            { type: 'component', componentName: 'queue', componentState: {} },
            { type: 'component', componentName: 'events', componentState: {} },
            { type: 'component', componentName: 'advanced', componentState: {} },
            { type: 'component', componentName: 'sidebar', componentState: {} },
          ],
        },
        {
          type: 'column',
          content: [
            { type: 'component', componentName: 'output', componentState: {} },
          ],
        },
      ],
    }],
  };
}

function outputOnlyDockConfig() {
  return {
    content: [{
      type: 'column',
      content: [
        { type: 'component', componentName: 'lane-header', componentState: {} },
        { type: 'component', componentName: 'output', componentState: {} },
      ],
    }],
  };
}

export function registerDockComponents(dock) {
  const factories = {
    output: createOutputPane,
    enqueue: createEnqueuePane,
    queue: createQueuePane,
    advanced: createAdvancedPane,
    events: createEventsPane,
    sidebar: createSidebarPane,
    'lane-header': createLaneHeaderPane,
    plan: createPlanPane,
  };
  for (const [type, make] of Object.entries(factories)) {
    dock.layout.registerComponentFactoryFunction(type, (container) => {
      const pane = make();
      container.element.appendChild(pane.el);
      dock.components.set(type, pane);
      return pane;
    });
  }
}

export function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const banner = () => document.querySelector('.conn-banner');
  ws = new WebSocket(`${protocol}//${location.host}/ws`);
  ws.onopen = () => {
    banner()?.classList.add('hidden');
    state.ready = true;
    call('prompt.presets').then((list) => {
      state.presets = list;
      if (laneDock) laneDock.components.get('enqueue')?.update?.(laneDock.projectId);
      render();
    }).catch(() => { /* presets optional */ });
    call('event.list', { limit: 200 }).then((list) => {
      state.events = list;
      applyFilters();
    }).catch(() => { /* retried on reconnect */ });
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
      if (run) {
        run.context_tokens = msg.contextTokens;
        run.context_window = msg.contextWindow;
        run.context_source = msg.source;
      }
      if (msg.runId === state.outputRunId) {
        laneDock?.components.get('output')?.setContext?.(msg.contextTokens, msg.contextWindow, msg.source);
      }
      laneDock?.components.get('queue')?.onContext?.(msg.runId);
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
    if (until <= now) {
      el.removeAttribute('data-cooldown');
      el.removeAttribute('data-before');
      el.removeAttribute('data-after');
      render();
    } else {
      el.textContent = `${before}${coolingLeft(until)}s${after}`;
    }
  }
  for (const el of document.querySelectorAll('[data-started]')) {
    const started = Number(el.getAttribute('data-started'));
    if (started) el.textContent = `${fmtDuration(now - started)} elapsed`;
  }
  for (const el of document.querySelectorAll('[data-stall-last]')) {
    const last = Number(el.getAttribute('data-stall-last'));
    const stallMs = Number(el.getAttribute('data-stall-ms'));
    if (!last || !stallMs) continue;
    const idle = now - last;
    const stalled = idle >= stallMs * 0.8;
    el.hidden = !stalled;
    if (stalled) el.textContent = `⚠️ stalled (${fmtDuration(idle)})`;
  }
  if (expired) render();
  applyFilters();
}

export function applyFilters() {
  const projectName = (id) => currentProject(id)?.name ?? id;
  const matches = (entry, projectId) =>
    (!projectId || entry.project_id === projectId)
    && (!state.filter.level || entry.level === state.filter.level);
  const fill = (id, entries) => {
    const list = document.getElementById(id);
    if (!list) return;
    list.replaceChildren(...entries.slice(0, 300).map((entry) => h('li', { class: `event ${entry.level}` },
      h('span', { class: 'muted small' }, fmtTime(entry.ts)),
      statusBadge(entry.level),
      h('span', { class: 'small' }, entry.type),
      entry.project_id ? h('span', { class: 'small muted' }, projectName(entry.project_id)) : null,
      entry.payload
        ? h('span', { class: 'small muted event-payload' }, JSON.stringify(entry.payload).slice(0, 140))
        : null,
    )));
  };
  if (laneDock) {
    const laneEntries = state.events.filter((entry) => matches(entry, laneDock.projectId));
    const filtered = laneEntries.filter(e => {
      const text = (state.eventFilter || '').toLowerCase();
      const level = state.eventLevelFilter || '';
      return (!text || JSON.stringify(e).toLowerCase().includes(text)) && (!level || e.level === level);
    });
    fill('lane-events', filtered);
  }
  fill('all-events', state.events.filter((entry) => matches(entry, state.filter.projectId)));
  const live = document.getElementById('output-live');
  if (live) {
    const r = parseRoute();
    const running = r.view === 'lane' && runsOf(r.projectId).some((run) => run.status === 'running');
    live.textContent = running ? '● live' : '';
  }
}

export function coolingLeft(until) {
  return Math.max(1, Math.ceil((until - Date.now()) / 1000));
}