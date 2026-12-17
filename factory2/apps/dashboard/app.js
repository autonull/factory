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

const state = {
  snapshot: { projects: [], tasks: [], runs: [], model: '' },
  events: [],
  filter: { projectId: '', level: '' },
  viewTaskId: null,
  outputRunId: null,
  output: '',
  info: null,
  notice: '',
  presets: [],
  draft: { planPath: '', prompt: '', dispatch: 'continue', presetId: '', model: undefined },
  lastOutputAt: 0,
};

let ws;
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
      render();
    } else if (msg.type === 'output') {
      if (msg.runId === state.outputRunId) {
        state.output += msg.text;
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

function displayedRun(projectId) {
  const projectRuns = state.snapshot.runs.filter((r) => r.project_id === projectId);
  if (state.viewTaskId) {
    const picked = projectRuns.find((r) => r.task_id === state.viewTaskId);
    if (picked) return picked;
  }
  return projectRuns.find((r) => r.status === 'running') ?? projectRuns[0] ?? null;
}

function syncOutput(run) {
  const runId = run?.id ?? null;
  const pre = document.getElementById('output');
  if (!runId) {
    state.outputRunId = null;
    state.output = '';
    if (pre) pre.textContent = 'No runs yet.';
    return;
  }
  if (runId !== state.outputRunId) {
    state.outputRunId = runId;
    state.output = '';
    state.lastOutputAt = Date.now();
    if (pre) pre.textContent = 'Loading…';
    call('run.get', { id: runId }).then((full) => {
      if (state.outputRunId !== runId) return;
      state.output = full.output;
      const target = document.getElementById('output');
      if (target) { target.textContent = full.output || '(no output yet)'; target.scrollTop = target.scrollHeight; }
    }).catch(() => { /* next snapshot retries */ });
    return;
  }
  if (!pre) return;
  pre.textContent = state.output || (run.status === 'running' ? 'Waiting for output…' : '(no output yet)');
  if (run.status === 'running') pre.scrollTop = pre.scrollHeight;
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
  if (r.view === 'lane' && !currentProject(r.projectId)) { location.hash = '#/'; return; }
  if (r.view === 'lane') ensureInfo(r.projectId);
  app.replaceChildren(h('div', { class: 'app' }, sidebar(r), h('main', {}, mainView(r))));
  syncOutput(r.view === 'lane' ? displayedRun(r.projectId) : null);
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
  if (r.view === 'lane') return laneView(r.projectId);
  if (r.view === 'activity') return activityView();
  return overviewView();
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
    (() => {
      const input = h('input', {
        placeholder: '/path/to/repo',
        'aria-label': 'Repository path',
        value: state.draft.repoPath ?? '',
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
    })(),
    state.notice ? h('p', { class: 'error small' }, state.notice) : null,
  );
}

function overviewView() {
  const snap = state.snapshot;
  const cards = snap.projects.map((project) => {
    const tasks = snap.tasks.filter((t) => t.project_id === project.id);
    const runs = snap.runs.filter((x) => x.project_id === project.id);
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

function laneView(projectId) {
  const project = currentProject(projectId);
  const info = state.info?.projectId === projectId ? state.info : null;
  const todoFiles = info?.todoFiles ?? [];
  const snap = state.snapshot;
  const tasks = snap.tasks.filter((t) => t.project_id === projectId);
  const running = snap.runs.some((r) => r.project_id === projectId && r.status === 'running');

  const dispatch = h('select', {
    'aria-label': 'Session dispatch',
    on: { change: (event) => { state.draft.dispatch = event.target.value; } },
  }, ...['continue', 'fresh', 'fork'].map((value) =>
    h('option', { value }, value === 'continue' ? 'continue session' : value === 'fresh' ? 'fresh (new session)' : 'fork session')));
  dispatch.value = state.draft.dispatch;

  const planPath = h('input', {
    'aria-label': 'Plan file path',
    placeholder: 'TODO12.md',
    value: state.draft.planPath,
    on: { input: (event) => { state.draft.planPath = event.target.value; } },
  });
  const addPlan = h('form', {
    class: 'add-row',
    on: { submit: (event) => {
      event.preventDefault();
      const path = planPath.value.trim();
      if (!path) return;
      call('task.add', { projectId, path, dispatch: dispatch.value }).then(() => {
        state.draft.planPath = '';
        state.notice = '';
      }).catch(fail);
    } },
  }, planPath, h('button', { type: 'submit' }, 'Queue plan'));

  const promptText = h('textarea', {
    'aria-label': 'Prompt',
    placeholder: 'Ask the model to do something…',
    rows: 2,
    value: state.draft.prompt,
    on: { input: (event) => { state.draft.prompt = event.target.value; } },
  });
  const presetSelect = h('select', {
    'aria-label': 'Prompt preset',
    on: { change: (event) => {
      const preset = state.presets.find((item) => item.id === event.target.value);
      state.draft.presetId = preset?.id ?? '';
      if (preset) {
        const plan = state.draft.planPath.trim() || 'TODO.md';
        state.draft.prompt = preset.template.replaceAll('{{plan}}', plan);
      }
      render();
    } },
  }, h('option', { value: '' }, 'Preset prompt…'),
    ...state.presets.map((preset) => h('option', { value: preset.id }, preset.name)));
  presetSelect.value = state.draft.presetId;
  const addPrompt = h('form', {
    class: 'add-row',
    on: { submit: (event) => {
      event.preventDefault();
      const prompt = promptText.value.trim();
      if (!prompt) return;
      call('task.addPrompt', { projectId, prompt, dispatch: dispatch.value }).then(() => {
        state.draft.prompt = '';
        state.draft.presetId = '';
        state.notice = '';
      }).catch(fail);
    } },
  }, presetSelect, promptText, h('button', { type: 'submit' }, 'Queue prompt'));

  const taskRows = tasks.toReversed().map((task) => {
    const taskRuns = snap.runs.filter((r) => r.task_id === task.id);
    const label = task.kind === 'prompt' ? task.prompt : task.path;
    const select = h('select', {
      'aria-label': `Dispatch for ${label}`,
      on: { change: (event) => call('task.setDispatch', { id: task.id, dispatch: event.target.value }).catch(fail) },
    }, ...['continue', 'fresh', 'fork'].map((value) => h('option', { value }, value)));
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
  });

  const modelInput = h('input', {
    'aria-label': 'Lane model override',
    placeholder: snap.model,
    value: state.draft.model ?? project.model ?? '',
    on: { input: (event) => { state.draft.model = event.target.value; } },
  });

  return h('div', { class: 'stack' },
    h('header', { class: 'spread' },
      h('div', { class: 'row' },
        h('h2', {}, project.name),
        h('span', { class: 'small muted' }, project.repo_path),
      ),
      h('div', { class: 'row small muted' },
        running ? h('span', { class: 'badge running' }, 'running') : null,
        running ? h('button', {
          class: 'stop',
          on: { click: () => call('task.stop').catch(fail) },
        }, 'Stop') : null,
        info?.branch ? h('span', { title: 'git branch' }, `⎇ ${info.branch}`) : null,
        project.session_id
          ? h('span', { title: project.session_id }, `session ${project.session_id.slice(0, 14)}…`)
          : h('span', {}, 'no session'),
        h('span', { title: 'model for this lane' }, project.model ?? snap.model),
      ),
    ),
    h('div', { class: 'row toolbar' },
      h('label', { class: 'row small muted' }, 'Session', dispatch),
      todoFiles.length > 0
        ? h('div', { class: 'row small' },
          ...todoFiles.slice(0, 12).map((file) => h('button', {
            class: 'chip',
            on: { click: () => {
              state.draft.planPath = file;
              const preset = state.presets.find((item) => item.id === state.draft.presetId);
              if (preset?.needsPlan) state.draft.prompt = preset.template.replaceAll('{{plan}}', file);
              render();
            } },
          }, file)))
        : null,
    ),
    addPlan,
    addPrompt,
    h('h3', { class: 'summary-title' }, `Queue (${tasks.length})`),
    tasks.length === 0
      ? h('p', { class: 'empty' }, 'Nothing queued yet.')
      : h('ul', { class: 'tasks', 'aria-label': 'Tasks' }, ...taskRows),
    h('section', { class: 'output-panel' },
      h('div', { class: 'spread' },
        h('span', { class: 'muted small' }, 'Output'),
        h('div', { class: 'row small muted' },
          h('span', { id: 'output-status' }),
          h('span', { id: 'output-live' }, running ? '● live' : ''),
        ),
      ),
      h('pre', { id: 'output', tabindex: 0, 'aria-label': 'Run output' }, 'No runs yet.'),
    ),
    h('details', { class: 'advanced' },
      h('summary', {}, 'Advanced'),
      h('div', { class: 'row' },
        modelInput,
        h('button', {
          on: { click: () => call('project.setModel', { id: projectId, model: modelInput.value.trim() || null })
            .then(() => { state.draft.model = undefined; render(); }).catch(fail) },
        }, 'Save model'),
      ),
      h('div', { class: 'row small muted' },
        h('span', {}, `effective model: ${project.model ?? snap.model}`),
        h('button', {
          on: { click: () => call('project.clearSession', { id: projectId }).catch(fail) },
        }, 'Clear session'),
      ),
      snap.limits
        ? h('div', { class: 'small muted' },
          `timeouts: first output ${Math.round(snap.limits.firstOutputMs / 1000)}s · stall ${Math.round(snap.limits.stallMs / 1000)}s · total ${Math.round(snap.limits.totalMs / 1000)}s`)
        : null,
      h('h3', { class: 'summary-title' }, 'Raw events'),
      h('ul', { class: 'events', id: 'lane-events' }),
    ),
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
  const projectName = (id) => state.snapshot.projects.find((x) => x.id === id)?.name ?? id;
  const shown = state.events.filter((entry) =>
    (!state.filter.projectId || entry.project_id === state.filter.projectId)
    && (!state.filter.level || entry.level === state.filter.level));
  const lists = [document.getElementById('lane-events'), document.getElementById('all-events')].filter(Boolean);
  for (const list of lists) {
    list.replaceChildren(...shown.slice(0, 300).map((entry) => h('li', { class: `event ${entry.level}` },
      h('span', { class: 'muted small' }, fmtTime(entry.ts)),
      h('span', { class: `badge ${entry.level}` }, entry.level),
      h('span', { class: 'small' }, entry.type),
      entry.project_id ? h('span', { class: 'small muted' }, projectName(entry.project_id)) : null,
      entry.payload
        ? h('span', { class: 'small muted event-payload' }, JSON.stringify(entry.payload).slice(0, 140))
        : null,
    )));
  }
  const live = document.getElementById('output-live');
  if (live) {
    const r = parseRoute();
    const running = r.view === 'lane' && state.snapshot.runs.some((x) => x.project_id === r.projectId && x.status === 'running');
    live.textContent = running ? '● live' : '';
  }
}

window.addEventListener('hashchange', () => {
  state.viewTaskId = null;
  state.outputRunId = null;
  state.output = '';
  state.notice = '';
  render();
});

setInterval(updateStatusLine, 1000);

connect();
render();
