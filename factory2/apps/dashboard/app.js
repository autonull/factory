import { GoldenLayout, LayoutConfig } from './vendor/golden-layout.js';

const app = document.getElementById('app');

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
const DISPATCHES = ['continue', 'fresh', 'fork'];
const dispatchLabel = (value) => value === 'continue' ? 'continue session' : value === 'fresh' ? 'fresh (new session)' : 'fork session';
const dispatchOptions = (labels = false) =>
  DISPATCHES.map((value) => h('option', { value }, labels ? dispatchLabel(value) : value));
const taskLabel = (task) => {
  if (task.kind !== 'prompt') return task.path;
  if (task.plan_path && task.prompt === 'continue') return `continue ${task.plan_path}`;
  if (task.plan_path && (task.iteration ?? 1) > 1) return `fresh ${task.plan_path}`;
  return task.prompt;
};

const state = {
  snapshot: { projects: [], tasks: [], runs: [], model: '' },
  events: [],
  filter: { projectId: '', level: '' },
  viewTaskId: null,
  outputRunId: null,
  output: '',
  outputs: new Map(),
  info: null,
  notice: '',
  presets: [],
  draft: { repoPath: '', planPath: '', prompt: '', dispatch: 'continue', presetId: '', model: undefined },
  outputEl: null,
  lastOutputAt: 0,
  ready: false,
  dock: { sidebar: localStorage.getItem('factory2.dock.sidebar') !== '0' },
};

let ws;
let laneDock = null;
let nextId = 1;
const pending = new Map();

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

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}/ws`);
  ws.onopen = () => {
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
      const next = appendOutput(msg.runId, msg.text);
      if (msg.runId === state.outputRunId) {
        state.output = next;
        state.lastOutputAt = Date.now();
        const pre = document.getElementById('output');
        if (pre) {
          const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
          pre.textContent = state.output;
          if (atBottom) pre.scrollTop = pre.scrollHeight;
        }
      }
    } else if (msg.type === 'event') {
      state.events = [msg.event, ...state.events].slice(0, 2000);
      applyFilters();
    } else if ('id' in msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error));
      else entry.resolve(msg.result);
    }
  };
  ws.onclose = () => setTimeout(connect, 1500);
}

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  if (parts[0] === 'p' && parts[1]) return { view: 'lane', projectId: decodeURIComponent(parts[1]) };
  if (parts[0] === 'activity') return { view: 'activity' };
  return { view: 'overview' };
}

const currentProject = (id) => state.snapshot.projects.find((p) => p.id === id);
const tasksOf = (projectId) => state.snapshot.tasks.filter((task) => task.project_id === projectId);
const runsOf = (projectId) => state.snapshot.runs.filter((run) => run.project_id === projectId);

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

function syncOutput(run) {
  const runId = run?.id ?? null;
  const pre = document.getElementById('output');
  if (!runId) {
    state.outputRunId = null;
    state.output = '';
    state.outputEl = pre;
    if (pre) pre.textContent = 'No runs yet.';
    return;
  }
  const freshElement = pre !== state.outputEl;
  state.outputEl = pre;
  if (runId !== state.outputRunId) {
    state.outputRunId = runId;
    state.output = state.outputs.get(runId) ?? '';
    state.lastOutputAt = Date.now();
    if (pre) pre.textContent = state.output || 'Loading…';
    call('run.get', { id: runId }).then((full) => {
      if (state.outputRunId !== runId) return;
      if (full.output && full.output.length >= state.output.length) {
        state.output = full.output;
        state.outputs.set(runId, full.output);
      }
      const target = document.getElementById('output');
      if (target) {
        target.textContent = state.output || (run.status === 'running' ? 'Waiting for output…' : '(no output yet)');
        target.scrollTop = target.scrollHeight;
      }
    }).catch(() => { /* next snapshot retries */ });
    return;
  }
  if (!pre) return;
  pre.textContent = state.output || (run.status === 'running' ? 'Waiting for output…' : '(no output yet)');
  if (run.status === 'running' || freshElement) pre.scrollTop = pre.scrollHeight;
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
    return;
  }
  destroyDock();
  app.replaceChildren(h('div', { class: 'app' }, sidebar(r), h('main', {}, mainView(r))));
  applyFilters();
  updateStatusLine();
}

function updateStatusLine() {
  const el = document.getElementById('output-status');
  if (!el) return;
  const r = parseRoute();
  const run = r.view === 'lane' ? displayedRun(r.projectId) : null;
  if (!run) { el.textContent = ''; return; }
  if (run.status !== 'running') {
    const took = run.ended_at ? ` · took ${Math.round((run.ended_at - run.started_at) / 1000)}s` : '';
    el.textContent = `${run.status}${run.error ? `: ${run.error}` : ''}${took}`;
    return;
  }
  const now = Date.now();
  const age = Math.max(0, Math.round((now - run.started_at) / 1000));
  const idle = state.outputRunId === run.id && state.lastOutputAt
    ? ` · last output ${Math.max(0, Math.round((now - state.lastOutputAt) / 1000))}s ago`
    : '';
  el.textContent = `started ${age}s ago${idle}`;
}

function mainView(r) {
  if (r.view === 'activity') return activityView();
  return overviewView();
}

function registerLaneForm() {
  const input = h('input', {
    placeholder: '/path/to/repo',
    'aria-label': 'Repository path',
    value: state.draft.repoPath,
    on: { input: (event) => { state.draft.repoPath = event.target.value; } },
  });
  return h('form', {
    class: 'row',
    on: { submit: (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      call('project.add', { repoPath: value }).then(() => {
        state.draft.repoPath = '';
        state.notice = '';
      }).catch(fail);
    } },
  }, input, h('button', { type: 'submit' }, 'Register'));
}

function sidebar(r) {
  return h('aside', { class: 'sidebar' },
    h('h1', {}, 'factory2'),
    h('nav', { 'aria-label': 'Navigation' },
      h('a', { class: r.view === 'overview' ? 'active' : '', href: '#/' }, 'Overview'),
      h('a', { class: r.view === 'activity' ? 'active' : '', href: '#/activity' }, 'Activity'),
    ),
    h('div', { class: 'side-group' }, 'Lanes'),
    h('nav', { 'aria-label': 'Lanes' },
      ...state.snapshot.projects.map((project) => h('a', {
        class: r.view === 'lane' && r.projectId === project.id ? 'active' : '',
        href: `#/p/${project.id}`,
        title: project.repo_path,
      }, project.name)),
    ),
    registerLaneForm(),
    state.notice ? h('p', { class: 'error small' }, state.notice) : null,
  );
}

function overviewView() {
  const snap = state.snapshot;
  const cards = snap.projects.map((project) => {
    const tasks = tasksOf(project.id);
    const runs = runsOf(project.id);
    const running = runs.some((x) => x.status === 'running');
    const pending = tasks.filter((t) => t.status === 'pending').length;
    const failed = tasks.filter((t) => t.status === 'failed').length;
    const status = running ? 'running' : pending > 0 ? 'queued' : failed > 0 ? 'failed' : 'idle';
    return h('a', { class: 'lane-card', href: `#/p/${project.id}` },
      h('div', { class: 'spread' },
        h('strong', {}, project.name),
        h('span', { class: `badge ${status}` }, status),
      ),
      h('div', { class: 'row small muted' },
        h('span', {}, `${pending} queued`),
        h('span', {}, `${failed} failed`),
        h('span', {}, `${runs.length} run${runs.length === 1 ? '' : 's'}`),
        project.session_id ? h('span', {}, `session ${project.session_id.slice(0, 10)}…`) : h('span', {}, 'no session'),
      ),
    );
  });
  return h('div', { class: 'stack' },
    h('header', { class: 'spread' },
      h('h2', {}, 'Lanes'),
      h('span', { class: 'muted small' }, `model ${snap.model}`),
    ),
    snap.projects.length === 0
      ? h('p', { class: 'empty' }, 'No lanes yet — register a repository in the sidebar.')
      : h('div', { class: 'lane-cards' }, ...cards),
  );
}

const DOCK_TYPES = ['output', 'enqueue', 'queue', 'advanced', 'events'];
const DOCK_SETTINGS = { showPopoutIcon: false, showMaximiseIcon: false, showCloseIcon: false, reorderEnabled: true };

function defaultDockConfig() {
  return {
    settings: { ...DOCK_SETTINGS },
    header: { popout: false, maximise: false, close: false },
    root: {
      type: 'row',
      content: [
        { type: 'component', componentType: 'output', title: 'Output', isClosable: false, header: { show: false }, size: '70%' },
        {
          type: 'stack',
          size: '30%',
          content: [
            { type: 'component', componentType: 'enqueue', title: 'Enqueue', isClosable: false },
            { type: 'component', componentType: 'queue', title: 'Queue', isClosable: false },
            { type: 'component', componentType: 'advanced', title: 'Advanced', isClosable: false },
            { type: 'component', componentType: 'events', title: 'Events', isClosable: false },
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
    root: { type: 'component', componentType: 'output', title: 'Output', isClosable: false, header: { show: false } },
  };
}

function layoutKey(projectId) {
  return `factory2.dock.layout.${projectId}`;
}

function validDockLayout(config) {
  if (!config || typeof config !== 'object' || !config.root) return false;
  let ok = true;
  const visit = (item) => {
    if (!item || typeof item !== 'object' || !ok) return;
    if (item.componentType !== undefined && !DOCK_TYPES.includes(item.componentType)) ok = false;
    if (Array.isArray(item.content)) item.content.forEach(visit);
  };
  visit(config.root);
  return ok;
}

function readDockLayout(projectId) {
  try {
    const parsed = JSON.parse(localStorage.getItem(layoutKey(projectId)) ?? 'null');
    return validDockLayout(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeDockLayout(projectId, config) {
  try { localStorage.setItem(layoutKey(projectId), JSON.stringify(config)); } catch { /* storage disabled */ }
}

function laneData(projectId) {
  const snap = state.snapshot;
  const project = currentProject(projectId);
  const tasks = tasksOf(projectId);
  const runs = runsOf(projectId);
  const running = runs.some((r) => r.status === 'running');
  const pending = tasks.filter((t) => t.status === 'pending').length;
  const last = tasks.at(-1);
  const status = running ? 'running' : pending > 0 ? 'queued' : last ? last.status : 'idle';
  const retryable = tasks.toReversed().find((t) => t.status === 'failed' || t.status === 'stopped') ?? null;
  return { snap, project, tasks, runs, running, pending, last, status, retryable };
}

function destroyDock() {
  if (!laneDock) return;
  const dock = laneDock;
  laneDock = null;
  clearTimeout(dock.saveTimer);
  dock.observer?.disconnect();
  try { dock.layout.destroy(); } catch { /* already gone */ }
}

function createOutputPane() {
  const statusEl = h('span', { id: 'output-status' });
  const liveEl = h('span', { id: 'output-live' });
  const statsEl = h('span', { class: 'small muted' });
  const outEl = h('pre', { id: 'output', tabindex: 0, 'aria-label': 'Run output' }, 'No runs yet.');
  const stopBtn = h('button', {
    class: 'stop',
    title: 'Stop the active run (Esc)',
    on: { click: () => call('task.stop').catch(fail) },
  }, 'Stop');
  const continueBtn = h('button', {
    title: 'Queue continue-plan for the current plan (C)',
    on: { click: () => continuePlan() },
  }, 'Continue');
  const retryBtn = h('button', {
    title: 'Retry the last failed or stopped task (R)',
    on: { click: () => retryLast() },
  }, 'Retry');
  const el = h('div', { class: 'pane pane-output' },
    h('div', { class: 'spread output-head' },
      h('div', { class: 'row small muted' }, statusEl, liveEl),
      statsEl,
    ),
    outEl,
    h('div', { class: 'row actions' },
      stopBtn,
      continueBtn,
      retryBtn,
      h('span', { class: 'small muted hotkeys' }, 'Esc stop · C continue · R retry · B sidebar · Ctrl+Enter queue'),
    ),
  );
  return {
    el,
    update(projectId, data) {
      const { running, pending, tasks, runs, retryable } = data;
      stopBtn.disabled = !running;
      retryBtn.disabled = !retryable;
      liveEl.textContent = running ? '● live' : '';
      const failed = tasks.filter((t) => t.status === 'failed').length;
      const done = tasks.filter((t) => t.status === 'done').length;
      statsEl.textContent = `${running ? 1 : 0} running · ${pending} queued · ${failed} failed · ${done} done · ${runs.length} runs`;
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
  }, planPath, h('button', { type: 'submit' }, 'Queue plan'));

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
  }, promptText, h('button', { type: 'submit' }, 'Queue prompt'));

  const el = h('div', { class: 'pane pane-side pane-enqueue' },
    h('div', { class: 'side-group' }, 'Session'),
    dispatch,
    h('div', { class: 'side-group' }, 'Plan'),
    chips,
    addPlan,
    h('div', { class: 'side-group' }, 'Preset'),
    presetSelect,
    h('div', { class: 'side-group' }, 'Prompt'),
    addPrompt,
  );
  return {
    el,
    update(projectId) {
      const info = state.info?.projectId === projectId ? state.info : null;
      const todoFiles = info?.todoFiles ?? [];
      chips.replaceChildren(...todoFiles.slice(0, 12).map((file) => h('button', {
        class: 'chip',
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
        h('option', { value: '' }, 'Preset prompt…'),
        ...state.presets.map((preset) => h('option', { value: preset.id }, preset.name)),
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
  const empty = h('p', { class: 'empty' }, 'Nothing queued yet.');
  const el = h('div', { class: 'pane pane-side pane-queue' }, empty, list);
  return {
    el,
    update(projectId, data) {
      const { tasks, snap } = data;
      empty.style.display = tasks.length === 0 ? '' : 'none';
      if (tasks.length === 0) { list.replaceChildren(); return; }
      list.replaceChildren(...tasks.toReversed().map((task) => {
        const taskRuns = snap.runs.filter((r) => r.task_id === task.id);
        const label = taskLabel(task);
        const select = h('select', {
          'aria-label': `Dispatch for ${label}`,
          on: { change: (event) => call('task.setDispatch', { id: task.id, dispatch: event.target.value }).catch(fail) },
        }, ...dispatchOptions());
        select.value = task.dispatch;
        return h('li', { class: `task ${task.status}${task.id === state.viewTaskId ? ' viewed' : ''}` },
          h('button', {
            class: 'task-main',
            on: { click: () => { state.viewTaskId = task.id; render(); } },
          },
            h('span', { class: 'badge' }, task.kind),
            h('strong', { title: label ?? '' }, (label ?? '').slice(0, 120)),
            h('span', { class: `badge ${task.status}` }, task.status),
          ),
          h('span', { class: 'row' },
            h('span', { class: 'muted small' }, `${taskRuns.length} run${taskRuns.length === 1 ? '' : 's'}`),
            h('span', { class: 'small muted' }, 'session'),
            select,
            task.status === 'failed' || task.status === 'stopped' ? h('button', {
              on: { click: () => call('task.retry', { id: task.id }).catch(fail) },
            }, 'Retry') : null,
            task.status !== 'running' ? h('button', {
              on: { click: () => call('task.remove', { id: task.id }).catch(fail) },
            }, 'Remove') : null,
          ),
          task.error ? h('span', { class: 'error small' },
            `${task.error} — ${task.status === 'stopped' ? 'Retry to run it again.' : 'Retry, or set another model in Advanced.'}`) : null,
        );
      }));
    },
  };
}

function createAdvancedPane() {
  const modelInput = h('input', {
    'aria-label': 'Lane model override',
    placeholder: state.snapshot.model,
    value: state.draft.model ?? '',
    on: { input: (event) => { state.draft.model = event.target.value; } },
  });
  const effective = h('span', { class: 'small muted' });
  const limits = h('div', { class: 'small muted limits' });
  const el = h('div', { class: 'pane pane-side pane-advanced' },
    h('div', { class: 'side-group' }, 'Model override'),
    h('div', { class: 'row' },
      modelInput,
      h('button', {
        on: { click: () => {
          if (!laneDock) return;
          call('project.setModel', { id: laneDock.projectId, model: modelInput.value.trim() || null })
            .then(() => { state.draft.model = undefined; render(); }).catch(fail);
        } },
      }, 'Save model'),
    ),
    effective,
    h('div', { class: 'row' },
      h('button', {
        on: { click: () => {
          if (laneDock) call('project.clearSession', { id: laneDock.projectId }).catch(fail);
        } },
      }, 'Clear session'),
    ),
    limits,
  );
  return {
    el,
    update(projectId) {
      const project = currentProject(projectId);
      if (!project) return;
      const snap = state.snapshot;
      if (state.draft.model === undefined && document.activeElement !== modelInput) {
        modelInput.value = project.model ?? '';
      }
      modelInput.placeholder = snap.model;
      effective.textContent = `effective model: ${project.model ?? snap.model}`;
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

function registerDockComponents(dock) {
  const factories = {
    output: createOutputPane,
    enqueue: createEnqueuePane,
    queue: createQueuePane,
    advanced: createAdvancedPane,
    events: createEventsPane,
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
  const { project, running, status, snap, tasks, pending } = data;
  const failed = tasks.filter((t) => t.status === 'failed').length;
  const info = state.info?.projectId === project.id ? state.info : null;
  dock.header.replaceChildren(
    h('div', { class: 'row lane-title' },
      h('h2', {}, project.name),
      h('span', { class: 'small muted path', title: project.repo_path }, project.repo_path),
    ),
    h('div', { class: 'row small muted lane-meta' },
      h('span', { class: `badge ${running ? 'running' : status}` }, status),
      info?.branch ? h('span', { title: 'git branch' }, `⎇ ${info.branch}`) : null,
      project.session_id ? h('span', { title: project.session_id }, `session ${project.session_id.slice(0, 14)}…`) : h('span', {}, 'no session'),
      h('span', { title: 'model for this lane' }, project.model ?? snap.model),
      h('span', {}, `${pending} queued · ${failed} failed`),
      h('button', {
        class: 'side-toggle',
        title: 'Toggle sidebar (B)',
        'aria-pressed': String(state.dock.sidebar),
        on: { click: toggleSidebar },
      }, state.dock.sidebar ? 'Hide sidebar' : 'Show sidebar'),
      state.notice ? h('span', { class: 'error' }, state.notice) : null,
    ),
  );
}

function saveDockLayout(layout) {
  return LayoutConfig.fromResolved(layout.saveLayout());
}

function loadDockLayout(dock, config) {
  dock.components.clear();
  dock.loading = true;
  try {
    dock.layout.loadLayout(config?.resolved ? LayoutConfig.fromResolved(config) : config);
  } finally {
    dock.loading = false;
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
  syncOutput(displayedRun(dock.projectId));
  applyFilters();
  updateStatusLine();
}

function mountLane(projectId) {
  destroyDock();
  const r = parseRoute();
  const sidebarEl = sidebar(r);
  const header = h('header', { class: 'lane-header' });
  const host = h('div', { id: 'lane-dock', class: 'lane-dock' });
  app.replaceChildren(
    h('div', { class: 'app' }, sidebarEl, h('main', { class: 'lane-host' }, h('div', { class: 'lane' }, header, host))),
  );
  const layout = new GoldenLayout(host);
  const dock = {
    projectId,
    header,
    host,
    sidebarEl,
    projectsKey: state.snapshot.projects.map((p) => p.id).join(','),
    layout,
    components: new Map(),
    loading: true,
    saveTimer: null,
    savedSide: readDockLayout(projectId) ?? defaultDockConfig(),
  };
  laneDock = dock;
  dock.observer = new ResizeObserver(() => {
    if (laneDock === dock) dock.layout.updateSizeFromContainer();
  });
  dock.observer.observe(host);
  registerDockComponents(dock);
  layout.on('stateChanged', () => {
    if (dock.loading || !state.dock.sidebar) return;
    clearTimeout(dock.saveTimer);
    dock.saveTimer = setTimeout(() => {
      if (laneDock !== dock || !state.dock.sidebar) return;
      dock.savedSide = saveDockLayout(layout);
      writeDockLayout(dock.projectId, dock.savedSide);
    }, 300);
  });
  loadDockLayout(dock, state.dock.sidebar ? dock.savedSide : outputOnlyDockConfig());
  updateLaneDock();
}

function syncSidebar() {
  const dock = laneDock;
  if (!dock) return;
  const key = state.snapshot.projects.map((p) => p.id).join(',');
  if (key === dock.projectsKey) return;
  dock.projectsKey = key;
  const fresh = sidebar(parseRoute());
  dock.sidebarEl.replaceWith(fresh);
  dock.sidebarEl = fresh;
}

function applySidebarCollapse() {
  const dock = laneDock;
  if (!dock) return;
  if (state.dock.sidebar) {
    loadDockLayout(dock, dock.savedSide);
  } else {
    let current = null;
    try { current = saveDockLayout(dock.layout); } catch { current = null; }
    if (validDockLayout(current) && JSON.stringify(current).includes('"enqueue"')) {
      dock.savedSide = current;
      writeDockLayout(dock.projectId, dock.savedSide);
    }
    loadDockLayout(dock, outputOnlyDockConfig());
  }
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
    ...['info', 'warn', 'error'].map((level) => h('option', { value: level }, level)),
  );
  levelFilter.value = state.filter.level;
  return h('div', { class: 'stack' },
    h('header', { class: 'spread' },
      h('h2', {}, 'Activity'),
      h('span', { class: 'muted small' }, `${state.events.length} events`),
    ),
    h('div', { class: 'row' }, projectFilter, levelFilter),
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
      h('span', { class: `badge ${entry.level}` }, entry.level),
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
  state.output = '';
  state.notice = '';
  destroyDock();
  render();
});

window.addEventListener('keydown', (event) => {
  const r = parseRoute();
  if (r.view !== 'lane') return;
  const active = document.activeElement;
  const tag = active?.tagName ?? '';
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    const form = active?.closest?.('form.add-row');
    if (form) {
      event.preventDefault();
      if (form.requestSubmit) form.requestSubmit();
      else form.querySelector('button[type="submit"]')?.click();
    }
    return;
  }
  if (event.key === 'Escape') {
    if (laneData(r.projectId).running) {
      event.preventDefault();
      call('task.stop').catch(fail);
    }
    return;
  }
  if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'b' || event.key === 'B') { event.preventDefault(); toggleSidebar(); }
  else if (event.key === 'r' || event.key === 'R') { event.preventDefault(); retryLast(); }
  else if (event.key === 'c' || event.key === 'C') { event.preventDefault(); continuePlan(); }
});

setInterval(updateStatusLine, 1000);

connect();
render();
