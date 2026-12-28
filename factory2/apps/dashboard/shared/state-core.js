// Core state object, theme, domain selectors, and model list.
// No imports from the leaf modules (rpc, views, modals, shell) — keeps this
// module acyclic so every other module can import { state } from here.
import {
  STATUS_ICONS, DISPATCHES, GAP_MARKER_THRESHOLD_MS, OUTPUT_ENTRIES_MAX,
  FONT_SIZE_MIN, FONT_SIZE_MAX,
} from './constants.js';
import {
  h, icon, badgeIcon, statusBadge, fmtTime, makeButton, copyToClipboard, downloadBlob,
  focusDescriptor, restoreFocusDescriptor,
} from './dom.js';
import {
  fmtDuration, coolingLeft, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, taskLabel, shortText, lastLines, filterEvents,
  queueSummaryFromModels, displayedRunFrom,
} from './helpers.js';

export { h, icon, badgeIcon, statusBadge, fmtTime, makeButton, copyToClipboard, downloadBlob };
export {
  fmtDuration, coolingLeft, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, taskLabel, shortText, lastLines, filterEvents,
};
export { STATUS_ICONS, DISPATCHES };
export { GAP_MARKER_THRESHOLD_MS, OUTPUT_ENTRIES_MAX };

const app = document.getElementById('app');
let shell = null;
let pendingFocus = null;

function savedFontSize() {
  const value = parseFloat(localStorage.getItem('factory2.fontSize') ?? '');
  return Number.isFinite(value) && value >= FONT_SIZE_MIN && value <= FONT_SIZE_MAX ? value : 1.0;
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
  _routeView: null,
  _sidebarBeforeLane: null,
  _sidebarToggledInLane: false,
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
/* Theme                                                              */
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
/* Domain helpers                                                     */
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
export function listModels() {
  return state.snapshot.models ?? [];
}
export function queueSummary(now = Date.now()) {
  return queueSummaryFromModels(listModels(), now);
}
