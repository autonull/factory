// Shared state, RPC, and view composition for the dashboard.

import { EVENTS_DISPLAY_LIMIT, TOAST_DEFAULT_DURATION, STATUS_ICONS, DISPATCHES } from './constants.js';
import {
  h, icon, badgeIcon, statusBadge, fmtTime, makeButton, copyToClipboard, downloadBlob,
  focusDescriptor, restoreFocusDescriptor,
} from './dom.js';
import {
  fmtDuration, coolingLeft, isCooling, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, taskLabel, shortText, lastLines, displayedRunFrom,
  resolvePlanPathFrom, queueSummaryFromModels, filterEvents,
} from './helpers.js';
import { createLaneController, destroyLaneController } from './lane.js';

export { h, icon, badgeIcon, statusBadge, fmtTime, makeButton, copyToClipboard, downloadBlob };
export {
  fmtDuration, coolingLeft, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, taskLabel, shortText, lastLines, filterEvents,
};
export { STATUS_ICONS, DISPATCHES };
export { GAP_MARKER_THRESHOLD_MS, OUTPUT_ENTRIES_MAX } from './constants.js';

const app = document.getElementById('app');
let shell = null;
let pendingFocus = null;

function savedFontSize() {
  const value = parseFloat(localStorage.getItem('factory2.fontSize') ?? '');
  return Number.isFinite(value) && value >= 0.7 && value <= 1.3 ? value : 1.0;
}

function initialSidebarOpen() {
  const saved = localStorage.getItem('factory2.sidebarOpen');
  if (saved !== null) return saved !== '0';
  return !(typeof window !== 'undefined' && window.matchMedia?.('(max-width: 50rem)').matches);
}

export let state = {
  snapshot: { projects: [], tasks: [], runs: [], model: '', models: [], limits: {} },
  events: [],
  filter: { projectId: '', level: '', q: '' },
  eventFilter: '',
  eventLevelFilter: '',
  viewTaskId: null,
  outputRunId: null,
  outputs: new Map(),
  outputLoading: new Set(),
  outputEntries: [],
  outputParseCache: new Map(), // runId -> { entries, consumedLength, lastGapMs }
  showEarlierCount: 0, // how many extra entries to show beyond OUTPUT_ENTRIES_MAX
  expandedTools: new Set(),
  selectedEntryIndex: -1,
  outputFilter: '',
  scrollLock: false,
  fontSize: savedFontSize(),
  info: null,
  notice: '',
  presets: [],
  draft: {
    repoPath: '', planPath: '', prompt: '', dispatch: 'continue',
    presetId: '', newModel: '', apiProvider: '',
  },
  commandFilter: '',
  commandSelected: 0,
  modelFilter: '',
  laneFilter: '',
  modelsShowAll: false,
  modelFetchPreview: null,
  modelHealth: null,
  lastOutputAt: 0,
  ready: false,
  sidebarOpen: initialSidebarOpen(),
  laneTab: localStorage.getItem('factory2.laneTab') || 'tasks',
  modal: { type: null, data: null },
  focusedBeforeModal: null,
  toasts: [],
  selectedPlan: '',
  outputMeta: new Map(),
  runActivity: new Map(),
  queuePaused: false,
  queueKnown: false,
  theme: localStorage.getItem('factory2.theme') ?? 'auto',
  runFilter: { q: '', status: '', model: '', from: '', to: '' },
  lane: null,
  activityRefresh: null,
};

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* RPC + notifications                                                 */
/* ------------------------------------------------------------------ */

let ws;
let nextId = 1;
let outputTimer = 0;
let lastOutputRenderAt = 0;
const pending = new Map();

export function call(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    if (!ws || ws.readyState !== 1) { pending.delete(id); reject(new Error('not connected')); return; }
    ws.send(JSON.stringify({ id, method, params }));
  });
}

export function fail(error) {
  const message = error instanceof Error ? error.message : String(error);
  state.notice = message;
  toast(message, 'error', 5000);
}

export function toast(message, type = 'info', duration = TOAST_DEFAULT_DURATION) {
  const text = String(message ?? '');
  const id = Date.now() + Math.random();
  state.toasts.push({ id, message: text, type, duration });
  render();
  setTimeout(() => {
    state.toasts = state.toasts.filter((item) => item.id !== id);
    render();
  }, duration);
}

/* ------------------------------------------------------------------ */
/* Domain helpers                                                      */
/* ------------------------------------------------------------------ */

export function currentProject(projectId) {
  return state.snapshot.projects.find((project) => project.id === projectId);
}

export function runsOf(projectId) {
  return state.snapshot.runs.filter((run) => run.project_id === projectId);
}

function tasksOf(projectId) {
  return state.snapshot.tasks.filter((task) => task.project_id === projectId);
}

export function laneData(projectId) {
  const project = currentProject(projectId);
  const tasks = tasksOf(projectId);
  const runs = runsOf(projectId);
  const runningTasks = tasks.filter((task) => task.status === 'running');
  const queued = tasks
    .filter((task) => task.status === 'queued' || task.status === 'pending')
    .toSorted((left, right) => (left.priority ?? 0) - (right.priority ?? 0) || (left.created_at ?? 0) - (right.created_at ?? 0));
  const history = tasks
    .filter((task) => ['done', 'failed', 'stopped'].includes(task.status))
    .toSorted((left, right) => (right.updated_at ?? right.created_at ?? 0) - (left.updated_at ?? left.created_at ?? 0));
  const running = runningTasks.length > 0;
  let status = 'idle';
  if (running) status = 'running';
  else if (queued.length) {
    const queue = queueSummary();
    if (queue.models.length === 0 || queue.enabled.length === 0) status = 'blocked';
    else if (queue.ready.length === 0 && queue.cooling.length > 0) status = 'waiting';
    else status = 'queued';
  } else {
    const latest = tasks.toSorted((left, right) => (right.updated_at ?? right.created_at ?? 0) - (left.updated_at ?? left.created_at ?? 0))[0];
    if (latest && ['done', 'failed', 'stopped'].includes(latest.status)) status = latest.status;
  }
  const retryable = tasks.some((task) => task.status === 'failed' || task.status === 'stopped');
  const counts = {
    running: runningTasks.length,
    queued: queued.length,
    done: tasks.filter((task) => task.status === 'done').length,
    failed: tasks.filter((task) => task.status === 'failed').length,
    stopped: tasks.filter((task) => task.status === 'stopped').length,
  };
  return {
    project, status, tasks, queued, history, runningTasks, runs, running, retryable, counts,
  };
}

export function displayedRun(projectId) {
  return displayedRunFrom(runsOf(projectId), tasksOf(projectId), state.viewTaskId);
}

export function planContextOf(projectId) {
  const info = state.info?.projectId === projectId ? state.info : null;
  return info?.plan ?? null;
}

export function planContextNode(plan) {
  if (!plan) return null;
  const { percent, checked, total, next } = plan;
  if (percent !== undefined) return h('span', { class: 'plan-progress' }, icon('📈'), ` ${percent}%`);
  if (checked !== undefined && total !== undefined) return h('span', { class: 'plan-progress' }, icon('📋'), ` ${checked}/${total}`);
  if (next?.text) return h('span', { class: 'plan-progress' }, icon('⏭️'), ` ${shortText(next.text)}`);
  return null;
}

export function dispatchOptions(labels = false) {
  return DISPATCHES.map((value) => h('option', { value }, labels ? dispatchLabel(value) : value));
}

export function planOptions(todoFiles) {
  return [
    h('option', { value: '' }, '📝 Select plan…'),
    ...(todoFiles ?? []).map((file) => h('option', { value: file }, file)),
  ];
}

/* ------------------------------------------------------------------ */
/* Models                                                              */
/* ------------------------------------------------------------------ */

export function listModels() {
  return state.snapshot.models ?? [];
}

export function queueSummary() {
  return queueSummaryFromModels(listModels(), Date.now());
}

export function modelSummary(project) {
  const { models, ready, cooling, disabled } = queueSummary();
  const now = Date.now();
  const preferred = project?.model ? models.find((model) => model.identifier === project.model) ?? null : null;
  const preferredCooling = Boolean(preferred?.enabled && isCooling(preferred, now));
  const preferredReady = Boolean(preferred?.enabled && !preferredCooling);
  const sortedCooling = cooling.toSorted((a, b) => (a.cooldown_until ?? 0) - (b.cooldown_until ?? 0));
  const next = ready[0] ?? sortedCooling[0] ?? null;
  return {
    preferred,
    preferredReady,
    preferredCooling,
    preferredDisabled: Boolean(preferred && !preferred.enabled),
    ready,
    cooling,
    disabled,
    next: next?.identifier,
    waitingFor: next?.identifier ?? 'none',
  };
}

function stateNode(value) {
  if (value === 'ready') return h('span', {}, 'ready');
  if (value === 'cooling') return h('span', { class: 'warn' }, 'cooling');
  return h('span', { class: 'muted' }, 'disabled');
}

export function modelHintNode(project) {
  if (!project?.model) return [icon('⚙️'), ' Auto'];
  const summary = modelSummary(project);
  if (summary.preferredReady) {
    return [icon('✅'), ` ${project.model} preferred · next ready ${summary.next ?? '—'}`];
  }
  if (summary.preferredCooling) {
    const until = summary.preferred?.cooldown_until ?? 0;
    const coolingEl = h('span', {
      class: 'warn',
      'data-cooldown': until || '',
      'data-before': 'cooling (',
      'data-after': ')',
    }, `cooling (${until > Date.now() ? coolingLeft(until) : 1}s)`);
    return [icon('⏳'), ` prefers ${project.model} (`, coolingEl, `) · waiting for ${summary.waitingFor}`];
  }
  if (summary.preferredDisabled) {
    return [icon('⛔'), ` prefers ${project.model} (`, stateNode('disabled'), ') · disabled'];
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

function modelCandidates(project) {
  const queue = listModels();
  if (queue.length === 0) return [];
  const byName = new Map(queue.map((model) => [model.identifier, model]));
  const enabled = queue
    .filter((model) => model.enabled)
    .toSorted((left, right) => (left.priority ?? 0) - (right.priority ?? 0) || (left.created_at ?? 0) - (right.created_at ?? 0))
    .map((model) => model.identifier);
  const candidates = [];
  const add = (identifier) => {
    if (!identifier) return;
    const row = byName.get(identifier);
    if (row && !row.enabled) return;
    if (!candidates.includes(identifier)) candidates.push(identifier);
  };
  add(project?.model);
  for (const identifier of enabled) add(identifier);
  return candidates;
}

function nextReadyModel(project) {
  const now = Date.now();
  const candidates = modelCandidates(project);
  if (candidates.length === 0) return null;
  return candidates.find((identifier) => {
    const model = listModels().find((item) => item.identifier === identifier);
    return model && !isCooling(model, now);
  }) ?? null;
}

export function fillModelSelect(select, project) {
  const models = state.snapshot.models ?? [];
  const marker = project.model && models.some((model) => model.identifier === project.model) ? '⭐ ' : '';
  const now = Date.now();
  select.replaceChildren(
    h('option', { value: '' }, marker + 'Auto (queue)'),
    ...models.map((model) => {
      const cooling = isCooling(model, now);
      let label = `${model.enabled ? '' : '⏸️ '}${model.identifier}`;
      if (cooling) label += ` ⏳ ${coolingLeft(model.cooldown_until, now)}s`;
      return h('option', {
        value: model.identifier,
        'data-cooldown': cooling ? model.cooldown_until : '',
        'data-before': cooling ? `${label.split('⏳')[0].trim()} ⏳ ` : '',
        'data-after': cooling ? 's' : '',
      }, label);
    }),
  );
  select.value = project.model ?? '';
}

export function modelSelect(project) {
  const select = h('select', {
    class: 'model-select',
    'aria-label': 'Lane model preference',
    title: 'Auto follows the model queue. A specific model is tried first; if it cools down, the next ready model takes over.',
    on: {
      change: (event) => {
        if (!project) return;
        call('project.setModel', { id: project.id, model: event.target.value || null }).catch(fail);
      },
    },
  });
  fillModelSelect(select, project);
  return select;
}

/* ------------------------------------------------------------------ */
/* Output + plan actions                                               */
/* ------------------------------------------------------------------ */

function visibleLane() {
  const route = parseRoute();
  return route.view === 'lane' ? route : null;
}

export function appendOutput(runId, text) {
  const next = (state.outputs.get(runId) ?? '') + text;
  state.outputs.set(runId, next.length > 512_000 ? next.slice(-512_000) : next);
  state.runActivity.set(runId, Date.now());
  if (runId === state.outputRunId) {
    state.lastOutputAt = Date.now();
    scheduleOutputRender();
  }
  state.lane?.notifyOutput(runId);
}

const OUTPUT_RENDER_MIN_MS = 200;

export function scheduleOutputRender() {
  // Streaming chunks can arrive many times per second; re-parsing/rebuilding
  // the whole entry DOM every frame wastes CPU and janks scrolling. Render
  // at most every 200ms (trailing edge included); snapshot-driven lane
  // updates still render immediately on run completion.
  if (outputTimer) return;
  const waitMs = Math.max(0, OUTPUT_RENDER_MIN_MS - (Date.now() - lastOutputRenderAt));
  outputTimer = setTimeout(() => {
    outputTimer = 0;
    lastOutputRenderAt = Date.now();
    state.lane?.renderOutput?.();
  }, waitMs);
}

export function ensureRunOutput(runId) {
  if (!runId || state.outputs.has(runId) || state.outputLoading.has(runId)) return;
  state.outputLoading.add(runId);
  call('run.get', { id: runId })
    .then((run) => {
      if (!state.outputs.has(run.id)) state.outputs.set(run.id, run.output ?? '');
      if (state.outputRunId === run.id) scheduleOutputRender();
      state.lane?.notifyOutput(run.id);
    })
    .catch(() => { /* output stays empty until the run streams */ })
    .finally(() => state.outputLoading.delete(runId));
}

export function ensureInfo(projectId) {
  if (state.info?.projectId === projectId) return;
  call('project.info', { id: projectId })
    .then((info) => {
      const route = parseRoute();
      if (route.view !== 'lane' || route.projectId !== projectId) return;
      state.info = { ...info, projectId };
      render();
    })
    .catch(() => { /* info stays null */ });
}

function resolvePlanPath(projectId) {
  return resolvePlanPathFrom({
    draftPlan: state.draft.planPath,
    tasks: tasksOf(projectId),
    info: state.info?.projectId === projectId ? state.info : null,
  });
}

function addPlanPromptTask(projectId, prompt, planPath, dispatch = 'continue') {
  return call('task.addPrompt', {
    projectId, prompt, planPath, dispatch,
  }).catch(fail);
}

/** Queued/running task for the same plan; used to prevent duplicate queueing. */
function activePlanTask(projectId, planPath) {
  return laneData(projectId).tasks.find((task) =>
    (task.status === 'running' || task.status === 'queued' || task.status === 'pending')
    && task.plan_path === planPath) ?? null;
}

function activeWrapUpTask(projectId, planPath) {
  return laneData(projectId).tasks.find((task) =>
    (task.status === 'running' || task.status === 'queued' || task.status === 'pending')
    && task.plan_path === planPath
    && String(task.prompt ?? '').startsWith('Wrap it up')) ?? null;
}

export function continuePlan() {
  const route = visibleLane();
  if (!route) return;
  const plan = resolvePlanPath(route.projectId);
  if (!plan) {
    fail(new Error('No plan found — pick a TODO plan or enter a path in Add task.'));
    return;
  }
  const existing = activePlanTask(route.projectId, plan);
  if (existing) {
    toast(`Already ${existing.status} for ${plan} — not queued again`, 'warn');
    return;
  }
  const prompt = state.draft.prompt.trim() || `Continue implementing the \`${plan}\` plan
- After completing work:
  - Update the plan to track progress and facilitate/clarify remaining work
  - git commit

- Minimize/batch unnecessary/redundant test executions, saving time/energy
- End your reply with one line: \`Plan progress: <N>%\` (estimated percentage of the plan completed so far).`;
  addPlanPromptTask(route.projectId, prompt, plan, 'continue')
    .then(() => toast('Continue queued', 'info'));
}

export function wrapUp() {
  const route = visibleLane();
  if (!route) return;
  const plan = resolvePlanPath(route.projectId);
  if (!plan) {
    fail(new Error('No plan found — pick a TODO plan or enter a path in Add task.'));
    return;
  }
  const existing = activeWrapUpTask(route.projectId, plan);
  if (existing) {
    toast(`Wrap-up already ${existing.status} for ${plan}`, 'warn');
    return;
  }
  const prompt = `Wrap it up — finish the ${plan} plan. Complete any remaining items, verify the changes, and commit.`;
  addPlanPromptTask(route.projectId, prompt, plan, 'continue')
    .then(() => toast('Wrap-up queued — finishing current plan', 'info'));
}

export function retryLast() {
  const route = visibleLane();
  if (!route) return;
  const { tasks } = laneData(route.projectId);
  const last = tasks.toReversed().find((task) => task.status === 'failed' || task.status === 'stopped');
  if (!last) return;
  call('task.retry', { id: last.id }).catch(fail);
}

export function statusLineText(projectId) {
  const lane = laneData(projectId);
  if (lane.queued.length && !lane.running && lane.project) {
    const next = nextReadyModel(lane.project);
    if (!next) {
      const queue = queueSummary();
      if (queue.models.length === 0 || queue.enabled.length === 0) {
        return `⛔ no model enabled — ${lane.queued.length} queued · open 🧠 Models (M)`;
      }
      const earliest = queue.cooling.toSorted((a, b) => (a.cooldown_until ?? 0) - (b.cooldown_until ?? 0))[0];
      if (earliest) {
        return `⏳ all enabled models cooling — ${lane.queued.length} queued · next ${earliest.identifier} in ${coolingLeft(earliest.cooldown_until)}s`;
      }
    }
  }
  const run = displayedRun(projectId);
  if (!run) return '';
  const model = run.model ? ` · ${run.model.split('/').pop()}` : '';
  if (run.status !== 'running') {
    const took = run.ended_at ? ` · took ${Math.round((run.ended_at - run.started_at) / 1000)}s` : '';
    const next = run.status === 'failed'
      ? ' — 🔄 Retry (R) or 🧠 switch model (M)'
      : run.status === 'stopped' ? ' — 🔄 Retry (R)' : '';
    return `${STATUS_ICONS[run.status] ?? '•'} ${run.status}${model}${run.error ? `: ${run.error}` : ''}${took}${next}`;
  }
  const age = Math.max(0, Math.round((Date.now() - (run.started_at ?? Date.now())) / 1000));
  const idle = state.outputRunId === run.id && state.lastOutputAt
    ? ` · last output ${Math.max(0, Math.round((Date.now() - state.lastOutputAt) / 1000))}s ago`
    : '';
  return `🏃 running${model} · started ${age}s ago${idle}`;
}

/* ------------------------------------------------------------------ */
/* Sidebar + shell                                                     */
/* ------------------------------------------------------------------ */

export function registerLaneForm() {
  return h('button', {
    class: 'add-lane-btn',
    type: 'button',
    on: { click: () => openModal('addLane') },
  }, icon('➕'), ' Add lane');
}

export function toggleSidebar() {
  state.sidebarOpen = !state.sidebarOpen;
  localStorage.setItem('factory2.sidebarOpen', state.sidebarOpen ? '1' : '0');
  render();
}

function ensureShell() {
  if (shell) return shell;
  const sidebarEl = h('aside', { class: 'sidebar', 'aria-label': 'Workspace navigation' });
  const mainEl = h('main', { class: 'view-root', id: 'view-root' });
  const overlayRoot = h('div', { class: 'overlay-root', id: 'overlay-root' });
  const menuBtn = h('button', {
    class: 'shell-menu',
    type: 'button',
    title: 'Toggle sidebar (B)',
    'aria-label': 'Toggle sidebar',
    on: { click: () => toggleSidebar() },
  }, icon('☰'));
  const mainWrap = h('div', { class: 'main-wrap' }, menuBtn, mainEl);
  const shellEl = h('div', { class: 'app' }, sidebarEl, mainWrap, overlayRoot);
  app.replaceChildren(shellEl);
  shell = { app: shellEl, sidebar: sidebarEl, main: mainEl, overlay: overlayRoot, menu: menuBtn };
  return shell;
}

export function sidebar(r) {
  const projects = state.snapshot.projects;
  const navLink = ({ href, cls, iconName, label, active, key }) => h('a', {
    class: `${cls}${active ? ' active' : ''}`,
    href,
    'aria-current': active ? 'page' : null,
  }, icon(iconName), h('span', {}, label), key ? h('kbd', { class: `key ${key.class}` }, key.text) : null);
  const laneNeedle = (state.laneFilter ?? '').toLowerCase();
  const visibleProjects = laneNeedle
    ? projects.filter((project) => (project.name ?? project.id).toLowerCase().includes(laneNeedle))
    : projects;
  return h('aside', { class: 'sidebar' },
    h('div', { class: 'sidebar-tools' },
      h('button', {
        class: 'sidebar-collapse',
        type: 'button',
        title: 'Collapse sidebar (B)',
        'aria-label': 'Collapse sidebar',
        on: { click: () => toggleSidebar() },
      }, icon('◀')),
    ),
    h('nav', { 'aria-label': 'Primary' },
      navLink({ href: '#/', cls: 'nav-overview', iconName: '🏠', label: 'Overview', active: r.view === 'overview' }),
      navLink({ href: '#/models', cls: 'nav-models', iconName: '🧠', label: 'Models', active: r.view === 'models', key: { text: 'M', class: 'key-models' } }),
      navLink({ href: '#/activity', cls: 'nav-activity', iconName: '📜', label: 'Activity', active: r.view === 'activity' }),
      navLink({ href: '#/runs', cls: 'nav-runs', iconName: '📊', label: 'Runs', active: r.view === 'runs' }),
      projects.length > 6
        ? h('input', {
          type: 'search',
          class: 'lane-filter',
          placeholder: 'Filter lanes…',
          'aria-label': 'Filter lanes',
          value: state.laneFilter ?? '',
          on: { input: (event) => { state.laneFilter = event.target.value; render(); } },
        })
        : null,
      ...visibleProjects.map((project) => navLink({
        href: `#lane/${project.id}`,
        cls: 'nav-lane',
        iconName: '📁',
        label: project.name ?? project.id,
        active: r.view === 'lane' && r.projectId === project.id,
      })),
    ),
    h('div', { class: 'side-group' }, icon('➕'), ' Add lane'),
    registerLaneForm(),
    h('div', { class: 'side-group' }, icon('⌨️'), ' Help'),
    h('div', { class: 'row side-actions' },
      h('button', {
        class: 'help-btn',
        type: 'button',
        title: 'Keyboard shortcuts (?)',
        'aria-label': 'Show keyboard shortcuts',
        on: { click: () => openModal('hotkeys') },
      }, '?'),
      h('button', {
        class: 'theme-btn',
        type: 'button',
        title: 'Toggle light/dark theme',
        on: { click: () => toggleTheme() },
      }, icon(resolvedTheme() === 'light' ? '🌙' : '☀️'), resolvedTheme() === 'light' ? ' Dark theme' : ' Light theme'),
    ),
    state.notice ? h('p', { class: 'error small', role: 'status' }, icon('⚠️'), ' ', state.notice) : null,
  );
}

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */

export function openModal(type, data = {}) {
  state.focusedBeforeModal = focusDescriptor(document.activeElement);
  state.modal = { type, data };
  if (type === 'commandPalette') {
    state.commandFilter = '';
    state.commandSelected = 0;
  }
  render();
}

export function closeModal() {
  pendingFocus = state.focusedBeforeModal;
  state.focusedBeforeModal = null;
  state.modal = { type: null, data: null };
  render();
}

/** Standard modal: owns exactly one backdrop so pointer events reach the dialog. */
export function modal(...children) {
  return h('div', {
    class: 'modal-overlay',
    on: {
      click: (event) => {
        if (event.target === event.currentTarget) closeModal();
      },
    },
  },
    h('div', { class: 'modal-content', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 }, ...children),
  );
}

export function createAddLaneModal() {
  const input = h('input', {
    placeholder: '/path/to/repo',
    'aria-label': 'Repository path',
    'data-autofocus': '',
    value: state.draft.repoPath ?? '',
    on: { input: (event) => { state.draft.repoPath = event.target.value; } },
  });
  const submit = () => {
    const value = input.value.trim();
    if (!value) return;
    call('project.add', { repoPath: value }).then(() => {
      state.draft.repoPath = '';
      state.notice = '';
      state.modal = { type: null, data: null };
      state.focusedBeforeModal = null;
      toast('Lane added', 'success');
      render();
    }).catch(fail);
  };
  const form = h('form', {
    class: 'modal-form',
    on: { submit: (event) => { event.preventDefault(); submit(); } },
  },
    h('div', { class: 'modal-field' }, input),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'secondary', type: 'button', on: { click: () => closeModal() } }, 'Cancel'),
      h('button', { type: 'submit' }, 'Register'),
    ),
  );
  return modal(
    h('h3', {}, icon('➕'), ' Add Lane'),
    h('p', { class: 'small muted' }, 'Register a new repository as a lane.'),
    form,
  );
}

export function createHotkeysModal() {
  const commands = [
    { key: 'Ctrl+Enter', label: 'Submit the focused form', tone: 'queue' },
    { key: 'Ctrl+K', label: 'Open the command palette', tone: 'queue' },
    { key: 'Esc', label: 'Close modal / blur field / stop active run', tone: 'stop' },
    { key: 'C', label: 'Continue Plan (lane)', tone: 'continue', action: continuePlan },
    { key: 'R', label: 'Retry Last (lane)', tone: 'retry', action: retryLast },
    { key: 'W', label: 'Wrap Up (lane)', tone: 'wrap', action: wrapUp },
    { key: 'A', label: 'Open Add task modal + focus prompt (lane)', tone: 'add', action: () => state.lane?.openAddTask?.() },
    { key: 'T', label: 'Tasks tab (lane)', tone: 'queue', action: () => state.lane?.setTab('tasks') },
    { key: 'P', label: 'Plan tab (lane)', tone: 'plan', action: () => state.lane?.focusTab('plan') },
    { key: 'S', label: 'Settings tab (lane)', tone: 'models', action: () => state.lane?.setTab('settings') },
    { key: 'L', label: 'Log tab (lane)', tone: 'muted', action: () => state.lane?.setTab('log') },
    { key: 'M', label: 'Open Models', tone: 'models', action: () => { location.hash = '#/models'; } },
    { key: 'B', label: 'Toggle sidebar', tone: 'sidebar', action: toggleSidebar },
    { key: '?', label: 'Show hotkeys', tone: 'help', action: () => openModal('hotkeys') },
    { key: 'N', label: 'New lane', tone: 'add', action: () => openModal('addLane') },
  ];
  const run = (cmd) => executeAction(() => cmd.action?.());
  return modal(
    h('h3', {}, icon('⌨️'), ' Keyboard Shortcuts'),
    h('div', { class: 'hotkeys-scroll' },
      h('table', { class: 'hotkeys-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Key'), h('th', {}, 'Action'))),
        h('tbody', {},
          ...commands.map((cmd) => h('tr', {
            class: cmd.action ? 'clickable' : '',
            on: cmd.action ? { click: () => run(cmd) } : {},
          }, h('td', {}, h('kbd', { class: `key key-${cmd.tone || 'muted'}` }, cmd.key)), h('td', {}, cmd.label))),
        ),
      ),
    ),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'secondary', type: 'button', on: { click: () => closeModal() } }, 'Close'),
    ),
  );
}

export function createCommandPalette() {
  const commands = [
    ...state.snapshot.projects.map((project) => ({
      key: '📁',
      label: `Open lane: ${project.name ?? project.id}`,
      action: () => { location.hash = `#lane/${project.id}`; },
      tone: 'muted',
    })),
    { key: 'A', label: 'Add task (lane)', action: () => state.lane?.openAddTask?.(), tone: 'add' },
    { key: 'T', label: 'Tasks (lane)', action: () => state.lane?.setTab('tasks'), tone: 'queue' },
    { key: 'P', label: 'Plan (lane)', action: () => state.lane?.focusTab('plan'), tone: 'plan' },
    { key: 'S', label: 'Settings (lane)', action: () => state.lane?.setTab('settings'), tone: 'models' },
    { key: 'L', label: 'Log (lane)', action: () => state.lane?.setTab('log'), tone: 'muted' },
    { key: 'C', label: 'Continue Plan', action: continuePlan, tone: 'continue' },
    { key: 'R', label: 'Retry Last', action: retryLast, tone: 'retry' },
    { key: 'W', label: 'Wrap Up', action: wrapUp, tone: 'wrap' },
    { key: 'M', label: 'Open Models', action: () => { location.hash = '#/models'; }, tone: 'models' },
    { key: 'G', label: 'Open Activity', action: () => { location.hash = '#/activity'; }, tone: 'muted' },
    { key: 'D', label: 'Open Runs', action: () => { location.hash = '#/runs'; }, tone: 'muted' },
    { key: 'O', label: 'Open Overview', action: () => { location.hash = '#/'; }, tone: 'muted' },
    { key: 'B', label: 'Toggle Sidebar', action: toggleSidebar, tone: 'sidebar' },
    { key: 'Y', label: 'Toggle Theme', action: toggleTheme, tone: 'muted' },
    { key: '?', label: 'Show Hotkeys', action: () => openModal('hotkeys'), tone: 'help' },
    { key: 'N', label: 'New Lane', action: () => openModal('addLane'), tone: 'add' },
  ];
  const input = h('input', {
    placeholder: 'Type a command…',
    'aria-label': 'Command palette',
    'data-autofocus': '',
    value: state.commandFilter ?? '',
    on: { input: (event) => {
      state.commandFilter = event.target.value;
      state.commandSelected = 0;
      paint();
    } },
  });
  const list = h('ul', { class: 'command-list', role: 'listbox', 'aria-label': 'Commands' });
  const filteredCommands = () => {
    const filter = (state.commandFilter || '').toLowerCase();
    return commands.filter((cmd) => cmd.label.toLowerCase().includes(filter) || cmd.key.toLowerCase().includes(filter));
  };
  const execute = (cmd) => {
    if (!cmd) return;
    executeAction(() => cmd.action?.());
  };
  input.addEventListener('keydown', (event) => {
    const filtered = filteredCommands();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      state.commandSelected = Math.min(filtered.length - 1, state.commandSelected + 1);
      paint();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      state.commandSelected = Math.max(0, state.commandSelected - 1);
      paint();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      execute(filtered[Math.min(state.commandSelected, filtered.length - 1)]);
    }
  });
  function paint() {
    const filtered = filteredCommands();
    const limit = Math.min(filtered.length, 40);
    if (state.commandSelected >= limit) state.commandSelected = Math.max(0, limit - 1);
    list.replaceChildren(...filtered.slice(0, 40).map((cmd, index) => h('li', {
      class: `command-item${index === state.commandSelected ? ' selected' : ''}`,
      role: 'option',
      'aria-selected': String(index === state.commandSelected),
      on: { click: () => execute(cmd) },
    },
      h('kbd', { class: `key key-${cmd.tone || 'muted'}` }, cmd.key), h('span', {}, cmd.label),
    )));
  }
  paint();
  return modal(
    h('h3', {}, icon('⌘'), ' Command Palette'),
    h('div', { class: 'modal-form' }, input),
    list,
  );
}

/* ------------------------------------------------------------------ */
/* Overview / Runs / Activity / Models views                           */
/* ------------------------------------------------------------------ */

function overviewModelText(project) {
  const summary = modelSummary(project);
  const now = Date.now();
  if (project.model) {
    const preferred = summary.preferred;
    const label = preferred
      ? (!preferred.enabled ? 'disabled' : isCooling(preferred, now) ? 'cooling' : 'ready')
      : 'not in queue';
    const tail = summary.ready.length ? ` · next ${summary.next}` : summary.cooling.length ? ' · all cooling' : '';
    return `prefers ${project.model} (${label})${tail}`;
  }
  if (summary.ready.length) return `next ${summary.next}`;
  if (summary.cooling.length) return 'all cooling';
  return summary.models.length === 0 ? 'no models configured' : 'no model enabled';
}

function systemStatusBar() {
  const { models, enabled, ready, cooling } = queueSummary();
  const tasks = state.snapshot.tasks;
  const runs = state.snapshot.runs;
  const queued = tasks.filter((task) => task.status === 'queued' || task.status === 'pending').length;
  const failed = tasks.filter((task) => task.status === 'failed').length;
  const active = runs.filter((run) => run.status === 'running').length;
  const modelTone = enabled.length === 0 ? 'bad' : ready.length === 0 ? 'warn' : '';
  const nextCooling = cooling.toSorted((a, b) => (a.cooldown_until ?? 0) - (b.cooldown_until ?? 0))[0];
  const modelDetail = models.length === 0
    ? 'no models configured'
    : enabled.length === 0
      ? 'no models enabled'
      : ready.length > 0
        ? `${ready.length} ready · next ${ready[0].identifier}`
        : `all cooling · next ${nextCooling.identifier} in ${coolingLeft(nextCooling.cooldown_until)}s`;
  return h('div', { class: 'status-strip', role: 'status', 'aria-label': 'System status' },
    h('a', { class: `status-pill ${modelTone}`.trim(), href: '#/models', title: 'Open the model queue (M)' },
      h('span', { class: 'status-label' }, icon('🧠'), ' Models'),
      h('span', {}, modelDetail),
    ),
    h('span', { class: `status-pill ${queued ? 'warn' : ''}`.trim() },
      h('span', { class: 'status-label' }, icon('⏳'), ' Queue'),
      h('span', {}, `${queued} waiting`),
    ),
    h('a', { class: `status-pill ${active ? 'live' : ''}`.trim(), href: '#/activity', title: 'Open Activity' },
      h('span', { class: 'status-label' }, icon('🏃'), ' Running'),
      h('span', {}, String(active)),
    ),
    h('a', {
      class: `status-pill ${failed ? 'bad' : ''}`.trim(),
      href: '#/runs',
      title: 'Open Runs filtered to failed',
      on: { click: () => { state.runFilter.status = 'failed'; } },
    },
      h('span', { class: 'status-label' }, icon('❌'), ' Failed'),
      h('span', {}, String(failed)),
    ),
  );
}

function overviewView() {
  const snap = state.snapshot;
  const cards = snap.projects.map((project) => {
    const data = laneData(project.id);
    const failed = data.counts.failed;
    const plan = planContextOf(project.id);
    return h('a', {
      class: 'lane-card',
      href: `#lane/${project.id}`,
      'aria-label': `Open lane ${project.name ?? project.id}`,
    },
      h('div', { class: 'spread lane-card-head' },
        h('strong', {}, icon('📁'), ' ', project.name ?? project.id),
        statusBadge(data.status),
      ),
      h('div', { class: 'row small' },
        h('span', { class: 'muted' }, icon('🧠'), ' model'),
        h('span', {}, overviewModelText(project)),
      ),
      h('div', { class: 'row small muted lane-card-meta' },
        h('span', {}, icon('⏳'), ` ${data.counts.queued} queued`),
        h('span', {}, icon('❌'), ` ${failed} failed`),
        h('span', {}, icon('📊'), ` ${data.runs.length} run${data.runs.length === 1 ? '' : 's'}`),
        project.session_id
          ? h('span', {}, icon('🔗'), ` session ${project.session_id.slice(0, 10)}…`)
          : h('span', {}, icon('⚪'), ' no session'),
      ),
      planContextNode(plan) ? h('div', { class: 'row small muted plan-context-row' }, planContextNode(plan)) : null,
    );
  });
  return h('div', { class: 'stack overview-view' },
    h('header', { class: 'spread page-header' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('📁'), ' Lanes'),
        h('span', { class: 'muted small' }, `${snap.projects.length} lane${snap.projects.length === 1 ? '' : 's'}`),
      ),
      h('button', {
        class: 'primary',
        type: 'button',
        on: { click: () => openModal('addLane') },
      }, icon('➕'), ' Add lane'),
    ),
    systemStatusBar(),
    snap.projects.length === 0
      ? h('div', { class: 'empty' },
        h('span', { class: 'emoji' }, '📁'),
        h('p', {}, 'No lanes yet — register a repository to start.'),
        h('button', { class: 'primary', type: 'button', on: { click: () => openModal('addLane') } }, icon('➕'), ' Add lane'),
      )
      : h('div', { class: 'lane-cards' }, ...cards),
  );
}

function runsView() {
  const filter = state.runFilter;
  const models = [...new Set(state.snapshot.runs.map((run) => run.model).filter(Boolean))].sort();
  const statuses = ['running', 'done', 'failed', 'stopped', 'yielded'];
  const tbody = h('tbody');
  const countEl = h('span', { class: 'muted small', role: 'status' });
  const qInput = h('input', {
    type: 'search',
    placeholder: 'Task or run ID…',
    'aria-label': 'Search runs by task or run ID',
    value: filter.q ?? '',
    on: { input: (event) => { filter.q = event.target.value; applyRuns(); } },
  });
  const statusSelect = h('select', {
    'aria-label': 'Filter runs by status',
    on: { change: (event) => { filter.status = event.target.value; applyRuns(); } },
  },
    h('option', { value: '' }, 'Any status'),
    ...statuses.map((status) => h('option', { value: status }, `${STATUS_ICONS[status] ?? '•'} ${status}`)),
  );
  statusSelect.value = filter.status ?? '';
  const modelSelectEl = h('select', {
    'aria-label': 'Filter runs by model',
    on: { change: (event) => { filter.model = event.target.value; applyRuns(); } },
  },
    h('option', { value: '' }, 'Any model'),
    ...models.map((model) => h('option', { value: model }, model)),
  );
  modelSelectEl.value = filter.model ?? '';
  const fromInput = h('input', {
    type: 'date',
    'aria-label': 'Runs started on or after',
    value: filter.from ?? '',
    on: { change: (event) => { filter.from = event.target.value; applyRuns(); } },
  });
  const toInput = h('input', {
    type: 'date',
    'aria-label': 'Runs started on or before',
    value: filter.to ?? '',
    on: { change: (event) => { filter.to = event.target.value; applyRuns(); } },
  });
  const timeOf = (ms) => (ms ? new Date(ms).toLocaleString() : '—');
  const row = (run) => {
    const project = currentProject(run.project_id);
    const took = run.started_at && run.ended_at ? fmtDuration(run.ended_at - run.started_at) : '—';
    return h('tr', { class: 'run-row', title: run.error ?? '' },
      h('td', {}, statusBadge(run.status)),
      h('td', { class: 'mono small' }, run.task_id && project
        ? h('a', {
          class: 'run-task-link',
          href: `#lane/${project.id}`,
          title: 'Open this lane at the task’s run',
          on: { click: () => { state.viewTaskId = run.task_id; } },
        }, run.task_id.slice(0, 8))
        : (run.task_id ? run.task_id.slice(0, 8) : '—')),
      h('td', { class: 'mono small' }, (run.id ?? '').slice(0, 8)),
      h('td', { class: 'small' }, run.model ?? '—'),
      h('td', { class: 'small' }, project
        ? h('a', { class: 'lane-link', href: `#lane/${project.id}` }, icon('📁'), ` ${project.name ?? project.id}`)
        : (run.project_id ?? '—')),
      h('td', { class: 'small muted' }, timeOf(run.started_at)),
      h('td', { class: 'small' }, took),
      h('td', { class: 'small muted run-error-cell' }, run.error ?? ''),
    );
  };
  function matches(run) {
    if (filter.status && run.status !== filter.status) return false;
    if (filter.model && run.model !== filter.model) return false;
    if (filter.q) {
      const needle = filter.q.toLowerCase();
      if (!`${run.task_id ?? ''} ${run.id ?? ''}`.toLowerCase().includes(needle)) return false;
    }
    const started = run.started_at ?? 0;
    if (filter.from && started < new Date(`${filter.from}T00:00:00`).getTime()) return false;
    if (filter.to && started > new Date(`${filter.to}T23:59:59.999`).getTime()) return false;
    return true;
  }
  function applyRuns() {
    const runs = state.snapshot.runs.filter(matches);
    const allCount = state.snapshot.runs.length;
    const message = allCount === 0 ? 'No runs yet — queue a task in a lane.' : 'No runs match these filters.';
    tbody.replaceChildren(...(runs.length
      ? runs.map(row)
      : [h('tr', {}, h('td', { colspan: '8', class: 'empty' }, message))]));
    countEl.textContent = `${runs.length} of ${allCount} runs`;
  }
  applyRuns();
  const limit = state.snapshot.limits?.runListLimit;
  return h('div', { class: 'stack runs-view' },
    h('header', { class: 'spread page-header' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('📊'), ' Runs'),
        limit ? h('span', { class: 'muted small runs-note' }, `Task run lists are capped to the newest ${limit} runs.`) : null,
      ),
      countEl,
    ),
    h('div', { class: 'row filter-bar run-filters' }, qInput, statusSelect, modelSelectEl, fromInput, toInput),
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

export function renderEventEntry(entry) {
  return h('li', { class: `event ${entry.level ?? 'info'}` },
    h('span', { class: 'muted small event-time' }, fmtTime(entry.ts)),
    statusBadge(entry.level ?? 'info'),
    h('span', { class: 'small event-type' }, entry.type ?? 'event'),
    entry.project_id ? h('span', { class: 'small muted event-project' }, currentProject(entry.project_id)?.name ?? entry.project_id) : null,
    entry.payload ? h('span', { class: 'small muted event-payload' }, JSON.stringify(entry.payload).slice(0, 140)) : null,
  );
}

export function renderEventEntries(entries, emptyMessage = 'No events.') {
  if (!entries.length) return [h('li', { class: 'empty' }, emptyMessage)];
  return entries.slice(0, EVENTS_DISPLAY_LIMIT).map(renderEventEntry);
}

function activityView() {
  const projectFilter = h('select', {
    'aria-label': 'Project filter',
    on: { change: (event) => { state.filter.projectId = event.target.value; paint(); } },
  },
    h('option', { value: '' }, 'all lanes'),
    ...state.snapshot.projects.map((project) => h('option', { value: project.id }, project.name ?? project.id)),
  );
  projectFilter.value = state.filter.projectId ?? '';
  const levelFilter = h('select', {
    'aria-label': 'Level filter',
    on: { change: (event) => { state.filter.level = event.target.value; paint(); } },
  },
    h('option', { value: '' }, 'all levels'),
    ...['info', 'warn', 'error'].map((level) => h('option', { value: level }, `${STATUS_ICONS[level]} ${level}`)),
  );
  levelFilter.value = state.filter.level ?? '';
  const searchInput = h('input', {
    type: 'search',
    placeholder: 'Search events…',
    'aria-label': 'Search activity events',
    value: state.filter.q ?? '',
    on: { input: (event) => { state.filter.q = event.target.value; paint(); } },
  });
  const list = h('ul', { class: 'events', 'aria-label': 'Activity events' });
  const countEl = h('span', { class: 'muted small', role: 'status' });
  function currentEntries() {
    return state.events.filter((entry) => (!state.filter.projectId || entry.project_id === state.filter.projectId));
  }
  let lastFiltered = [];
  function paint() {
    const filtered = filterEvents(currentEntries(), { text: state.filter.q, level: state.filter.level });
    lastFiltered = filtered;
    const all = currentEntries();
    const message = all.length === 0 ? 'No events yet.' : 'No events match these filters.';
    list.replaceChildren(...renderEventEntries(filtered, message));
    countEl.textContent = `${filtered.length} of ${state.events.length} events`;
  }
  paint();
  state.activityRefresh = paint;
  const exportBtn = h('button', {
    class: 'small',
    type: 'button',
    title: 'Export filtered events as JSON',
    on: {
      click: () => {
        const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
        downloadBlob(JSON.stringify(lastFiltered, null, 2), `activity-${stamp}.json`, 'application/json');
        toast('Events exported', 'success');
      },
    },
  }, icon('💾'), ' Export');
  return h('div', { class: 'stack activity-view' },
    h('header', { class: 'spread page-header' },
      h('h2', {}, icon('📜'), ' Activity'),
      h('div', { class: 'row' }, countEl, exportBtn),
    ),
    h('div', { class: 'row filter-bar activity-filters' }, projectFilter, levelFilter, searchInput),
    list,
  );
}

export async function modelsView() {
  const queue = queueSummary();
  const models = queue.models;
  const ids = models.map((model) => model.id);
  const now = Date.now();
  const nextIdentifier = queue.ready[0]?.identifier;
  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    call('model.reorder', { ids: next }).catch(fail);
  };

  // Fetch model health if not already loaded
  if (!state.modelHealth) {
    try {
      state.modelHealth = await call('model.health');
    } catch {
      state.modelHealth = [];
    }
  }
  const addInput = h('input', {
    'aria-label': 'New model identifier',
    placeholder: 'provider/model-id (as opencode --model prints it)',
    value: state.draft.newModel ?? '',
    on: { input: (event) => { state.draft.newModel = event.target.value; } },
  });
  const addForm = h('form', {
    class: 'row add-model',
    on: {
      submit: (event) => {
        event.preventDefault();
        const identifier = addInput.value.trim();
        if (!identifier) return;
        call('model.add', { identifier }).then(() => {
          state.draft.newModel = '';
          addInput.value = '';
          toast('Model added', 'success');
          // Non-blocking validation against opencode API
          validateModelIdentifier(identifier).catch(() => {});
          render();
        }).catch(fail);
      },
    },
  }, addInput, h('button', { type: 'submit' }, icon('➕'), ' Add'));

  const apiProviderInput = h('input', {
    'aria-label': 'Provider ID (e.g., openai, anthropic, openscale)',
    placeholder: 'provider-id',
    value: state.draft.apiProvider ?? '',
    on: { input: (event) => { state.draft.apiProvider = event.target.value; } },
  });
  const apiFetchBtn = h('button', {
    type: 'button',
    on: {
      click: async () => {
        const provider = apiProviderInput.value.trim();
        if (!provider) return;
        apiFetchBtn.disabled = true;
        apiFetchBtn.textContent = '⏳ Fetching...';
        const apiModels = await fetchModelsFromApi(provider);
        // Preview only: never bulk-add whatever a provider returns (some
        // providers return 300+ models). The user ticks what to queue.
        state.modelFetchPreview = {
          provider,
          models: [...new Set(apiModels)],
          selected: new Set(),
          filter: '',
        };
        apiFetchBtn.disabled = false;
        apiFetchBtn.textContent = '🔄 Fetch from API';
        render();
      },
    },
  }, '🔄 Fetch from API');
  const apiForm = h('form', {
    class: 'row add-model',
    on: { submit: (event) => { event.preventDefault(); apiFetchBtn.click(); } },
  }, apiProviderInput, apiFetchBtn);

  const clearAllBtn = h('button', {
    class: 'small danger',
    type: 'button',
    disabled: models.length === 0,
    title: 'Remove every model from the queue and clear lane preferences',
    on: {
      click: () => {
        if (!models.length) return;
        if (!confirm(`Clear all ${models.length} models from the queue?\n\nLane model preferences will be cleared. The default env model is still used as a fallback until you add one again (or restart reseeds it). This cannot be undone.`)) return;
        call('model.clearAll').then((result) => {
          state.modelFetchPreview = null;
          toast(`Cleared ${result?.count ?? models.length} models`, 'warn');
          render();
        }).catch(fail);
      },
    },
  }, icon('🗑'), ' Clear all models');

  const modelFilterInput = h('input', {
    type: 'search',
    placeholder: 'Filter models…',
    'aria-label': 'Filter models',
    value: state.modelFilter ?? '',
    on: { input: (event) => { state.modelFilter = event.target.value; render(); } },
  });

  function buildFetchPreview() {
    const preview = state.modelFetchPreview;
    if (!preview) return null;
    const filterInput = h('input', {
      type: 'search',
      placeholder: 'Filter fetched models…',
      'aria-label': 'Filter fetched models',
      value: preview.filter ?? '',
      on: { input: (event) => { preview.filter = event.target.value; render(); } },
    });
    const needle = (preview.filter ?? '').toLowerCase();
    const visible = preview.models.filter((id) => !needle || id.toLowerCase().includes(needle));
    const existing = new Set(models.map((model) => model.identifier));
    const list = h('ul', { class: 'fetched-models', 'aria-label': `Models available from ${preview.provider}` });
    const shown = visible.slice(0, 200);
    list.replaceChildren(...shown.map((identifier) => {
      const already = existing.has(identifier);
      return h('li', { class: 'fetched-model' },
        h('label', { class: 'row', title: already ? 'Already in the queue' : identifier },
          h('input', {
            type: 'checkbox',
            checked: preview.selected.has(identifier),
            disabled: already,
            'aria-label': `Queue ${identifier}`,
            on: {
              change: (event) => {
                if (event.target.checked) preview.selected.add(identifier);
                else preview.selected.delete(identifier);
                render();
              },
            },
          }),
          h('span', { class: 'mono small' }, identifier),
          already ? h('span', { class: 'small muted' }, 'in queue') : null,
        ),
      );
    }));
    if (!shown.length) {
      list.replaceChildren(h('li', { class: 'empty' }, 'No fetched models match.'));
    }
    const addSelectedBtn = h('button', {
      class: 'small primary',
      type: 'button',
      disabled: preview.selected.size === 0,
      on: {
        click: async () => {
          const selected = [...preview.selected];
          if (!selected.length) return;
          addSelectedBtn.disabled = true;
          addSelectedBtn.textContent = '⏳ Adding…';
          try {
            const result = await call('model.addMany', { identifiers: selected });
            const added = result?.added?.length ?? selected.length;
            const skipped = result?.skipped?.length ?? 0;
            state.modelFetchPreview = null;
            toast(`Added ${added} model(s) from ${preview.provider}${skipped ? ` · ${skipped} skipped (already queued)` : ''}`, 'success');
          } catch (error) {
            fail(error);
          }
          render();
        },
      },
    }, icon('➕'), ` Add selected (${preview.selected.size})`);
    return h('div', { class: 'fetched-preview stack tight' },
      h('p', { class: 'small muted', role: 'status' },
        `${preview.models.length} models available from ${preview.provider} — nothing added yet. Tick models to queue (providers can return 300+).`),
      h('div', { class: 'row small fetched-actions' },
        filterInput,
        h('button', {
          class: 'small',
          type: 'button',
          on: {
            click: () => {
              for (const identifier of visible) {
                if (!existing.has(identifier)) preview.selected.add(identifier);
              }
              render();
            },
          },
        }, 'Select filtered'),
        h('button', {
          class: 'small',
          type: 'button',
          on: { click: () => { preview.selected.clear(); render(); } },
        }, 'Clear selection'),
        addSelectedBtn,
        h('button', {
          class: 'small',
          type: 'button',
          on: { click: () => { state.modelFetchPreview = null; render(); } },
        }, icon('✕'), ' Discard preview'),
      ),
      visible.length > shown.length
        ? h('p', { class: 'small muted' }, `Showing ${shown.length} of ${visible.length} matching — refine the filter to see more.`)
        : null,
      list,
    );
  }

  const rowFor = (model, index) => {
    const availability = modelAvailability(model, now);
    const cooling = availability === 'cooling';
    const isNext = model.enabled && availability === 'ready' && model.identifier === nextIdentifier;

    // Look up health data for this model
    const health = (state.modelHealth ?? []).find((h) => h.identifier === model.identifier);
    const healthMeta = health && health.runsTotal > 0 ? h('span', {
      class: 'small muted model-health',
      title: `Done: ${health.runsDone} · Failed: ${health.runsFailed} · Stopped: ${health.runsStopped} · Total: ${health.runsTotal}${health.lastError ? `\nLast error: ${health.lastError.slice(0, 200)}` : ''}`,
    }, [
      icon(health.runsFailed > 0 ? '❌' : health.runsStopped > 0 ? '⏹️' : '✅'),
      ` ${health.runsDone}/${health.runsTotal} done`,
      health.runsFailed > 0 ? h('span', { class: 'bad' }, ` · ${health.runsFailed} failed`) : null,
      health.runsStopped > 0 ? h('span', { class: 'warn' }, ` · ${health.runsStopped} stopped`) : null,
    ]) : null;

    const meta = h('div', { class: 'row model-meta' },
      h('span', { class: `badge ${availability}` }, badgeIcon(availability), ` ${availability}`),
      isNext ? h('span', { class: 'badge next' }, icon('▶'), ' next') : null,
      model.enabled && cooling
        ? h('span', {
          class: 'small warn model-cooldown',
          'data-cooldown': model.cooldown_until || '',
          'data-before': '⏳ cooling ',
          'data-after': '',
        }, `⏳ cooling ${coolingLeft(model.cooldown_until, now)}s`)
        : null,
      healthMeta,
    );
    const up = h('button', {
      class: 'small',
      type: 'button',
      title: `Move ${model.identifier} up`,
      'aria-label': `Move ${model.identifier} up`,
      disabled: index === 0,
      on: { click: () => move(index, -1) },
    }, icon('⬆'), ' Up');
    const down = h('button', {
      class: 'small',
      type: 'button',
      title: `Move ${model.identifier} down`,
      'aria-label': `Move ${model.identifier} down`,
      disabled: index === ids.length - 1,
      on: { click: () => move(index, 1) },
    }, icon('⬇'), ' Down');
    const retry = cooling ? h('button', {
      class: 'small',
      type: 'button',
      title: 'Clear the cooldown and make this model available now',
      on: { click: () => call('model.retry', { id: model.id }).catch(fail) },
    }, icon('🔄'), ' Retry now') : null;
    const remove = h('button', {
      class: 'small danger',
      type: 'button',
      title: `Remove ${model.identifier} from the queue`,
      'aria-label': `Remove ${model.identifier} from the queue`,
      on: {
        click: () => {
          if (!confirm(`Remove ${model.identifier} from the model queue?`)) return;
          call('model.remove', { id: model.id }).catch(fail);
        },
      },
    }, icon('🗑'), ' Remove');
    return h('li', {
      class: `model-row ${availability}${isNext ? ' is-next' : ''}`,
      'data-model-id': model.id,
      'data-identifier': model.identifier,
    },
      h('span', { class: 'model-rank', title: `Queue position ${index + 1}` }, `#${index + 1}`),
      h('div', { class: 'model-main' },
        h('code', { class: 'model-id', title: model.identifier }, model.identifier),
        meta,
      ),
      h('label', { class: 'row model-enabled', title: 'Enabled models take part in the selection queue' },
        h('input', {
          type: 'checkbox',
          checked: Boolean(model.enabled),
          'aria-label': `Enable ${model.identifier}`,
          on: {
            change: (event) => {
              call('model.setEnabled', { id: model.id, enabled: event.target.checked }).catch(fail);
            },
          },
        }),
        h('span', { class: 'small muted' }, icon(model.enabled ? '✅' : '⚪'), ' enabled'),
      ),
      h('span', { class: 'row model-actions' }, up, down, retry, remove),
    );
  };

  const modelNeedle = (state.modelFilter ?? '').toLowerCase();
  const indexedRows = models
    .map((model, index) => ({ model, index }))
    .filter(({ model }) => !modelNeedle || model.identifier.toLowerCase().includes(modelNeedle));
  const CAP = 100;
  const capped = !state.modelsShowAll && indexedRows.length > CAP && !modelNeedle;
  const visibleRows = capped ? indexedRows.slice(0, CAP) : indexedRows;
  const rows = visibleRows.map(({ model, index }) => rowFor(model, index));

  let note = null;
  if (models.length === 0) {
    note = h('p', { class: 'notice' }, icon('💡'), ' No models in the queue yet. Add one below. The first model is the default; failures trigger cooldown and fallback to the next enabled model.');
  } else if (queue.enabled.length === 0) {
    note = h('p', { class: 'notice bad' }, icon('⛔'), ' No model is enabled — queued tasks will wait until you enable one.');
  } else if (queue.enabled.length < 2) {
    note = h('p', { class: 'notice warn' }, icon('⚠️'), ' Only one model enabled — a provider failure will stall/retry on the same model. Add a fallback model.');
  } else if (queue.ready.length === 0 && queue.cooling.length > 0) {
    note = h('p', { class: 'notice warn' }, icon('⏳'), ' All enabled models are cooling down — tasks wait until a cooldown expires or you use Retry now.');
  }
  const counts = [
    icon('✅'), ` ${queue.enabled.length} enabled · `,
    icon('🟢'), ` ${queue.ready.length} ready · `,
    icon('⏳'), ` ${queue.cooling.length} cooling · `,
    icon('⏸️'), ` ${queue.disabled.length} disabled`,
  ];
  return h('div', { class: 'stack models-page' },
    h('header', { class: 'spread page-header' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('🧠'), ' Models'),
        h('p', { class: 'muted small' },
          'Top to bottom is the model queue. Each task uses the first ready model; a failed model cools down and is skipped until its timer ends.'),
      ),
      h('div', { class: 'row models-header-actions' },
        h('span', { class: 'muted small models-counts', role: 'status' }, ...counts),
        clearAllBtn,
      ),
    ),
    note,
    h('section', { class: 'panel stack' },
      h('div', { class: 'side-group' }, icon('➕'), ' Add to queue'),
      addForm,
      h('p', { class: 'small muted' },
        'Models are enabled when added. Use ↑↓ to set priority; a lane model preference is tried first, then the queue takes over.'),
    ),
    h('details', { class: 'panel stack api-helper', open: state.modelFetchPreview ? true : null },
      h('summary', {}, icon('🔄'), ' Fetch from opencode API'),
      apiForm,
      h('p', { class: 'small muted' },
        'Enter a provider ID (e.g., openai, anthropic, openscale) to preview its models, then tick only the ones to queue. Nothing is added automatically.'),
      buildFetchPreview(),
    ),
    models.length === 0
      ? null
      : h('div', { class: 'stack tight' },
        h('div', { class: 'row small' },
          modelFilterInput,
          h('span', { class: 'muted small', role: 'status' }, `${visibleRows.length} of ${models.length} shown`),
        ),
        h('ul', { class: 'model-list', 'aria-label': 'Model selection queue' }, ...rows),
        capped
          ? h('div', { class: 'row' },
            h('button', {
              class: 'small',
              type: 'button',
              on: { click: () => { state.modelsShowAll = true; render(); } },
            }, icon('👁'), ` Show all ${models.length} models`),
          )
          : state.modelsShowAll && !modelNeedle && models.length > CAP
            ? h('div', { class: 'row' },
              h('button', {
                class: 'small',
                type: 'button',
                on: { click: () => { state.modelsShowAll = false; render(); } },
              }, 'Show fewer'),
            )
            : null,
      ),
  );
}

async function fetchModelsFromApi(provider) {
  try {
    const result = await call('model.fetch', { provider });
    return result?.models ?? [];
  } catch (error) {
    fail(error);
    return [];
  }
}

/** Non-blocking validation of a model identifier against the opencode API.
 * If the identifier is not found in the provider's model list, shows a warning toast. */
async function validateModelIdentifier(identifier) {
  try {
    const slash = identifier.indexOf('/');
    if (slash <= 0) return;
    const provider = identifier.slice(0, slash);
    const models = await fetchModelsFromApi(provider);
    const found = models.includes(identifier);
    if (!found) {
      toast(`⚠️ Model "${identifier}" not found in ${provider}'s opencode API list — may fail at run time`, 'warn');
    }
  } catch {
    // Non-blocking: swallow errors (API unavailable, etc.)
  }
}

export async function mainView(r) {
  if (r.view === 'activity') return activityView();
  if (r.view === 'models') return modelsView();
  if (r.view === 'runs') return runsView();
  return overviewView();
}

/* ------------------------------------------------------------------ */
/* Routing + render orchestration                                      */
/* ------------------------------------------------------------------ */

export function parseRoute() {
  const hash = location.hash.replace(/^#\/?/, '');
  if (!hash) return { view: 'overview' };
  if (hash.startsWith('lane/')) return { view: 'lane', projectId: hash.slice(5) };
  if (hash === 'models') return { view: 'models' };
  if (hash === 'activity') return { view: 'activity' };
  if (hash === 'runs') return { view: 'runs' };
  return { view: 'overview' };
}

function restoreModalFocus(previous) {
  if (state.modal.type) state.focusedBeforeModal = previous ?? state.focusedBeforeModal;
  else {
    pendingFocus = previous ?? null;
    state.focusedBeforeModal = null;
  }
  render();
}

function executeAction(action) {
  const previous = state.focusedBeforeModal;
  state.modal = { type: null, data: null };
  state.focusedBeforeModal = null;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  action?.();
  restoreModalFocus(previous);
}

function renderOverlays() {
  shell.overlay.replaceChildren();
  if (state.modal.type === 'addLane') shell.overlay.appendChild(createAddLaneModal());
  else if (state.modal.type === 'hotkeys') shell.overlay.appendChild(createHotkeysModal());
  else if (state.modal.type === 'commandPalette') shell.overlay.appendChild(createCommandPalette());
  if (state.toasts.length) {
    shell.overlay.appendChild(h('div', { class: 'toast-container', role: 'status', 'aria-live': 'polite' },
      ...state.toasts.map((item) => h('div', { class: `toast ${item.type}`, role: item.type === 'error' ? 'alert' : 'status' },
        h('span', {}, item.message),
        h('button', {
          class: 'toast-close',
          type: 'button',
          'aria-label': 'Dismiss notification',
          on: {
            click: () => {
              state.toasts = state.toasts.filter((toastItem) => toastItem.id !== item.id);
              render();
            },
          },
        }, '✕'),
      )),
    ));
  }
}

export async function render() {
  const route = parseRoute();
  const active = document.activeElement;
  const descriptor = active && !active.closest?.('.modal-overlay, .toast-container')
    ? focusDescriptor(active)
    : null;
  const activeInModal = Boolean(active?.closest?.('.modal-overlay'));
  const shellRef = ensureShell();
  shellRef.app.classList.toggle('sidebar-closed', !state.sidebarOpen);
  shellRef.main.classList.toggle('lane-main', route.view === 'lane');

  const freshSidebar = sidebar(route);
  shellRef.sidebar.className = freshSidebar.className;
  shellRef.sidebar.replaceChildren(...freshSidebar.childNodes);

  state.activityRefresh = null;
  if (route.view === 'lane') {
    if (state.lane && state.lane.projectId !== route.projectId) {
      state.viewTaskId = null;
      state.outputRunId = null;
      state.info = null;
      state.selectedPlan = '';
      state.draft.planPath = '';
      destroyLaneController();
      state.lane = null;
    }
    if (!state.lane) {
      state.lane = createLaneController(route.projectId);
      shellRef.main.replaceChildren(state.lane.el);
    }
    state.lane.update();
  } else {
    if (state.lane) {
      destroyLaneController();
      state.lane = null;
    }
    state.info = null;
    const view = await mainView(route);
    shellRef.main.replaceChildren(view);
  }

  renderOverlays();

  if (state.modal.type) {
    const auto = shellRef.overlay.querySelector('[data-autofocus]');
    if (auto) auto.focus({ preventScroll: true });
    else shellRef.overlay.querySelector('.modal-content')?.focus?.({ preventScroll: true });
  } else if (pendingFocus) {
    const target = pendingFocus;
    pendingFocus = null;
    restoreFocusDescriptor(target);
  } else if (descriptor && !activeInModal) {
    const nowActive = document.activeElement;
    if (!nowActive || nowActive === document.body || !nowActive.isConnected) {
      restoreFocusDescriptor(descriptor);
    }
  }
}

/* ------------------------------------------------------------------ */
/* WebSocket + lifecycle                                               */
/* ------------------------------------------------------------------ */

export function refreshEventViews() {
  if (state.activityRefresh) state.activityRefresh();
  else if (state.lane) state.lane.refreshEvents();
}

export function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const banner = () => document.querySelector('.conn-banner');
  ws = new WebSocket(`${protocol}//${location.host}/ws`);
  ws.onopen = () => {
    banner()?.classList.add('hidden');
    state.ready = true;
    call('prompt.presets').then((list) => {
      state.presets = list ?? [];
      render();
    }).catch(() => { /* presets optional */ });
    call('event.list', { limit: 200 }).then((list) => {
      state.events = list ?? [];
      refreshEventViews();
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
      state.snapshot = msg.snapshot ?? state.snapshot;
      if (!state.snapshot.limits) state.snapshot.limits = {};
      render();
    } else if (msg.type === 'event') {
      state.events.unshift(msg.event);
      if (state.events.length > 2000) state.events.length = 2000;
      refreshEventViews();
    } else if (msg.type === 'output') {
      appendOutput(msg.runId, msg.text);
    } else if (msg.type === 'context') {
      const run = state.snapshot.runs?.find((item) => item.id === msg.runId);
      if (run) {
        run.context_tokens = msg.contextTokens;
        run.context_window = msg.contextWindow;
        run.context_source = msg.source;
      }
      if (msg.runId === state.outputRunId) {
        state.lane?.setContext?.(msg.contextTokens, msg.contextWindow, msg.source);
      }
      state.lane?.notifyContext?.(msg.runId);
      state.lane?.refreshHeader?.();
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
    if (until <= now) {
      expired = true;
      el.removeAttribute('data-cooldown');
      el.removeAttribute('data-before');
      el.removeAttribute('data-after');
    } else {
      const before = el.getAttribute('data-before') ?? '';
      const after = el.getAttribute('data-after') ?? '';
      el.textContent = `${before}${coolingLeft(until, now)}s${after}`;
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
  if (expired) {
    render();
    return;
  }
  state.lane?.tick?.();
}
