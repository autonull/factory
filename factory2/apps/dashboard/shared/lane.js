import { h, icon, statusBadge } from './dom.js';
import { fmtDuration } from './helpers.js';
import {
  state, laneData, displayedRun, ensureInfo, modelSelect, modelHintNode,
  planContextOf, planContextNode,
} from './state.js';
import { createOutputPane } from '../panes/output.js';
import { createEnqueuePane } from '../panes/enqueue.js';
import { createQueuePane } from '../panes/queue.js';
import { createPlanPane } from '../panes/plan.js';
import { createAdvancedPane } from '../panes/advanced.js';
import { createEventsPane } from '../panes/events.js';

// Lane panels (Tasks/Plan/Settings/Log) live in on-demand sheets over the
// output stream, never in a permanent column: the stream stays full-width
// and watchable, and a sheet docks to the right only while it is open.
const PANELS = [
  { id: 'tasks', label: 'Tasks', icon: '📋', make: createQueuePane, key: 'T', hint: 'queue, retry, reorder' },
  { id: 'plan', label: 'Plan', icon: '📄', make: createPlanPane, key: 'P', hint: 'edit the plan file', wide: true },
  { id: 'settings', label: 'Settings', icon: '⚙️', make: createAdvancedPane, key: 'S', hint: 'model, session, limits' },
  { id: 'log', label: 'Log', icon: '📜', make: createEventsPane, key: 'L', hint: 'lane events' },
];

/** Esc closes, backdrop click closes, Tab stays trapped inside the dialog. */
function attachOverlayKeys(overlay, dialog, onClose) {
  overlay.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) onClose();
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}

export function createLaneController(projectId) {
  let activeProjectId = projectId;
  const panes = new Map();
  const sheets = new Map(); // panelId -> { overlay, dialog, closeBtn }
  const panelButtons = new Map(); // panelId -> header button (rebuilt per header render)
  const panelCounts = new Map();

  const header = h('header', { class: 'lane-header' });
  const outputPane = createOutputPane();
  outputPane.el.classList.add('pane-output');

  // Add task lives in a modal so composing never pushes the live output aside.
  let addOpener = null;
  let addOpen = false;
  const enqueuePane = createEnqueuePane({ onQueued: () => closeAddTask() });
  const addCloseBtn = h('button', {
    class: 'add-task-close',
    type: 'button',
    title: 'Close (Esc)',
    'aria-label': 'Close add task dialog',
    on: { click: () => closeAddTask() },
  }, icon('✕'));
  const addDialog = h('div', {
    class: 'add-task-dialog',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'add-task-title',
  },
    h('div', { class: 'spread add-task-head' },
      h('h2', { id: 'add-task-title' }, icon('➕'), ' Add task'),
      addCloseBtn,
    ),
    h('div', { class: 'add-task-body' }, enqueuePane.el),
  );
  const addOverlay = h('div', { class: 'add-task-overlay', hidden: true }, addDialog);
  attachOverlayKeys(addOverlay, addDialog, () => closeAddTask());

  function openAddTask(opener = null, { planPath = null } = {}) {
    const active = document.activeElement;
    addOpener = opener ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    enqueuePane.update(activeProjectId, laneData(activeProjectId));
    addOverlay.hidden = false;
    addOpen = true;
    if (planPath) enqueuePane.loadFromPlan?.(planPath);
    else enqueuePane.focus?.();
    return true;
  }

  function closeAddTask() {
    if (!addOpen) return;
    addOpen = false;
    addOverlay.hidden = true;
    const target = addOpener;
    addOpener = null;
    if (target?.isConnected) target.focus?.({ preventScroll: true });
    else el.querySelector('.lane-add-btn')?.focus?.({ preventScroll: true });
  }

  function isAddOpen() { return addOpen; }

  // Sheets: one overlay per panel, only one visible at a time.
  let openPanelId = null;
  let panelOpener = null;
  const sheetOverlays = [];

  for (const def of PANELS) {
    const pane = def.make();
    pane.el.classList.add(`pane-${def.id}`);
    panes.set(def.id, pane);

    const titleId = `lane-sheet-title-${def.id}`;
    const closeBtn = h('button', {
      class: 'lane-sheet-close',
      type: 'button',
      title: 'Close panel (Esc)',
      'aria-label': `Close ${def.label} panel`,
      on: { click: () => closePanel() },
    }, icon('✕'));
    const dialog = h('div', {
      class: `lane-sheet-dialog${def.wide ? ' wide' : ''}`,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      tabIndex: -1,
    },
      h('div', { class: 'spread lane-sheet-head' },
        h('h2', { id: titleId }, icon(def.icon), ` ${def.label} `,
          h('span', { class: 'small muted lane-sheet-hint' }, def.hint)),
        h('span', { class: 'lane-sheet-head-actions' },
          h('kbd', { class: 'key' }, def.key),
          closeBtn),
      ),
      h('div', { class: 'tab-panel lane-sheet-body' }, pane.el),
    );
    const overlay = h('div', { class: 'lane-sheet-overlay', hidden: true }, dialog);
    attachOverlayKeys(overlay, dialog, () => closePanel());
    sheets.set(def.id, { overlay, dialog, closeBtn });
    sheetOverlays.push(overlay);
  }

  const body = h('div', { class: 'lane-body' }, outputPane.el);
  const el = h('div', { class: 'lane' }, header, body, addOverlay, ...sheetOverlays);

  function updatePanelButtons() {
    for (const def of PANELS) {
      const btn = panelButtons.get(def.id);
      if (!btn) continue;
      const open = openPanelId === def.id;
      btn.classList.toggle('active', open);
      btn.setAttribute('aria-expanded', String(open));
    }
  }

  function openPanel(panelId, opener = null, { focusPane = false } = {}) {
    if (!PANELS.some((def) => def.id === panelId)) return false;
    state.laneTab = panelId;
    localStorage.setItem('factory2.laneTab', panelId);
    const active = document.activeElement;
    panelOpener = opener ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    for (const def of PANELS) {
      sheets.get(def.id).overlay.hidden = def.id !== panelId;
    }
    openPanelId = panelId;
    const data = laneData(activeProjectId);
    panes.get(panelId)?.update?.(activeProjectId, data);
    updatePanelButtons();
    updatePanelCounts(data);
    const sheet = sheets.get(panelId);
    if (focusPane || panelId === 'tasks' || panelId === 'log' || panelId === 'plan') {
      // Tasks/Log/Plan land on their primary control; Settings starts on the
      // dialog so the first Tab does not jump straight to the danger zone.
      if (panelId === 'settings' && !focusPane) sheet.dialog.focus?.({ preventScroll: true });
      else panes.get(panelId)?.focus?.();
    } else {
      sheet.dialog.focus?.({ preventScroll: true });
    }
    return true;
  }

  function closePanel() {
    if (!openPanelId) return;
    const closedId = openPanelId;
    openPanelId = null;
    for (const def of PANELS) sheets.get(def.id).overlay.hidden = true;
    updatePanelButtons();
    const target = panelOpener;
    panelOpener = null;
    if (target?.isConnected) target.focus?.({ preventScroll: true });
    else el.querySelector(`.lane-panel-btn[data-panel="${closedId}"]`)?.focus?.({ preventScroll: true });
  }

  function isPanelOpen() { return openPanelId !== null; }

  // Compat API used by hotkeys/palette/panes: setTab opens the sheet,
  // focusTab opens it and focuses the pane's primary control.
  function setTab(panelId) {
    if (panelId === 'add') { openAddTask(); return; }
    openPanel(panelId);
  }

  function focusTab(panelId) {
    if (panelId === 'add') return openAddTask();
    return openPanel(panelId, null, { focusPane: true });
  }

  function updatePanelCounts(data) {
    const todoCount = state.info?.projectId === activeProjectId ? (state.info.todoFiles?.length ?? 0) : 0;
    const logCount = state.events.filter((entry) => entry.project_id === activeProjectId).length;
    const attention = data.counts.failed + data.counts.stopped;
    for (const def of PANELS) {
      let count = 0;
      if (def.id === 'tasks') count = data.tasks.length;
      else if (def.id === 'plan') count = todoCount;
      else if (def.id === 'log') count = logCount;
      const countEl = panelCounts.get(def.id);
      if (countEl) countEl.textContent = count > 0 ? String(count) : '';
      const btn = panelButtons.get(def.id);
      if (btn) btn.classList.toggle('has-alert', def.id === 'tasks' && attention > 0);
    }
  }

  function panelButton(def) {
    const countEl = h('span', { class: 'tab-count', 'aria-hidden': 'true' });
    panelCounts.set(def.id, countEl);
    const btn = h('button', {
      class: 'lane-panel-btn',
      type: 'button',
      'data-panel': def.id,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      title: `${def.label} (${def.key}) — ${def.hint}`,
      on: { click: (event) => (openPanelId === def.id ? closePanel() : openPanel(def.id, event.currentTarget)) },
    }, icon(def.icon), h('span', { class: 'tab-label' }, def.label), countEl, h('kbd', { class: 'key' }, def.key));
    panelButtons.set(def.id, btn);
    return btn;
  }

  function countPill(kind, label, panelId) {
    return h('button', {
      class: `chip lane-count-pill lane-count-${kind}`,
      type: 'button',
      title: `Open ${label} in Tasks (T)`,
      on: { click: (event) => openPanel(panelId, event.currentTarget) },
    }, label);
  }

  function updateHeader(data) {
    const project = data.project;
    if (!project) {
      header.replaceChildren(
        h('div', { class: 'lane-header-top' },
          h('a', { class: 'lane-back', href: '#/' }, icon('⬅️'), h('span', { class: 'lane-back-label' }, 'Overview')),
          h('div', { class: 'lane-heading' }, h('h2', {}, icon('📁'), ' Lane not found')),
        ),
        h('p', { class: 'muted small' }, `No lane exists for project "${activeProjectId}".`),
      );
      panelButtons.clear();
      return;
    }
    const info = state.info?.projectId === activeProjectId ? state.info : null;
    const plan = planContextOf(activeProjectId);
    const run = displayedRun(activeProjectId);
    const stallMs = state.snapshot.limits?.stallMs ?? 0;
    const lastActivity = run ? state.runActivity.get(run.id) ?? run.started_at ?? 0 : 0;
    const idleMs = data.running && run ? Date.now() - lastActivity : 0;
    const stalled = Boolean(data.running && run && stallMs > 0 && idleMs >= stallMs * 0.8);
    const sessionId = project.session_id ?? run?.session_id ?? null;
    panelButtons.clear();
    header.replaceChildren(
      h('div', { class: 'lane-header-top' },
        h('a', { class: 'lane-back', href: '#/', title: 'Back to Overview' }, icon('⬅️'), h('span', { class: 'lane-back-label' }, 'Overview')),
        h('div', { class: 'lane-heading' },
          h('h2', {}, icon('📁'), ' ', project.name ?? project.id),
          h('span', { class: 'path', title: project.repo_path ?? '' }, project.repo_path ?? ''),
        ),
        h('div', { class: 'lane-header-actions' },
          h('button', {
            class: 'primary lane-add-btn',
            type: 'button',
            title: 'Add task (A)',
            on: { click: (event) => openAddTask(event.currentTarget) },
          }, icon('➕'), ' Add task ', h('kbd', { class: 'key key-add' }, 'A')),
          h('span', { class: 'lane-header-status' }, statusBadge(data.status)),
        ),
      ),
      h('div', { class: 'lane-header-meta' },
        h('span', { class: 'lane-state' },
          info?.branch ? h('span', { class: 'small muted', title: 'git branch' }, icon('🌿'), ` ${info.branch}`) : null,
          sessionId
            ? h('span', { class: 'small muted', title: sessionId }, icon('🔗'), ` session ${String(sessionId).slice(0, 14)}…`)
            : h('span', { class: 'small muted' }, icon('⚪'), ' no session'),
          planContextNode(plan),
        ),
        h('label', { class: 'row model-picker' },
          h('span', { class: 'small muted' }, icon('🧠'), ' Model'),
          modelSelect(project),
        ),
        h('span', { class: 'small muted model-hint' }, ...modelHintNode(project)),
        data.counts.queued
          ? countPill('queued', `⏳ ${data.counts.queued} queued`, 'tasks')
          : null,
        data.counts.failed
          ? countPill('failed', `❌ ${data.counts.failed} failed`, 'tasks')
          : null,
        data.counts.stopped
          ? countPill('stopped', `⏹️ ${data.counts.stopped} stopped`, 'tasks')
          : null,
        data.running && run && stallMs > 0
          ? h('span', {
            class: 'small warn stalled',
            'data-stall-last': lastActivity,
            'data-stall-ms': stallMs,
            hidden: !stalled,
            title: `No output for ${fmtDuration(idleMs)}; stall timeout ${fmtDuration(stallMs)}`,
          }, `⚠️ stalled (${fmtDuration(idleMs)})`)
          : null,
      ),
      h('nav', { class: 'lane-panels', 'aria-label': 'Lane panels' },
        ...PANELS.map((def) => panelButton(def)),
        h('span', { class: 'small muted lane-panels-note' }, 'panels open over the output · Esc closes'),
      ),
    );
    updatePanelButtons();
  }

  function update() {
    ensureInfo(activeProjectId);
    const data = laneData(activeProjectId);
    if (state.viewTaskId && !data.tasks.some((task) => task.id === state.viewTaskId)) {
      state.viewTaskId = null;
    }
    outputPane.update(activeProjectId, data);
    enqueuePane.update(activeProjectId, data);
    // Side panes only render while their sheet is open; opening one updates
    // it on demand, so hidden panes never steal scroll or focus.
    if (openPanelId) panes.get(openPanelId)?.update?.(activeProjectId, data);
    updateHeader(data);
    updatePanelCounts(data);
  }

  function refreshHeader() {
    const data = laneData(activeProjectId);
    updateHeader(data);
    updatePanelCounts(data);
  }

  function refreshEvents() {
    if (openPanelId === 'log') panes.get('log')?.refresh?.();
    updatePanelCounts(laneData(activeProjectId));
  }

  function tick() {
    const data = laneData(activeProjectId);
    outputPane.tick?.(activeProjectId, data);
    if (openPanelId === 'tasks') panes.get('tasks')?.tick?.(activeProjectId, data);
  }

  function notifyOutput(runId) {
    for (const pane of panes.values()) pane.onOutput?.(runId);
  }

  function notifyContext(runId) {
    for (const pane of panes.values()) pane.onContext?.(runId);
  }

  function setContext(tokens, windowSize, source) {
    outputPane.setContext?.(tokens, windowSize, source);
  }

  function destroy() {
    enqueuePane.destroy?.();
    for (const pane of panes.values()) pane.destroy?.();
  }

  return {
    el,
    get projectId() { return activeProjectId; },
    get tab() { return state.laneTab; },
    get panel() { return openPanelId; },
    panes,
    enqueuePane,
    outputPane,
    update,
    setTab,
    focusTab,
    openPanel,
    closePanel,
    isPanelOpen,
    openAddTask,
    closeAddTask,
    isAddOpen,
    refreshHeader,
    refreshEvents,
    tick,
    notifyOutput,
    notifyContext,
    setContext,
    renderOutput: () => outputPane.render?.(),
    destroy,
  };
}

export function destroyLaneController() {
  const lane = state.lane;
  if (!lane) return;
  lane.destroy?.();
  lane.el?.remove?.();
  state.lane = null;
}
