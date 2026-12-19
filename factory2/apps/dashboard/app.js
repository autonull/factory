import { GoldenLayout, LayoutConfig } from './vendor/golden-layout.js';

const app = document.getElementById('app');

const connBanner = document.createElement('div');
connBanner.className = 'conn-banner hidden';
connBanner.setAttribute('role', 'status');
connBanner.setAttribute('aria-live', 'polite');
connBanner.textContent = '⚠️ Disconnected — reconnecting…';
document.body.append(connBanner);

function h(tag, props = {}, ...children) {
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

const fmtTime = (ts) => (ts ? new Date(ts).toLocaleTimeString() : '—');
function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}
const DISPATCHES = ['continue', 'fresh', 'fork'];
const dispatchLabel = (value) => value === 'continue'
  ? '🔗 continue session'
  : value === 'fresh' ? '🆕 fresh (new session)' : '🌿 fork session';
const dispatchOptions = (labels = false) =>
  DISPATCHES.map((value) => h('option', { value }, labels ? dispatchLabel(value) : value));
const taskLabel = (task) => {
  if (task.kind !== 'prompt') return task.path;
  if (task.plan_path && task.prompt === 'continue') return `continue ${task.plan_path}`;
  if (task.plan_path && (task.iteration ?? 1) > 1) return `fresh ${task.plan_path}`;
  return task.prompt;
};

const icon = (symbol) => h('span', { class: 'emoji', 'aria-hidden': 'true' }, symbol);
const STATUS_ICONS = {
  running: '🏃', queued: '⏳', waiting: '🕒', blocked: '🚫', done: '✅', failed: '❌', stopped: '⏹️',
  idle: '⚪', pending: '⏳', error: '❌', warn: '⚠️', info: 'ℹ️', ready: '✅', cooling: '⏳', disabled: '⏸️',
  next: '▶', plan: '📝', prompt: '💬',
};
const badgeIcon = (status) => icon(STATUS_ICONS[status] ?? '•');
function statusBadge(status, extra = '') {
  return h('span', { class: `badge ${status}${extra ? ` ${extra}` : ''}` },
    badgeIcon(status), ' ', status);
}

const state = {
  snapshot: { projects: [], tasks: [], runs: [], model: '', models: [] },
  events: [],
  filter: { projectId: '', level: '' },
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
  modal: { type: null, data: null }, // type: 'addLane' | 'hotkeys' | 'commandPalette' | null
  toasts: [],
  layout: {}, // persisted layout per projectId
  focusedBeforeModal: null,
};

let ws;
let laneDock = null;
let nextId = 1;
let outputFrame = 0;
const pending = new Map();

function scheduleOutputRender() {
  if (outputFrame) return;
  outputFrame = requestAnimationFrame(() => {
    outputFrame = 0;
    laneDock?.components.get('output')?.render?.();
  });
}

function ensureRunOutput(runId) {
  if (!runId || state.outputs.has(runId) || state.outputLoading.has(runId)) return;
  state.outputLoading.add(runId);
  call('run.get', { id: runId })
    .then((run) => {
      if (!state.outputs.has(run.id)) state.outputs.set(run.id, run.output ?? '');
      if (state.outputRunId === run.id) scheduleOutputRender();
    })
    .catch(() => { /* output stays empty until the run streams */ })
    .finally(() => state.outputLoading.delete(runId));
}

function call(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    if (!ws || ws.readyState !== 1) { pending.delete(id); reject(new Error('not connected')); return; }
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function fail(error) {
  state.notice = error instanceof Error ? error.message : String(error);
  render();
}

function toast(message, type = 'info', duration = 3000) {
  const id = Date.now() + Math.random();
  state.toasts.push({ id, message, type, duration });
  render();
  setTimeout(() => {
    state.toasts = state.toasts.filter((t) => t.id !== id);
    render();
  }, duration);
}

function focusTrap(element) {
  const focusable = element.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  function handleTab(e) {
    if (e.key !== 'Tab') return;
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  element.addEventListener('keydown', handleTab);
  element.focus({ preventScroll: true });
  return () => element.removeEventListener('keydown', handleTab);
}

function Modal({ type, onClose, children }) {
  const overlay = h('div', {
    class: 'modal-overlay',
    on: { click: (e) => { if (e.target === overlay) onClose(); } },
  });
  const content = h('div', { class: 'modal-content', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 }, ...children);
  const modalEl = h('div', { class: 'modal' }, overlay, content);
  setTimeout(() => focusTrap(content), 0);
  return modalEl;
}

const coolingLeft = (until) => Math.max(1, Math.ceil((until - Date.now()) / 1000));
const modelAvailability = (model, now = Date.now()) =>
  !model.enabled ? 'disabled' : model.cooldown_until && model.cooldown_until > now ? 'cooling' : 'ready';
const modelByIdentifier = (identifier) =>
  (state.snapshot.models ?? []).find((model) => model.identifier === identifier);
const cooldownNode = (until, { before = 'cooling ', after = '', class: cls = '' } = {}) =>
  h('span', {
    class: cls,
    'data-until': String(until),
    'data-before': before,
    'data-after': after,
  }, `${before}${coolingLeft(until)}s${after}`);

function modelCandidates(project) {
  const models = state.snapshot.models ?? [];
  const known = new Map(models.map((model) => [model.identifier, model]));
  let queue = models;
  if (models.length === 0 && state.snapshot.model) {
    const legacy = {
      id: 'env-default',
      identifier: state.snapshot.model,
      enabled: true,
      priority: 0,
      cooldown_until: null,
      created_at: 0,
    };
    queue = [legacy];
    known.set(legacy.identifier, legacy);
  }
  const enabled = queue.filter((model) => model.enabled)
    .toSorted((left, right) => left.priority - right.priority || left.created_at - right.created_at)
    .map((model) => model.identifier);
  const candidates = [];
  const add = (identifier) => {
    if (!identifier) return;
    const row = known.get(identifier);
    if (row && !row.enabled) return;
    if (!candidates.includes(identifier)) candidates.push(identifier);
  };
  add(project?.model ?? null);
  for (const identifier of enabled) add(identifier);
  return candidates;
}

function nextReadyModel(project) {
  const now = Date.now();
  const candidates = modelCandidates(project);
  const ready = candidates.find((identifier) => {
    const row = modelByIdentifier(identifier);
    return !row?.cooldown_until || row.cooldown_until <= now;
  });
  if (ready) return { next: ready, waitingFor: null, waitMs: 0, until: null };
  let waitingFor = null;
  let until = null;
  for (const identifier of candidates) {
    const end = modelByIdentifier(identifier)?.cooldown_until ?? 0;
    if (end > now && (!waitingFor || end < until)) {
      waitingFor = identifier;
      until = end;
    }
  }
  return {
    next: null,
    waitingFor,
    waitMs: waitingFor ? Math.max(0, until - now) : 0,
    until,
  };
}

function queueSummary() {
  const models = state.snapshot.models ?? [];
  const now = Date.now();
  const enabled = models.filter((model) => model.enabled);
  const ready = enabled.filter((model) => !model.cooldown_until || model.cooldown_until <= now);
  const cooling = enabled.filter((model) => model.cooldown_until && model.cooldown_until > now);
  let waitingFor = null;
  let until = null;
  for (const model of cooling) {
    if (!waitingFor || model.cooldown_until < until) {
      waitingFor = model.identifier;
      until = model.cooldown_until;
    }
  }
  return {
    models,
    enabled,
    ready,
    cooling,
    disabled: models.filter((model) => !model.enabled),
    next: ready[0] ?? null,
    waitingFor,
    waitMs: until ? Math.max(0, until - now) : 0,
    until,
  };
}

function modelSummary(project) {
  const pick = nextReadyModel(project);
  return { ...queueSummary(), ...pick, preferred: project?.model ?? null };
}

function laneStatus(project, data) {
  if (data.running) return 'running';
  if (data.pending > 0) {
    const pick = nextReadyModel(project);
    if (pick.next) return 'queued';
    return pick.waitingFor ? 'waiting' : 'blocked';
  }
  return data.last?.status ?? 'idle';
}

function modelHintNode(project) {
  const summary = modelSummary(project);
  if (project?.model) {
    const row = modelByIdentifier(project.model);
    const availability = row ? modelAvailability(row) : 'not-in-queue';
    const stateNode = row
      ? [badgeIcon(availability), ` ${availability}`]
      : 'not in queue';
    if (summary.next && summary.next !== project.model) {
      return [icon('➡️'), ` prefers ${project.model} (`, stateNode, `) · next ready ${summary.next}`];
    }
    if (summary.next) {
      return [icon('✅'), ' preferred model ready · ', icon('⏳'), ` ${summary.cooling.length} cooling · `,
        icon('⏸️'), ` ${summary.disabled.length} disabled`];
    }
    if (summary.waitingFor) {
      return [icon('⏳'), ` prefers ${project.model} (`, stateNode, `) · waiting for ${summary.waitingFor}`];
    }
    return [icon('⛔'), ` prefers ${project.model} (`, stateNode, ') · no model enabled'];
  }
  if (summary.next) {
    return [icon('✅'), ` ${summary.ready.length} ready · `, icon('⏳'), ` ${summary.cooling.length} cooling · `,
      icon('⏸️'), ` ${summary.disabled.length} disabled`];
  }
  if (summary.waitingFor) {
    return [icon('⏳'), ` all enabled models cooling down · next ${summary.waitingFor}`];
  }
  return summary.models.length === 0
    ? [icon('⚙️'), ' no models configured — open Models (M)']
    : [icon('⛔'), ' no model enabled — open Models (M)'];
}

function fillModelSelect(select, project) {
  const models = state.snapshot.models ?? [];
  const summary = modelSummary(project);
  const auto = summary.next
    ? `➡️ Auto — next: ${summary.next}`
    : summary.waitingFor
      ? `⏳ Auto — waiting for ${summary.waitingFor}`
      : '⛔ Auto — no model ready';
  const options = [h('option', { value: '' }, auto)];
  for (const model of models) {
    const availability = modelAvailability(model);
    if (availability === 'disabled' && model.identifier !== project?.model) continue;
    const marker = availability === 'cooling' ? '⏳' : availability === 'disabled' ? '⏸️' : '✅';
    const suffix = availability === 'cooling'
      ? ' (cooling …)'
      : availability === 'disabled' ? ' (disabled)' : '';
    const option = h('option', { value: model.identifier }, `${marker} ${model.identifier}${suffix}`);
    if (availability === 'cooling') {
      option.setAttribute('data-until', String(model.cooldown_until));
      option.setAttribute('data-before', `⏳ ${model.identifier} (cooling `);
      option.setAttribute('data-after', 's)');
    }
    options.push(option);
  }
  if (project?.model && !models.some((model) => model.identifier === project.model)) {
    options.push(h('option', { value: project.model }, `❔ ${project.model} (not in queue)`));
  }
  select.replaceChildren(...options);
  select.value = project?.model ?? '';
}

function modelSelect(project) {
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

function armedButton({ label, confirmLabel, title, onConfirm }) {
  let armed = false;
  let timer = null;
  const button = h('button', {
    title,
    on: { click: () => {
      if (!armed) {
        armed = true;
        button.textContent = confirmLabel;
        button.classList.add('armed');
        timer = setTimeout(() => {
          armed = false;
          button.textContent = label;
          button.classList.remove('armed');
        }, 3000);
        return;
      }
      clearTimeout(timer);
      onConfirm();
    } },
  }, label);
  return button;
}

function focusPane(type) {
  if (!laneDock) return false;
  let item = null;
  try {
    item = laneDock.layout.getAllContentItems().find((entry) => entry.componentType === type) ?? null;
  } catch { return false; }
  if (!item) return false;
  try { laneDock.layout.focusComponent(item, true); } catch { return false; }
  return true;
}

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}/ws`);
  ws.onopen = () => {
    connBanner.classList.add('hidden');
    call('prompt.presets').then((list) => {
      state.presets = list;
      render();
    }).catch(() => { /* presets optional */ });
    call('event.list', { limit: 200 }).then((list) => {
      state.events = list;
      applyFilters();
    }).catch(() => { /* retried on reconnect */ });
  };
  ws.onmessage = (message) => {
    const msg = JSON.parse(message.data);
    if (msg.type === 'snapshot') {
      state.snapshot = msg.snapshot;
      state.ready = true;
      render();
    } else if (msg.type === 'output') {
      appendOutput(msg.runId, msg.text);
      state.lastOutputAt = Date.now();
      if (msg.runId === state.outputRunId) scheduleOutputRender();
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
    } else if (msg.type === 'event') {
      state.events = [msg.event, ...state.events].slice(0, 2000);
      const payload = msg.event.payload;
      if (msg.event.type === 'run.failed' && payload && typeof payload === 'object' && payload.autoResume) {
        toast('Plan timed out — resuming automatically', 'warn', 5000);
      }
      applyFilters();
    } else if ('id' in msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error));
      else entry.resolve(msg.result);
    }
  };
  ws.onclose = () => {
    connBanner.classList.remove('hidden');
    setTimeout(connect, 1500);
  };
}

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  if (parts[0] === 'p' && parts[1]) return { view: 'lane', projectId: decodeURIComponent(parts[1]) };
  if (parts[0] === 'activity') return { view: 'activity' };
  if (parts[0] === 'models') return { view: 'models' };
  return { view: 'overview' };
}

const currentProject = (id) => state.snapshot.projects.find((p) => p.id === id);
const tasksOf = (projectId) => state.snapshot.tasks.filter((task) => task.project_id === projectId);
const runsOf = (projectId) => state.snapshot.runs.filter((run) => run.project_id === projectId);

const shortText = (text, max = 48) => text.length > max ? `${text.slice(0, max - 1)}…` : text;

function planContextOf(projectId) {
  const context = { planProgress: null, checked: null, total: null, nextItem: null, planPath: null };
  for (const entry of state.events) {
    if (entry.project_id !== projectId) continue;
    const payload = entry.payload && typeof entry.payload === 'object' ? entry.payload : {};
    if (context.planProgress === null && typeof payload.planProgress === 'number') {
      context.planProgress = payload.planProgress;
      context.planPath = payload.planPath ?? context.planPath;
    }
    if (context.checked === null && typeof payload.checked === 'number'
      && typeof payload.total === 'number') {
      context.checked = payload.checked;
      context.total = payload.total;
      context.planPath = payload.planPath ?? context.planPath;
    }
    if (context.nextItem === null && typeof payload.nextItem === 'string') {
      context.nextItem = payload.nextItem;
      context.planPath = payload.planPath ?? context.planPath;
    }
    if (context.planProgress !== null && context.nextItem !== null) break;
  }
  return context;
}

function planContextNode(plan) {
  if (plan.planProgress === null && plan.nextItem === null && plan.checked === null) return null;
  return h('span', { class: 'plan-context', title: plan.planPath ?? 'plan progress' },
    plan.planProgress !== null
      ? h('span', { class: 'plan-progress' }, icon('📈'), ` ${plan.planProgress}%`)
      : plan.checked !== null
        ? h('span', { class: 'plan-progress' }, icon('📋'), ` ${plan.checked}/${plan.total}`)
        : null,
    plan.nextItem
      ? h('span', { class: 'plan-next', title: `Next: ${plan.nextItem}` },
        icon('⏭️'), ` ${shortText(plan.nextItem)}`)
      : null,
  );
}

function displayedRun(projectId) {
  const projectRuns = runsOf(projectId);
  if (state.viewTaskId) {
    const picked = projectRuns.find((r) => r.task_id === state.viewTaskId);
    if (picked) return picked;
  }
  return projectRuns.find((r) => r.status === 'running') ?? projectRuns[0] ?? null;
}

function appendOutput(runId, text) {
  const next = (state.outputs.get(runId) ?? '') + text;
  const capped = next.length > 512_000 ? next.slice(-512_000) : next;
  state.outputs.set(runId, capped);
  return capped;
}

function ensureInfo(projectId) {
  if (state.info?.projectId === projectId) return;
  state.info = { projectId, todoFiles: [], branch: null };
  call('project.info', { id: projectId }).then((info) => {
    if (state.info?.projectId !== projectId) return;
    state.info = { projectId, ...info };
    render();
  }).catch(() => { /* lane shows what it has */ });
}

function render() {
  const r = parseRoute();
  if (r.view === 'lane' && state.ready && !currentProject(r.projectId)) {
    destroyDock();
    location.hash = '#/';
    return;
  }
  if (r.view === 'lane') {
    if (!currentProject(r.projectId)) return;
    ensureInfo(r.projectId);
    if (!laneDock || laneDock.projectId !== r.projectId) mountLane(r.projectId);
    else {
      syncSidebar();
      updateLaneDock();
    }
  } else {
    destroyDock();
    app.replaceChildren(h('div', { class: 'app' }, sidebar(r), h('main', {}, mainView(r))));
  }
  // Render modals
  for (const stale of app.querySelectorAll(':scope > .modal, :scope > .toast-container')) stale.remove();
  if (state.modal.type === 'addLane') {
    app.appendChild(createAddLaneModal());
  } else if (state.modal.type === 'hotkeys') {
    app.appendChild(createHotkeysModal());
  } else if (state.modal.type === 'commandPalette') {
    app.appendChild(createCommandPalette());
  }
  // Render toasts
  if (state.toasts.length) {
    const toastContainer = h('div', { class: 'toast-container' },
      ...state.toasts.map((t) => h('div', { class: `toast ${t.type}` },
        h('span', {}, t.message),
        h('button', { class: 'toast-close', on: { click: () => { state.toasts = state.toasts.filter((x) => x.id !== t.id); render(); } } }, '✕'),
      ))
    );
    app.appendChild(toastContainer);
  }
  applyFilters();
  updateStatusLine();
}

function updateStatusLine() {
  const el = document.getElementById('output-status');
  if (!el) return;
  const r = parseRoute();
  if (r.view === 'lane') {
    const lane = laneData(r.projectId);
    if (lane.pending > 0 && !lane.running) {
      const pick = nextReadyModel(lane.project);
      if (!pick.next) {
        el.textContent = pick.waitingFor
          ? `⏳ waiting for ${pick.waitingFor} — ${coolingLeft(pick.until)}s cooldown · ${lane.pending} queued`
          : `⛔ no model enabled — ${lane.pending} queued · open 🧠 Models (M)`;
        return;
      }
    }
  }
  const run = r.view === 'lane' ? displayedRun(r.projectId) : null;
  if (!run) { el.textContent = ''; return; }
  const model = run.model ? ` · ${run.model}` : '';
  if (run.status !== 'running') {
    const took = run.ended_at ? ` · took ${Math.round((run.ended_at - run.started_at) / 1000)}s` : '';
    const next = run.status === 'failed'
      ? ' — 🔄 Retry (R) or 🧠 switch model in Models (M)'
      : run.status === 'stopped' ? ' — 🔄 Retry (R)' : '';
    el.textContent = `${STATUS_ICONS[run.status] ?? '•'} ${run.status}${model}${run.error ? `: ${run.error}` : ''}${took}${next}`;
    return;
  }
  const now = Date.now();
  const age = Math.max(0, Math.round((now - run.started_at) / 1000));
  const idle = state.outputRunId === run.id && state.lastOutputAt
    ? ` · last output ${Math.max(0, Math.round((now - state.lastOutputAt) / 1000))}s ago`
    : '';
  el.textContent = `🏃 running${model} · started ${age}s ago${idle}`;
}

function mainView(r) {
  if (r.view === 'activity') return activityView();
  if (r.view === 'models') return modelsView();
  return overviewView();
}

function createAddLaneModal() {
  const input = h('input', {
    placeholder: '/path/to/repo',
    'aria-label': 'Repository path',
    value: state.draft.repoPath,
    on: { input: (event) => { state.draft.repoPath = event.target.value; } },
  });
  return Modal({
    type: 'addLane',
    onClose: () => { state.modal = { type: null, data: null }; render(); },
    children: [
      h('h3', {}, icon('➕'), ' Add Lane'),
      h('p', { class: 'small muted' }, 'Register a new repository as a lane.'),
      h('div', { class: 'modal-form' }, input),
      h('div', { class: 'modal-actions' },
        h('button', {
          class: 'secondary',
          on: { click: () => { state.modal = { type: null, data: null }; render(); } },
        }, 'Cancel'),
        h('button', {
          type: 'submit',
          on: { click: (event) => {
            event.preventDefault();
            const value = input.value.trim();
            if (!value) return;
            const previous = state.draft.repoPath;
            state.draft.repoPath = '';
            call('project.add', { repoPath: value }).then(() => {
              state.notice = '';
              state.modal = { type: null, data: null };
              render();
            }).catch((error) => {
              state.draft.repoPath = previous;
              fail(error);
            });
          } },
        }, icon('➕'), ' Register'),
      ),
    ],
  });
}

function createHotkeysModal() {
  const hotkeys = [
    { key: 'M', action: 'Open Models', tone: 'models' },
    { key: 'B', action: 'Toggle Sidebar', tone: 'sidebar' },
    { key: 'A', action: 'Focus Add Task', tone: 'add' },
    { key: 'T', action: 'Focus Tasks', tone: 'tasks' },
    { key: 'S', action: 'Focus Settings', tone: 'settings' },
    { key: 'L', action: 'Focus Log', tone: 'log' },
    { key: 'C', action: 'Continue Plan', tone: 'continue' },
    { key: 'R', action: 'Retry Last', tone: 'retry' },
    { key: 'W', action: 'Wrap Up', tone: 'wrap' },
    { key: 'Esc', action: 'Stop Run', tone: 'stop' },
    { key: 'J / K', action: 'Navigate Output Entries', tone: 'nav' },
    { key: '/', action: 'Filter Output', tone: 'filter' },
    { key: 'Space', action: 'Toggle Auto-scroll', tone: 'scroll' },
    { key: 'Ctrl+Enter', action: 'Queue Task', tone: 'queue' },
    { key: '? / Shift+/', action: 'Show Hotkeys', tone: 'help' },
    { key: 'Cmd/Ctrl+K', action: 'Command Palette', tone: 'help' },
  ];
  return Modal({
    type: 'hotkeys',
    onClose: () => { state.modal = { type: null, data: null }; render(); },
    children: [
      h('h3', {}, icon('⌨️'), ' Keyboard Shortcuts'),
      h('div', { class: 'hotkeys-scroll' },
        h('table', { class: 'hotkeys-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Key'), h('th', {}, 'Action'))),
          h('tbody', {}, ...hotkeys.map((hk) =>
            h('tr', {},
              h('td', {}, h('kbd', { class: `key key-${hk.tone}` }, hk.key)),
              h('td', {}, hk.action),
            )
          )),
        ),
      ),
      h('div', { class: 'modal-actions' },
        h('button', {
          on: { click: () => { state.modal = { type: null, data: null }; render(); } },
        }, 'Close'),
      ),
    ],
  });
}

function createCommandPalette() {
  const commands = [
    { key: 'A', label: 'Add Task', tone: 'add', action: () => { if (focusPane('enqueue')) laneDock?.components.get('enqueue')?.focus?.(); } },
    { key: 'T', label: 'Tasks', tone: 'tasks', action: () => focusPane('queue') },
    { key: 'S', label: 'Settings', tone: 'settings', action: () => focusPane('advanced') },
    { key: 'L', label: 'Log', tone: 'log', action: () => focusPane('events') },
    { key: 'M', label: 'Models', tone: 'models', action: () => { if (parseRoute().view !== 'models') location.hash = '#/models'; } },
    { key: 'C', label: 'Continue Plan', tone: 'continue', action: continuePlan },
    { key: 'R', label: 'Retry Last', tone: 'retry', action: retryLast },
    { key: 'W', label: 'Wrap Up', tone: 'wrap', action: wrapUp },
    { key: 'B', label: 'Toggle Sidebar', tone: 'sidebar', action: toggleSidebar },
    { key: '?', label: 'Show Hotkeys', tone: 'help', action: () => { state.modal = { type: 'hotkeys', data: {} }; render(); } },
    { key: 'N', label: 'New Lane', tone: 'add', action: () => { state.modal = { type: 'addLane', data: {} }; render(); } },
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
    list.replaceChildren(...filtered.map((cmd, i) => h('li', {
      class: `command-item${i === 0 ? ' selected' : ''}`,
      on: { click: () => { cmd.action(); state.modal = { type: null, data: null }; render(); } },
    }, h('kbd', { class: `key key-${cmd.tone || 'muted'}` }, cmd.key), h('span', {}, cmd.label))));
  }
  setTimeout(() => { input.focus(); renderCommandPalette(); }, 0);
  return Modal({
    type: 'commandPalette',
    onClose: () => { state.modal = { type: null, data: null }; render(); },
    children: [
      h('h3', {}, icon('⌘'), ' Command Palette'),
      h('div', { class: 'modal-form' }, input),
      list,
    ],
  });
}

function registerLaneForm() {
  return h('button', {
    class: 'add-lane-btn',
    on: { click: () => { state.modal = { type: 'addLane', data: {} }; render(); } },
  }, icon('➕'), ' Add lane');
}

function sidebar(r) {
  return h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' },
      h('h1', {}, icon('📁'), ' Lanes'),
    ),
    h('div', { class: 'side-group' }, icon('🧭'), ' Workspace'),
    h('nav', { 'aria-label': 'Navigation' },
      h('a', { class: r.view === 'overview' ? 'active' : '', href: '#/' },
        icon('🏠'), h('span', {}, 'Overview')),
      h('a', { class: `nav-models${r.view === 'models' ? ' active' : ''}`, href: '#/models' },
        icon('🧠'), h('span', {}, 'Models'), h('kbd', { class: 'key key-models' }, 'M')),
      h('a', { class: `nav-activity${r.view === 'activity' ? ' active' : ''}`, href: '#/activity' },
        icon('📜'), h('span', {}, 'Activity')),
    ),
    h('div', { class: 'side-group' }, icon('📁'), ' Lanes'),
    h('nav', { 'aria-label': 'Lanes' },
      ...state.snapshot.projects.map((project) => h('a', {
        class: `nav-lane${r.view === 'lane' && r.projectId === project.id ? ' active' : ''}`,
        href: `#/p/${project.id}`,
        title: project.repo_path,
      }, icon('📁'), h('span', {}, project.name))),
    ),
    h('div', { class: 'side-group' }, icon('➕'), ' Add lane'),
    registerLaneForm(),
    h('div', { class: 'side-group' }, icon('⌨️'), ' Help'),
    h('button', {
      class: 'help-btn',
      title: 'Keyboard shortcuts (?)',
      on: { click: () => { state.modal = { type: 'hotkeys', data: {} }; render(); } },
    }, '?'),
    state.notice ? h('p', { class: 'error small' }, icon('⚠️'), ' ', state.notice) : null,
  );
}

function overviewModelText(project) {
  const summary = modelSummary(project);
  if (project.model) {
    const row = modelByIdentifier(project.model);
    const stateLabel = row ? modelAvailability(row) : 'not in queue';
    if (summary.next) return `prefers ${project.model} (${stateLabel}) · next ${summary.next}`;
    if (summary.waitingFor) return `prefers ${project.model} (${stateLabel}) · all cooling`;
    return `prefers ${project.model} (${stateLabel}) · no model enabled`;
  }
  if (summary.next) return `next ${summary.next}`;
  if (summary.waitingFor) return `all cooling — next ${summary.waitingFor}`;
  return summary.models.length === 0 ? 'no models configured' : 'no model enabled';
}

function systemStatusBar() {
  const summary = queueSummary();
  const tasks = state.snapshot.tasks;
  const runs = state.snapshot.runs;
  const queued = tasks.filter((task) => task.status === 'pending').length;
  const failed = tasks.filter((task) => task.status === 'failed').length;
  const active = runs.filter((run) => run.status === 'running').length;
  const modelTone = summary.enabled.length === 0 ? 'bad' : summary.ready.length === 0 ? 'warn' : '';
  let modelDetail;
  if (summary.models.length === 0) {
    modelDetail = ['no models configured'];
  } else if (summary.enabled.length === 0) {
    modelDetail = ['no models enabled'];
  } else if (summary.ready.length > 0) {
    modelDetail = [`${summary.ready.length} ready · next ${summary.next.identifier}`];
  } else {
    modelDetail = [
      `all cooling · next ${summary.waitingFor} in `,
      cooldownNode(summary.until, { before: '', after: '' }),
    ];
  }
  const counts = summary.models.length === 0
    ? ''
    : ` · ${summary.cooling.length} cooling · ${summary.disabled.length} disabled`;
  return h('div', { class: 'status-strip', role: 'status', 'aria-label': 'System status' },
    h('a', {
      class: `status-pill ${modelTone}`,
      href: '#/models',
      title: 'Open the model queue (M)',
    },
      h('span', { class: 'status-label' }, icon('🧠'), ' Models'),
      h('span', {}, ...modelDetail, counts),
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
    const tasks = data.tasks;
    const runs = data.runs;
    const failed = tasks.filter((task) => task.status === 'failed').length;
    const plan = planContextOf(project.id);
    return h('a', { class: 'lane-card', href: `#/p/${project.id}` },
      h('div', { class: 'spread' },
        h('strong', {}, icon('📁'), ' ', project.name),
        statusBadge(data.status),
      ),
      h('div', { class: 'row small' },
        h('span', { class: 'muted' }, icon('🧠'), ' model'),
        h('span', {}, overviewModelText(project)),
      ),
      h('div', { class: 'row small muted' },
        h('span', {}, icon('⏳'), ` ${data.pending} queued`),
        h('span', {}, icon('❌'), ` ${failed} failed`),
        h('span', {}, icon('📊'), ` ${runs.length} run${runs.length === 1 ? '' : 's'}`),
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

const DOCK_SETTINGS = {
  showPopoutIcon: false,
  showMaximiseIcon: false,
  showCloseIcon: false,
  reorderEnabled: true,
  reorderOnTabMenuClick: false,
  constrainDragToContainer: true,
  responsiveMode: 'stack',
  tabOverlapAllowance: 4,
};

const narrowScreen = () => window.matchMedia('(max-width: 50rem)').matches;

function defaultDockConfig() {
  const narrow = narrowScreen();
  return {
    settings: { ...DOCK_SETTINGS },
    header: { popout: false, maximise: false, close: false },
    root: {
      type: 'row',
      content: [
        {
          type: 'stack',
          title: 'Sidebar',
          isClosable: false,
          reorderEnabled: false,
          header: { show: false },
          size: narrow ? '100%' : '25%',
          minWidth: 180,
          maxWidth: '30%',
          content: [
            {
              type: 'component',
              componentType: 'sidebar',
              title: 'Sidebar',
              isClosable: false,
              reorderEnabled: false,
              header: { show: false },
            },
          ],
        },
        {
          type: 'column',
          size: narrow ? '100%' : '75%',
          content: [
            {
              type: 'component',
              componentType: 'lane-header',
              title: 'Lane',
              isClosable: false,
              reorderEnabled: false,
              header: { show: false },
              size: '10%',
              minSize: '64px',
            },
            {
              type: 'row',
              content: [
                {
                  type: 'stack',
                  title: 'Output',
                  isClosable: false,
                  reorderEnabled: true,
                  header: { show: true },
                  size: narrow ? '100%' : '65%',
                  content: [
                    { type: 'component', componentType: 'output', title: '📤 Output', isClosable: false, reorderEnabled: true },
                    { type: 'component', componentType: 'queue', title: '📋 Tasks', isClosable: false, reorderEnabled: true },
                    { type: 'component', componentType: 'events', title: '📜 Log', isClosable: false, reorderEnabled: true },
                  ],
                },
                {
                  type: 'stack',
                  title: 'Settings',
                  isClosable: false,
                  reorderEnabled: true,
                  header: { show: true },
                  size: narrow ? '100%' : '35%',
                  content: [
                    { type: 'component', componentType: 'enqueue', title: '➕ Add', isClosable: false, reorderEnabled: true },
                    { type: 'component', componentType: 'advanced', title: '⚙️ Settings', isClosable: false, reorderEnabled: true },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}

function outputOnlyDockConfig() {
  return {
    settings: { ...DOCK_SETTINGS },
    header: { popout: false, maximise: false, close: false },
    root: {
      type: 'column',
      content: [
        {
          type: 'component',
          componentType: 'lane-header',
          title: 'Lane',
          isClosable: false,
          reorderEnabled: false,
          header: { show: false },
          size: '10%',
          minSize: '64px',
        },
        {
          type: 'component',
          componentType: 'output',
          title: 'Output',
          isClosable: false,
          reorderEnabled: false,
          header: { show: false },
          size: '1fr',
        },
      ],
    },
  };
}

function laneData(projectId) {
  const snap = state.snapshot;
  const project = currentProject(projectId);
  const tasks = tasksOf(projectId);
  const runs = runsOf(projectId);
  const running = runs.some((r) => r.status === 'running');
  const pending = tasks.filter((t) => t.status === 'pending').length;
  const last = tasks.at(-1);
  const data = { snap, project, tasks, runs, running, pending, last };
  const status = laneStatus(project, data);
  const retryable = tasks.toReversed().find((t) => t.status === 'failed' || t.status === 'stopped') ?? null;
  return { ...data, status, retryable };
}

function destroyDock() {
  if (!laneDock) return;
  const dock = laneDock;
  laneDock = null;
  dock.observer?.disconnect();
  dock.media?.removeEventListener('change', dock.onMedia);
  try { dock.layout.destroy(); } catch { /* already gone */ }
}

function createOutputPane() {
  const statusEl = h('span', { id: 'output-status' });
  const liveEl = h('span', { id: 'output-live' });
  const statsEl = h('div', { class: 'row small stats', 'aria-label': 'Run counts' });
  const meterEl = h('span', { id: 'context-meter', class: 'context-meter', 'aria-label': 'Context usage' });
  const fontSizeEl = h('input', {
    type: 'range', min: '0.7', max: '1.3', step: '0.05', value: '1.0',
    'aria-label': 'Font size', class: 'font-size-slider', title: 'Font size (0.7–1.3rem)',
  });
  const entriesContainer = h('div', { class: 'output-entries', tabindex: 0, 'aria-label': 'Structured output log' });
  const filterInput = h('input', {
    type: 'search', placeholder: 'Filter entries…', class: 'output-filter', 'aria-label': 'Filter output entries',
    on: { input: (event) => { state.outputFilter = event.target.value; renderEntries(); } },
  });
  const currentText = () => {
    const runId = state.outputRunId;
    return runId ? state.outputs.get(runId) ?? '' : '';
  };
  const copyBtn = h('button', {
    class: 'output-action', title: 'Copy the full transcript', 'aria-label': 'Copy transcript',
    on: {
      click: async () => {
        const text = currentText();
        if (!text) return;
        try {
          await navigator.clipboard.writeText(text);
          toast('Transcript copied');
        } catch {
          toast('Copy failed — clipboard blocked', 'error');
        }
      },
    },
  }, icon('📋'));
  const downloadBtn = h('button', {
    class: 'output-action', title: 'Download the transcript as a .log file', 'aria-label': 'Download transcript',
    on: {
      click: () => {
        const runId = state.outputRunId;
        const text = currentText();
        if (!runId || !text) return;
        const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        const link = h('a', { href: url, download: `run-${runId.slice(0, 8)}.log` });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1_000);
      },
    },
  }, icon('💾'));
  const expandAllGlyph = h('span', { class: 'emoji', 'aria-hidden': 'true' }, '⊞');
  const expandAllBtn = h('button', {
    class: 'output-action', title: 'Expand or collapse all tool output', 'aria-label': 'Toggle all tool output',
    on: {
      click: () => {
        const tools = state.outputEntries.filter((entry) => entry.type === 'tool');
        const allOpen = tools.length > 0 && tools.every((entry) => state.expandedTools.has(entry.index));
        if (allOpen) state.expandedTools.clear();
        else for (const entry of tools) state.expandedTools.add(entry.index);
        renderEntries();
      },
    },
  }, expandAllGlyph);

  const stopBtn = h('button', {
    class: 'stop',
    title: 'Stop the active run (Esc)',
    on: { click: () => call('task.stop').catch(fail) },
  }, icon('⏹️'), ' Stop');
  const continueBtn = h('button', {
    class: 'continue',
    title: 'Queue continue-plan for the current plan (C)',
    on: { click: () => continuePlan() },
  }, icon('▶️'), ' Continue');
  const retryBtn = h('button', {
    class: 'retry',
    title: 'Retry the last failed or stopped task (R)',
    on: { click: () => retryLast() },
  }, icon('🔄'), ' Retry');
  const wrapupBtn = h('button', {
    class: 'wrapup',
    title: 'Wrap up — finish and commit (W)',
    on: { click: () => wrapUp() },
  }, icon('🏁'), ' Wrap-up');

  const el = h('div', { class: 'pane pane-output' },
    h('div', { class: 'spread output-head' },
      h('div', { class: 'row small muted' }, statusEl, liveEl, meterEl, copyBtn, downloadBtn),
      statsEl,
      h('div', { class: 'row small output-toolbar' }, expandAllBtn, fontSizeEl, filterInput),
    ),
    entriesContainer,
    h('div', { class: 'row actions' },
      stopBtn,
      continueBtn,
      retryBtn,
      wrapupBtn,
    ),
  );

  const stageChip = (count, label, tone = '') =>
    h('span', { class: `stage-chip ${tone}`.trim() }, badgeIcon(label), ` ${count} ${label}`);

  function parseEntries(rawOutput) {
    const entries = [];
    let currentEntry = null;
    const lines = rawOutput.split('\n');
    for (const line of lines) {
      if (line.trim() === '' && (!currentEntry || currentEntry.type !== 'text')) continue;
      if (line.startsWith('[thinking]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'thinking', timestamp: Date.now(), payload: line.slice(10).trim() };
      } else if (line.startsWith('[error]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'error', timestamp: Date.now(), payload: line.slice(7).trim() };
      } else if (line.match(/^\[(edit|read|write|bash|grep|glob|task|list|webfetch|websearch|patch|todo)/)) {
        if (currentEntry) entries.push(currentEntry);
        const match = line.match(/^\[(\w+)(?: failed)?\]\s*(.*)/);
        currentEntry = {
          type: 'tool',
          timestamp: Date.now(),
          payload: { tool: match[1], detail: match[2]?.trim() || '', failed: line.includes(' failed') },
        };
      } else if (line.startsWith('[models]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'model_wait', timestamp: Date.now(), payload: line.slice(8).trim() };
      } else if (line.startsWith('[fallback]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'fallback', timestamp: Date.now(), payload: line.slice(10).trim() };
      } else if (line.startsWith('[run.started]') || line.startsWith('[run.done]') || line.startsWith('[run.failed]') || line.startsWith('[run.stopped]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'system', timestamp: Date.now(), payload: line };
      } else {
        if (!currentEntry || currentEntry.type !== 'text') {
          if (currentEntry) entries.push(currentEntry);
          currentEntry = { type: 'text', timestamp: Date.now(), payload: line };
        } else {
          currentEntry.payload += '\n' + line;
        }
      }
    }
    if (currentEntry) entries.push(currentEntry);
    return entries;
  }

  function renderEntry(entry, index) {
    const filter = state.outputFilter?.toLowerCase() ?? '';
    const match = !filter || JSON.stringify(entry.payload).toLowerCase().includes(filter);
    if (!match) return null;

    const isSelected = state.selectedEntryIndex === index;
    const dotColors = {
      text: 'var(--muted)',
      tool: 'var(--accent)',
      thinking: '#a855f7',
      error: 'var(--bad)',
      model_wait: 'var(--warn)',
      fallback: 'var(--warn)',
      system: 'var(--info)',
    };
    const dotColor = dotColors[entry.type] ?? 'var(--muted)';
    const markers = { text: '·', tool: '▸', thinking: '◆', error: '✕', model_wait: '⏳', fallback: '↗', system: 'ℹ' };
    const marker = markers[entry.type] ?? '·';

    let content;
    if (entry.type === 'text') {
      content = h('pre', { class: 'entry-text' }, entry.payload);
    } else if (entry.type === 'tool') {
      const { tool, detail, failed } = entry.payload;
      const expanded = state.expandedTools.has(entry.index);
      content = h('div', { class: `entry-tool${failed ? ' failed' : ''}` },
        h('span', { class: 'tool-summary' }, `[${tool}] ${detail}`),
        h('button', {
          class: 'tool-expand small',
          'aria-label': expanded ? 'Collapse tool output' : 'Expand tool output',
          on: {
            click: () => {
              if (expanded) state.expandedTools.delete(entry.index);
              else state.expandedTools.add(entry.index);
              renderEntries();
            },
          },
        }, expanded ? '▼' : '▶'),
        expanded ? h('pre', { class: 'tool-output' }, detail) : null,
      );
    } else if (entry.type === 'thinking') {
      content = h('div', { class: 'entry-thinking' },
        h('span', { class: 'thinking-label' }, 'Thinking…'),
        h('pre', { class: 'thinking-content' }, entry.payload),
      );
    } else if (entry.type === 'error') {
      content = h('div', { class: 'entry-error' }, entry.payload);
    } else if (entry.type === 'model_wait' || entry.type === 'fallback') {
      content = h('div', { class: `entry-model-wait ${entry.type}` }, entry.payload);
    } else {
      content = h('div', { class: 'entry-system' }, entry.payload);
    }

    return h('div', {
      class: `output-entry ${entry.type}${isSelected ? ' selected' : ''}`,
      'data-index': String(index),
      on: { click: () => { state.selectedEntryIndex = index; renderEntries(); entriesContainer.scrollTop = entriesContainer.scrollHeight; } },
    },
      h('div', { class: 'entry-gutter' },
        h('span', { class: 'entry-marker', style: `color: ${dotColor}` }, marker),
        h('span', { class: 'entry-dot', style: `background: ${dotColor}` }),
      ),
      content,
    );
  }

  function renderEntries() {
    const runId = state.outputRunId;
    const raw = runId ? state.outputs.get(runId) ?? '' : '';
    const entries = raw ? parseEntries(raw) : [];
    entries.forEach((entry, index) => { entry.index = index; });
    state.outputEntries = entries;
    copyBtn.disabled = !raw;
    downloadBtn.disabled = !raw;
    const tools = entries.filter((entry) => entry.type === 'tool');
    const allOpen = tools.length > 0 && tools.every((entry) => state.expandedTools.has(entry.index));
    expandAllBtn.disabled = tools.length === 0;
    expandAllBtn.title = allOpen ? 'Collapse all tool output' : 'Expand all tool output';
    expandAllBtn.setAttribute('aria-label', allOpen ? 'Collapse all tool output' : 'Expand all tool output');
    expandAllGlyph.textContent = allOpen ? '⊟' : '⊞';
    const filtered = entries.filter((e, i) => {
      const filter = state.outputFilter?.toLowerCase() ?? '';
      return !filter || JSON.stringify(e.payload).toLowerCase().includes(filter);
    });
    if (state.selectedEntryIndex >= filtered.length) state.selectedEntryIndex = filtered.length - 1;
    // Virtualization: keep last 500 entries in DOM
    const MAX_ENTRIES = 500;
    const start = Math.max(0, filtered.length - MAX_ENTRIES);
    const visible = filtered.slice(start);
    const offset = start;
    if (visible.length === 0) {
      const message = !runId
        ? 'No run selected — queue a task or pick one in Tasks.'
        : !raw
          ? (state.outputLoading?.has(runId) ? 'Loading output…' : 'No output yet — waiting for the run to start…')
          : 'No entries match the filter.';
      entriesContainer.replaceChildren(h('p', { class: 'empty output-empty' }, message));
      return;
    }
    entriesContainer.replaceChildren(...visible.map((entry, i) => renderEntry(entry, i + offset)));
    if (!state.scrollLock) entriesContainer.scrollTop = entriesContainer.scrollHeight;
  }

  function paintMeter(contextTokens, contextWindow, source) {
    if (!contextTokens || !contextWindow) {
      meterEl.textContent = '🧠 —';
      return;
    }
    if (source === 'fallback') {
      meterEl.textContent = `🧠 ${(contextTokens / 1000).toFixed(1)}k tokens (window unknown)`;
      return;
    }
    const percent = Math.round((contextTokens / contextWindow) * 100);
    const colorClass = percent < 50 ? 'green' : percent < 80 ? 'amber' : 'red';
    meterEl.innerHTML = `<span class="meter-label">🧠</span> <div class="meter-track"><div class="meter-fill ${colorClass}" style="width: ${percent}%"></div></div> <span class="meter-value">${percent}%</span> <span class="meter-detail">${(contextTokens/1000).toFixed(1)}k / ${(contextWindow/1000).toFixed(1)}k</span>`;
  }

  function updateMeter(run) {
    if (!run) { meterEl.textContent = ''; return; }
    paintMeter(run.context_tokens, run.context_window, run.context_source);
  }

  return {
    el,
    render: renderEntries,
    setContext: (contextTokens, contextWindow, source) => paintMeter(contextTokens, contextWindow, source),
    update(projectId, data) {
      const { running, pending, tasks, runs, retryable } = data;
      stopBtn.disabled = !running;
      retryBtn.disabled = !retryable;
      liveEl.textContent = running ? '● live' : '';
      const failed = tasks.filter((t) => t.status === 'failed').length;
      const done = tasks.filter((t) => t.status === 'done').length;
      statsEl.replaceChildren(
        stageChip(running ? 1 : 0, 'running', running ? 'live' : ''),
        stageChip(pending, 'queued', pending ? 'warn' : ''),
        stageChip(done, 'done', done ? 'ok' : ''),
        stageChip(failed, 'failed', failed ? 'bad' : ''),
        h('span', { class: 'stage-chip muted' }, icon('📊'), ` ${runs.length} run${runs.length === 1 ? '' : 's'}`),
      );
      const run = displayedRun(projectId);
      const nextRunId = run?.id ?? null;
      if (nextRunId !== state.outputRunId) state.expandedTools.clear();
      state.outputRunId = nextRunId;
      if (run) {
        updateMeter(run);
        ensureRunOutput(run.id);
      }
      renderEntries();
      updateStatusLine();
    },
  };
}

function createEnqueuePane() {
  const dispatch = h('select', {
    'aria-label': 'Session dispatch',
    on: { change: (event) => { state.draft.dispatch = event.target.value; } },
  }, ...dispatchOptions(true));
  dispatch.value = state.draft.dispatch;

  const chips = h('div', { class: 'row small' });
  const planPath = h('input', {
    'aria-label': 'Plan file path',
    placeholder: 'TODO12.md',
    value: state.draft.planPath,
    on: { input: (event) => { state.draft.planPath = event.target.value; } },
  });
  const addPlan = h('form', {
    class: 'add-row add-plan',
    on: { submit: (event) => {
      event.preventDefault();
      const path = planPath.value.trim();
      if (!path || !laneDock) return;
      call('task.add', { projectId: laneDock.projectId, path, dispatch: dispatch.value }).then(() => {
        state.draft.planPath = '';
        planPath.value = '';
        state.notice = '';
      }).catch(fail);
    } },
  }, planPath, h('button', { type: 'submit' }, icon('➕'), ' Queue plan'));

  const promptText = h('textarea', {
    'aria-label': 'Prompt',
    placeholder: 'Ask the model to do something…',
    rows: 3,
    value: state.draft.prompt,
    on: { input: (event) => { state.draft.prompt = event.target.value; } },
  });
  const applyPreset = (preset) => {
    if (!preset) return;
    const plan = state.draft.planPath.trim() || 'TODO.md';
    state.draft.prompt = preset.template.replaceAll('{{plan}}', plan);
    promptText.value = state.draft.prompt;
  };
  const presetSelect = h('select', {
    'aria-label': 'Prompt preset',
    on: { change: (event) => {
      const preset = state.presets.find((item) => item.id === event.target.value);
      state.draft.presetId = preset?.id ?? '';
      applyPreset(preset);
    } },
  });
  const addPrompt = h('form', {
    class: 'add-row add-prompt',
    on: { submit: (event) => {
      event.preventDefault();
      const prompt = promptText.value.trim();
      if (!prompt || !laneDock) return;
      call('task.addPrompt', {
        projectId: laneDock.projectId,
        prompt,
        planPath: state.draft.planPath.trim() || undefined,
        dispatch: dispatch.value,
      }).then(() => {
        state.draft.prompt = '';
        state.draft.presetId = '';
        promptText.value = '';
        presetSelect.value = '';
        state.notice = '';
      }).catch(fail);
    } },
  }, promptText, h('button', { type: 'submit' }, icon('➕'), ' Queue prompt'));

  const el = h('div', { class: 'pane pane-side pane-enqueue' },
    h('div', { class: 'side-group' }, icon('🔗'), ' Session'),
    dispatch,
    h('div', { class: 'side-group' }, icon('📝'), ' Plan'),
    chips,
    addPlan,
    h('div', { class: 'side-group' }, icon('✨'), ' Preset'),
    presetSelect,
    h('div', { class: 'side-group' }, icon('💬'), ' Prompt'),
    addPrompt,
  );
  return {
    el,
    focus() {
      planPath.focus();
      planPath.select?.();
    },
    update(projectId) {
      const info = state.info?.projectId === projectId ? state.info : null;
      const todoFiles = info?.todoFiles ?? [];
      chips.replaceChildren(...todoFiles.slice(0, 12).map((file) => h('button', {
        class: `chip${state.draft.planPath === file ? ' active' : ''}`,
        title: `Use ${file}`,
        on: { click: () => {
          state.draft.planPath = file;
          planPath.value = file;
          const preset = state.presets.find((item) => item.id === state.draft.presetId);
          if (preset?.needsPlan) applyPreset(preset);
          render();
        } },
      }, file)));
      presetSelect.replaceChildren(
        h('option', { value: '' }, '✨ Preset prompt…'),
        ...state.presets.map((preset) => h('option', { value: preset.id }, `✨ ${preset.name}`)),
      );
      presetSelect.value = state.draft.presetId;
      dispatch.value = state.draft.dispatch;
      if (planPath.value !== state.draft.planPath) planPath.value = state.draft.planPath;
      if (promptText.value !== state.draft.prompt) promptText.value = state.draft.prompt;
    },
  };
}

function createQueuePane() {
  const list = h('ul', { class: 'tasks', 'aria-label': 'Tasks' });
  const empty = h('p', { class: 'empty' }, icon('📋'), ' Nothing queued yet.');
  const el = h('div', { class: 'pane pane-side pane-queue' }, empty, list);
  return {
    el,
    update(projectId, data) {
      const { tasks, snap } = data;
      empty.style.display = tasks.length === 0 ? '' : 'none';
      if (tasks.length === 0) { list.replaceChildren(); return; }
      const pendingOrder = new Map(
        tasks.filter((task) => task.status === 'pending').map((task, index) => [task.id, index + 1]),
      );
      list.replaceChildren(...tasks.toReversed().map((task) => {
        const taskRuns = snap.runs.filter((r) => r.task_id === task.id);
        const activeRun = taskRuns.find((r) => r.status === 'running');
        const queuePos = pendingOrder.get(task.id);
        const label = taskLabel(task);
        const select = h('select', {
          'aria-label': `Dispatch for ${label}`,
          on: { change: (event) => call('task.setDispatch', { id: task.id, dispatch: event.target.value }).catch(fail) },
        }, ...dispatchOptions(true));
        select.value = task.dispatch;
        const retryHint = task.dispatch === 'fresh'
          ? 'Retry (R) starts a fresh session.'
          : 'Retry (R) resumes the session.';
        return h('li', { class: `task ${task.status}${task.id === state.viewTaskId ? ' viewed' : ''}` },
          h('button', {
            class: 'task-main',
            on: { click: () => { state.viewTaskId = task.id; render(); } },
          },
            h('span', { class: `badge kind ${task.kind}` }, badgeIcon(task.kind), ` ${task.kind}`),
            h('strong', { title: label ?? '' }, (label ?? '').slice(0, 120)),
            statusBadge(task.status),
          ),
          h('span', { class: 'row' },
            h('span', { class: 'muted small' }, icon('📊'), ` ${taskRuns.length} run${taskRuns.length === 1 ? '' : 's'}`,
              snap.limits?.runListLimit && taskRuns.length >= snap.limits.runListLimit
                ? ` (newest ${snap.limits.runListLimit})`
                : ''),
            queuePos ? h('span', { class: 'small muted' }, icon('⏳'), ` #${queuePos} in queue`) : null,
            activeRun ? h('span', { class: 'small muted' }, icon('⏱'), ' ',
              h('span', { 'data-started': activeRun.started_at }, `${fmtDuration(Date.now() - activeRun.started_at)} elapsed`)) : null,
            h('span', { class: 'small muted' }, icon('🔗'), ' session'),
            select,
            task.status === 'pending' ? h('button', {
              title: 'Stop this queued task before it starts',
              on: { click: () => call('task.stop', { id: task.id }).catch(fail) },
            }, icon('⏹'), ' Stop') : null,
            task.status === 'failed' || task.status === 'stopped' ? h('button', {
              title: 'Retry this task (R)',
              on: { click: () => call('task.retry', { id: task.id }).catch(fail) },
            }, icon('🔄'), ' Retry') : null,
            task.status !== 'running' ? h('button', {
              title: 'Remove this task from the lane',
              on: { click: () => call('task.remove', { id: task.id }).catch(fail) },
            }, icon('🗑'), ' Remove') : null,
          ),
          task.error ? h('span', { class: 'error small' },
            `${task.error} — ${task.status === 'stopped' ? 'Retry (R) to run it again.' : retryHint}`) : null,
        );
      }));
    },
  };
}

function createAdvancedPane() {
  const select = modelSelect(currentProject(laneDock?.projectId));
  const modelNote = h('span', { class: 'small muted' });
  const limits = h('div', { class: 'small muted limits' });
  const el = h('div', { class: 'pane pane-side pane-advanced' },
    h('div', { class: 'side-group' }, icon('🧠'), ' Model preference'),
    select,
    modelNote,
    h('div', { class: 'row' },
      h('a', { class: 'small', href: '#/models' }, icon('⚙️'), ' Manage model queue ', h('kbd', { class: 'key key-models' }, 'M'), ' →'),
    ),
    h('p', { class: 'small muted' },
      'Auto uses the next ready model in the queue. A specific model is tried first; if it fails, it cools down and the next ready model takes over.'),
    h('div', { class: 'side-group' }, icon('🔗'), ' Session'),
    h('div', { class: 'row' },
      h('button', {
        on: { click: () => {
          if (laneDock) call('project.clearSession', { id: laneDock.projectId }).catch(fail);
        } },
      }, icon('🧹'), ' Clear session'),
    ),
    h('div', { class: 'side-group' }, icon('⏱️'), ' Limits'),
    limits,
  );
  return {
    el,
    update(projectId) {
      const project = currentProject(projectId);
      if (!project) return;
      const snap = state.snapshot;
      if (document.activeElement !== select) fillModelSelect(select, project);
      else select.value = project.model ?? '';
      modelNote.replaceChildren(h('span', {}, ...modelHintNode(project)));
      limits.textContent = snap.limits
        ? [
          `timeouts: first output ${Math.round(snap.limits.firstOutputMs / 1000)}s · stall ${Math.round(snap.limits.stallMs / 1000)}s · total ${Math.round(snap.limits.totalMs / 1000)}s`,
          `plan loop: ${snap.limits.autoContinue ? 'on' : 'off'} · report 100% → stop · no report → assume complete + warn`,
          `fresh session above ${snap.limits.contextThresholdPercent}% context (window lookup in opencode, fallback ${snap.limits.contextWindowTokens} tokens)`,
          `continue prompt "${snap.limits.continuePrompt}" · max iterations ${snap.limits.maxIterations === 0 ? 'unlimited' : snap.limits.maxIterations}`,
        ].join('\n')
        : '';
    },
  };
}

function createEventsPane() {
  return { el: h('div', { class: 'pane pane-side pane-events' },
    h('ul', { class: 'events', id: 'lane-events' }),
  ) };
}

function createSidebarPane() {
  const sidebarEl = sidebar(parseRoute());
  return {
    el: sidebarEl,
    update() {
      const fresh = sidebar(parseRoute());
      sidebarEl.replaceWith(fresh);
    },
  };
}

function createLaneHeaderPane() {
  const header = h('div', { class: 'lane-header-pane' });
  return {
    el: header,
    update(projectId, data) {
      const { project, status, tasks, pending } = data;
      const failed = tasks.filter((t) => t.status === 'failed').length;
      const info = state.info?.projectId === project.id ? state.info : null;
      const plan = planContextOf(project.id);
      header.replaceChildren(
        h('div', { class: 'row lane-title' },
          h('h2', {}, icon('📁'), ' ', project.name),
          h('span', { class: 'small muted path', title: project.repo_path }, project.repo_path),
        ),
        h('div', { class: 'row small muted lane-meta' },
          h('span', { class: 'lane-state' },
            statusBadge(status),
            info?.branch ? h('span', { title: 'git branch' }, icon('🌿'), ` ${info.branch}`) : null,
            planContextNode(plan),
            project.session_id
              ? h('span', { title: project.session_id }, icon('🔗'), ` session ${project.session_id.slice(0, 14)}…`)
              : h('span', {}, icon('⚪'), ' no session'),
          ),
          h('label', { class: 'row model-picker' },
            h('span', { class: 'small muted' }, icon('🧠'), ' Model'),
            modelSelect(project),
          ),
          h('span', { class: 'small muted model-hint' }, ...modelHintNode(project)),
          h('span', { class: 'lane-counts' }, icon('⏳'), ` ${pending} queued · `, icon('❌'), ` ${failed} failed`),
          h('button', {
            class: 'side-toggle',
            title: 'Toggle sidebar (B) — reloads the fixed default layout',
            'aria-pressed': String(state.dock.sidebar),
            on: { click: toggleSidebar },
          }, state.dock.sidebar ? [icon('⬅️'), ' Hide sidebar'] : [icon('➡️'), ' Show sidebar']),
          state.notice ? h('span', { class: 'error' }, state.notice) : null,
        ),
      );
    },
  };
}

function registerDockComponents(dock) {
  const factories = {
    output: createOutputPane,
    enqueue: createEnqueuePane,
    queue: createQueuePane,
    advanced: createAdvancedPane,
    events: createEventsPane,
    sidebar: createSidebarPane,
    'lane-header': createLaneHeaderPane,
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

function fillLaneHeader(dock, data) {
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
      console.error('[dock] default loadLayout failed', fallbackError);
      return false;
    }
  }
}

function updateLaneDock() {
  const dock = laneDock;
  if (!dock) return;
  const data = laneData(dock.projectId);
  if (!data.project) { destroyDock(); return; }
  fillLaneHeader(dock, data);
  dock.layout.updateSizeFromContainer();
  for (const pane of dock.components.values()) pane.update?.(dock.projectId, data);
  applyFilters();
  updateStatusLine();
}

function mountLane(projectId) {
  destroyDock();
  const host = h('div', { id: 'lane-dock', class: 'lane-dock' });
  app.replaceChildren(
    h('main', { class: 'lane-host' }, host),
  );
  const layout = new GoldenLayout(host);
  const media = window.matchMedia('(max-width: 50rem)');
  const dock = {
    projectId,
    host,
    projectsKey: state.snapshot.projects.map((p) => p.id).join(','),
    layout,
    components: new Map(),
    media,
    narrow: media.matches,
    onMedia: null,
  };
  laneDock = dock;
  dock.observer = new ResizeObserver(() => {
    if (laneDock === dock) dock.layout.updateSizeFromContainer();
  });
  dock.observer.observe(host);
  dock.onMedia = () => {
    if (laneDock !== dock || media.matches === dock.narrow) return;
    dock.narrow = media.matches;
    loadDockLayout(dock, state.dock.sidebar ? defaultDockConfig() : outputOnlyDockConfig());
    updateLaneDock();
  };
  media.addEventListener('change', dock.onMedia);
  registerDockComponents(dock);
  // Load persisted layout or use default
  const saved = state.layout[projectId];
  const config = saved || (state.dock.sidebar ? defaultDockConfig() : outputOnlyDockConfig());
  loadDockLayout(dock, config);
  updateLaneDock();
  // Save layout on changes
  layout.on('stateChanged', () => saveLayout(projectId));
}

function saveLayout(projectId) {
  if (!laneDock || laneDock.projectId !== projectId || !laneDock.layout.isInitialised) return;
  try {
    state.layout[projectId] = laneDock.layout.saveLayout();
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(state.layout));
  } catch (error) {
    console.error('[dock] saveLayout failed', error);
  }
}

function loadSavedLayouts() {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY);
    if (saved) state.layout = JSON.parse(saved);
  } catch { state.layout = {}; }
}

function syncSidebar() {
  const dock = laneDock;
  if (!dock) return;
  const key = state.snapshot.projects.map((p) => p.id).join(',');
  if (key === dock.projectsKey) return;
  dock.projectsKey = key;
  const sidebarPane = dock.components.get('sidebar');
  if (sidebarPane && sidebarPane.update) {
    sidebarPane.update();
  }
}

function applySidebarCollapse() {
  const dock = laneDock;
  if (!dock) return;
  const config = state.dock.sidebar ? defaultDockConfig() : outputOnlyDockConfig();
  if (loadDockLayout(dock, config)) saveLayout(dock.projectId);
}

function toggleSidebar() {
  state.dock.sidebar = !state.dock.sidebar;
  localStorage.setItem('factory2.dock.sidebar', state.dock.sidebar ? '1' : '0');
  if (!laneDock) { render(); return; }
  applySidebarCollapse();
  updateLaneDock();
}

function retryLast() {
  const r = parseRoute();
  if (r.view !== 'lane') return;
  const { retryable } = laneData(r.projectId);
  if (!retryable) return;
  call('task.retry', { id: retryable.id }).catch(fail);
}

function continuePlan() {
  const r = parseRoute();
  if (r.view !== 'lane') return;
  const { tasks } = laneData(r.projectId);
  const lastPlan = tasks.toReversed().find((t) => t.kind === 'plan' && t.path);
  const info = state.info?.projectId === r.projectId ? state.info : null;
  const plan = state.draft.planPath.trim() || lastPlan?.path || info?.todoFiles?.[0];
  if (!plan) { fail(new Error('Pick a plan in the sidebar first, or type a plan path.')); return; }
  const preset = state.presets.find((p) => p.id === 'continue-plan');
  const template = preset?.template ?? 'Continue implementing the `{{plan}}` plan. Update the plan and commit.';
  call('task.addPrompt', {
    projectId: r.projectId,
    prompt: template.replaceAll('{{plan}}', plan),
    planPath: plan,
    dispatch: state.draft.dispatch,
  }).catch(fail);
}

function wrapUp() {
  const r = parseRoute();
  if (r.view !== 'lane') return;
  const { tasks } = laneData(r.projectId);
  const lastPlan = tasks.toReversed().find((t) => t.kind === 'plan' && t.path);
  const info = state.info?.projectId === r.projectId ? state.info : null;
  const plan = state.draft.planPath.trim() || lastPlan?.path || info?.todoFiles?.[0];
  if (!plan) { fail(new Error('Pick a plan in the sidebar first, or type a plan path.')); return; }
  const prompt = `Wrap it up — finish the ${plan} plan. Complete any remaining items, verify the changes, and commit.`;
  call('task.addPrompt', {
    projectId: r.projectId,
    prompt,
    planPath: plan,
    dispatch: state.draft.dispatch,
  }).catch(fail);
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
      const submitBtn = event.target.querySelector('button[type="submit"]');
      const originalText = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Adding…';
      call('model.add', { identifier }).then(() => {
        state.notice = '';
        state.draft.newModel = '';
        addInput.value = '';
        state.notice = '✅ Model added';
        setTimeout(() => { if (state.notice === '✅ Model added') { state.notice = ''; render(); } }, 2000);
        render();
      }).catch((error) => {
        fail(error);
      }).finally(() => {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      });
    } },
  }, addInput, h('button', { type: 'submit' }, icon('➕'), ' Add model'));

  let note = null;
  if (models.length === 0) {
    note = h('p', { class: 'notice' }, icon('💡'), ' No models in the queue yet. Add one below.');
  } else if (summary.enabled.length === 0) {
    note = h('p', { class: 'notice bad' },
      icon('⛔'), ' No models enabled — queued tasks wait here until you enable one.');
  } else if (summary.ready.length === 0) {
    note = h('p', { class: 'notice warn' },
      icon('⏳'), ' All enabled models are cooling down — the queue waits for ',
      `${summary.waitingFor} in `,
      cooldownNode(summary.until, { before: '', after: '' }),
      '.');
  } else {
    note = h('p', { class: 'small muted' },
      icon('✅'), ` Next ready model: ${summary.next.identifier}. Cooling and disabled models are skipped.`);
  }

  const rows = models.map((model, index) => {
    const availability = modelAvailability(model);
    const isNext = summary.next?.id === model.id;
    let badge;
    if (isNext) badge = h('span', { class: 'badge next', title: 'Next model the queue will use' }, badgeIcon('next'), ' next');
    else if (availability === 'cooling') {
      badge = h('span', { class: 'badge cooling' },
        badgeIcon('cooling'), ' ',
        cooldownNode(model.cooldown_until, { before: 'cooling ', after: '' }));
    } else badge = h('span', { class: `badge ${availability}` }, badgeIcon(availability), ` ${availability}`);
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
    const remove = armedButton({
      label: '🗑 Remove',
      confirmLabel: '⚠️ Confirm remove',
      title: `Remove ${model.identifier} from the queue`,
      onConfirm: () => call('model.remove', { id: model.id }).catch(fail),
    });
    return h('li', { class: `model-row ${availability}${isNext ? ' is-next' : ''}` },
      h('span', { class: 'model-rank', title: `Priority ${index + 1}` }, `#${index + 1}`),
      h('div', { class: 'model-main' },
        h('strong', { class: 'model-id' }, model.identifier),
        h('span', { class: 'row small' }, badge),
      ),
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
      h('span', { class: 'row model-actions' }, up, down, retry, remove),
    );
  });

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
    models.length === 0
      ? null
      : h('ul', { class: 'model-list', 'aria-label': 'Model selection queue' }, ...rows),
  );
}

function activityView() {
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

function applyFilters() {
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
  if (laneDock) fill('lane-events', state.events.filter((entry) => matches(entry, laneDock.projectId)));
  fill('all-events', state.events.filter((entry) => matches(entry, state.filter.projectId)));
  const live = document.getElementById('output-live');
  if (live) {
    const r = parseRoute();
    const running = r.view === 'lane' && runsOf(r.projectId).some((run) => run.status === 'running');
    live.textContent = running ? '● live' : '';
  }
}

window.addEventListener('hashchange', () => {
  state.viewTaskId = null;
  state.outputRunId = null;
  state.notice = '';
  destroyDock();
  render();
});

window.addEventListener('keydown', (event) => {
  const r = parseRoute();
  const active = document.activeElement;
  const tag = active?.tagName ?? '';
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    if (r.view !== 'lane') return;
    const form = active?.closest?.('form.add-row');
    if (form) {
      event.preventDefault();
      if (form.requestSubmit) form.requestSubmit();
      else form.querySelector('button[type="submit"]')?.click();
    }
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key === 'k') {
    event.preventDefault();
    state.modal = { type: 'commandPalette', data: {} };
    render();
    return;
  }
  if (event.key === 'Escape') {
    if (typing) { active.blur?.(); return; }
    if (state.modal.type) {
      state.modal = { type: null, data: null };
      render();
      return;
    }
    if (r.view !== 'lane') return;
    if (laneData(r.projectId).running) {
      event.preventDefault();
      call('task.stop').catch(fail);
    }
    return;
  }
  if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'm') {
    event.preventDefault();
    if (r.view !== 'models') location.hash = '#/models';
    return;
  }
  if (key === '?' || (event.shiftKey && key === '/')) {
    event.preventDefault();
    state.modal = { type: 'hotkeys', data: {} };
    render();
    return;
  }
  if (r.view !== 'lane') return;
  if (key === 'b') { event.preventDefault(); toggleSidebar(); }
  else if (key === 'r') { event.preventDefault(); retryLast(); }
  else if (key === 'c') { event.preventDefault(); continuePlan(); }
  else if (key === 'a') {
    event.preventDefault();
    if (focusPane('enqueue')) laneDock?.components.get('enqueue')?.focus?.();
  } else if (key === 't') { event.preventDefault(); focusPane('queue'); }
  else if (key === 's') { event.preventDefault(); focusPane('advanced'); }
  else if (key === 'l') { event.preventDefault(); focusPane('events'); }
  else if (key === 'j') {
    event.preventDefault();
    const entriesContainer = document.querySelector('.output-entries');
    if (entriesContainer && state.outputEntries.length) {
      state.selectedEntryIndex = Math.min(state.selectedEntryIndex + 1, state.outputEntries.length - 1);
      const entryEl = entriesContainer.querySelector(`[data-index="${state.selectedEntryIndex}"]`);
      if (entryEl) entryEl.scrollIntoView({ block: 'nearest' });
      render();
    }
  } else if (key === 'k') {
    event.preventDefault();
    const entriesContainer = document.querySelector('.output-entries');
    if (entriesContainer && state.outputEntries.length) {
      state.selectedEntryIndex = Math.max(state.selectedEntryIndex - 1, 0);
      const entryEl = entriesContainer.querySelector(`[data-index="${state.selectedEntryIndex}"]`);
      if (entryEl) entryEl.scrollIntoView({ block: 'nearest' });
      render();
    }
  }
});

let lastStatusTick = Date.now();
function tick() {
  const now = Date.now();
  const expired = (state.snapshot.models ?? []).some((model) =>
    model.cooldown_until && model.cooldown_until > lastStatusTick && model.cooldown_until <= now);
  lastStatusTick = now;
  for (const el of document.querySelectorAll('[data-until]')) {
    const until = Number(el.getAttribute('data-until'));
    if (!until) continue;
    const before = el.getAttribute('data-before') ?? '';
    const after = el.getAttribute('data-after') ?? '';
    el.textContent = `${before}${coolingLeft(until)}s${after}`;
  }
  for (const el of document.querySelectorAll('[data-started]')) {
    const started = Number(el.getAttribute('data-started'));
    if (started) el.textContent = `${fmtDuration(now - started)} elapsed`;
  }
  if (expired) render();
  updateStatusLine();
}

setInterval(tick, 1000);

loadSavedLayouts();
connect();
render();
