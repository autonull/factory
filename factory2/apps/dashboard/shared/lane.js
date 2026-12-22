import { h, icon, statusBadge } from './dom.js';
import { fmtDuration, contextPercent } from './helpers.js';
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

const TABS = [
  { id: 'tasks', label: 'Tasks', icon: '📋', make: createQueuePane, key: 'T' },
  { id: 'plan', label: 'Plan', icon: '📄', make: createPlanPane, key: 'P' },
  { id: 'settings', label: 'Settings', icon: '⚙️', make: createAdvancedPane, key: 'S' },
  { id: 'log', label: 'Log', icon: '📜', make: createEventsPane, key: 'L' },
];

export function createLaneController(projectId) {
  let activeProjectId = projectId;
  const panes = new Map();
  const tabButtons = new Map();
  const tabCounts = new Map();
  const panels = new Map();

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
  const addOverlay = h('div', {
    class: 'add-task-overlay',
    hidden: true,
    on: {
      click: (event) => { if (event.target === event.currentTarget) closeAddTask(); },
      keydown: (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeAddTask();
          return;
        }
        if (event.key !== 'Tab') return;
        const focusables = [...addDialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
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
      },
    },
  }, addDialog);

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

  const tablist = h('div', { class: 'lane-tabs', role: 'tablist', 'aria-label': 'Lane panels' });
  const tabPanels = h('div', { class: 'tab-panels' });

  for (const def of TABS) {
    const pane = def.make();
    pane.el.classList.add(`pane-${def.id}`);
    panes.set(def.id, pane);

    const tabId = `lane-tab-${def.id}`;
    const panelId = `lane-panel-${def.id}`;
    const countEl = h('span', { class: 'tab-count', 'aria-hidden': 'true' });
    tabCounts.set(def.id, countEl);
    const tab = h('button', {
      class: 'lane-tab',
      type: 'button',
      role: 'tab',
      id: tabId,
      'aria-controls': panelId,
      'aria-selected': 'false',
      tabIndex: -1,
      title: `${def.label} (${def.key})`,
      on: {
        click: () => setTab(def.id),
        keydown: (event) => onTabKeydown(event, def.id),
      },
    }, icon(def.icon), h('span', { class: 'tab-label' }, def.label), countEl);
    tabButtons.set(def.id, tab);
    tablist.appendChild(tab);

    const panel = h('div', {
      class: 'tab-panel',
      role: 'tabpanel',
      id: panelId,
      'aria-labelledby': tabId,
      tabIndex: 0,
      hidden: true,
    }, pane.el);
    panels.set(def.id, panel);
    tabPanels.appendChild(panel);
  }

  const side = h('section', { class: 'lane-side', 'aria-label': 'Lane controls' }, tablist, tabPanels);
  const body = h('div', { class: 'lane-body' }, outputPane.el, side);
  const el = h('div', { class: 'lane' }, header, body, addOverlay);

  function applyTab() {
    const valid = TABS.some((def) => def.id === state.laneTab);
    if (!valid) state.laneTab = 'tasks';
    for (const def of TABS) {
      const active = def.id === state.laneTab;
      const tab = tabButtons.get(def.id);
      const panel = panels.get(def.id);
      if (tab) {
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
      }
      if (panel) panel.hidden = !active;
    }
  }

  function setTab(tabId) {
    if (tabId === 'add') { openAddTask(); return; }
    if (!TABS.some((def) => def.id === tabId)) return;
    state.laneTab = tabId;
    localStorage.setItem('factory2.laneTab', tabId);
    applyTab();
    const data = laneData(activeProjectId);
    panes.get(tabId)?.update?.(activeProjectId, data);
  }

  function focusTab(tabId) {
    if (tabId === 'add') return openAddTask();
    if (!TABS.some((def) => def.id === tabId)) return false;
    setTab(tabId);
    panes.get(tabId)?.focus?.();
    return true;
  }

  function focusTabButton(tabId) {
    tabButtons.get(tabId)?.focus?.();
  }

  function onTabKeydown(event, tabId) {
    const index = TABS.findIndex((def) => def.id === tabId);
    let nextIndex = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TABS[nextIndex].id;
    setTab(nextTab);
    focusTabButton(nextTab);
  }

  function updateTabs(data) {
    const todoCount = state.info?.projectId === activeProjectId ? (state.info.todoFiles?.length ?? 0) : 0;
    const logCount = state.events.filter((entry) => entry.project_id === activeProjectId).length;
    for (const def of TABS) {
      let count = 0;
      if (def.id === 'tasks') count = data.tasks.length;
      else if (def.id === 'plan') count = todoCount;
      else if (def.id === 'log') count = logCount;
      const el = tabCounts.get(def.id);
      if (el) el.textContent = count > 0 ? String(count) : '';
    }
  }

  function updateHeader(data) {
    const project = data.project;
    if (!project) {
      header.replaceChildren(
        h('div', { class: 'lane-header-top' },
          h('a', { class: 'lane-back', href: '#/' }, icon('⬅️'), ' Overview'),
          h('div', { class: 'lane-heading' }, h('h2', {}, icon('📁'), ' Lane not found')),
        ),
        h('p', { class: 'muted small' }, `No lane exists for project "${activeProjectId}".`),
      );
      return;
    }
    const info = state.info?.projectId === activeProjectId ? state.info : null;
    const plan = planContextOf(activeProjectId);
    const run = displayedRun(activeProjectId);
    const outputMeta = run ? state.outputMeta.get(run.id) ?? {} : {};
    const pct = contextPercent(run?.context_tokens, run?.context_window);
    const stallMs = state.snapshot.limits?.stallMs ?? 0;
    const lastActivity = run ? state.runActivity.get(run.id) ?? run.started_at ?? 0 : 0;
    const idleMs = data.running && run ? Date.now() - lastActivity : 0;
    const stalled = Boolean(data.running && run && stallMs > 0 && idleMs >= stallMs * 0.8);
    const sessionId = project.session_id ?? run?.session_id ?? null;
    header.replaceChildren(
      h('div', { class: 'lane-header-top' },
        h('a', { class: 'lane-back', href: '#/', title: 'Back to Overview' }, icon('⬅️'), ' Overview'),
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
        (() => {
          const { enabled, ready } = (() => {
            const m = state.snapshot.models ?? [];
            const enabled = m.filter((model) => model.enabled);
            const now = Date.now();
            const ready = enabled.filter((model) => {
              if (model.cooldown_until && model.cooldown_until > now) return false;
              return true;
            });
            return { enabled, ready };
          })();
          if (enabled.length < 2) {
            return h('span', { class: 'small muted model-hint warn' },
              icon('⚠️'), ` ${enabled.length} enabled model${enabled.length === 1 ? '' : 's'} — provider failure stalls on the same model. Add a fallback.`);
          }
          return null;
        })(),
        h('span', { class: 'lane-counts small muted' },
          icon('⏳'), ` ${data.counts.queued} queued · `,
          icon('✅'), ` ${data.counts.done} done · `,
          icon('❌'), ` ${data.counts.failed} failed · `,
          icon('⏹️'), ` ${data.counts.stopped} stopped`,
        ),
        pct !== null
          ? h('span', { class: 'small muted context-info' }, icon('🧠'), ` ${pct}% context`)
          : null,
        data.running && outputMeta.lastTool
          ? h('span', { class: 'small muted tool-info' }, icon('🔧'), ` ${outputMeta.lastTool}`)
          : null,
        data.running && outputMeta.currentFile
          ? h('span', { class: 'small muted file-info', title: outputMeta.currentFile }, icon('📄'), ` ${outputMeta.currentFile.length > 40 ? `${outputMeta.currentFile.slice(0, 39)}…` : outputMeta.currentFile}`)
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
    );
  }

  function update() {
    ensureInfo(activeProjectId);
    const data = laneData(activeProjectId);
    if (state.viewTaskId && !data.tasks.some((task) => task.id === state.viewTaskId)) {
      state.viewTaskId = null;
    }
    outputPane.update(activeProjectId, data);
    enqueuePane.update(activeProjectId, data);
    for (const def of TABS) {
      panes.get(def.id)?.update?.(activeProjectId, data);
    }
    updateHeader(data);
    updateTabs(data);
    applyTab();
  }

  function refreshHeader() {
    const data = laneData(activeProjectId);
    updateHeader(data);
    updateTabs(data);
  }

  function refreshEvents() {
    panes.get('log')?.refresh?.();
    updateTabs(laneData(activeProjectId));
  }

  function tick() {
    const data = laneData(activeProjectId);
    outputPane.tick?.(activeProjectId, data);
    panes.get('tasks')?.tick?.(activeProjectId, data);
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

  applyTab();

  return {
    el,
    get projectId() { return activeProjectId; },
    get tab() { return state.laneTab; },
    panes,
    enqueuePane,
    outputPane,
    update,
    setTab,
    focusTab,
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
