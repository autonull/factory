// Render orchestration: one persistent shell, swapped view content, overlays.
import { state, laneData } from './state-core.js';
import { createLaneController, destroyLaneController } from '../panes/lane.js';
import { sidebar, ensureShell, parseRoute } from './shell.js';
import { overviewView } from './views-overview.js';
import { runsView } from './views-runs.js';
import { activityView } from './views-activity.js';
import { modelsView } from './views-models.js';
import {
  createAddLaneModal, createHotkeysModal, createCommandPalette,
} from './modals.js';
import { h, focusDescriptor, restoreFocusDescriptor } from './dom.js';

export async function mainView(r) {
  if (r.view === 'activity') return activityView();
  if (r.view === 'models') return modelsView();
  if (r.view === 'runs') return runsView();
  return overviewView();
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
  const prevView = state._routeView;
  state._routeView = route.view;
  if (route.view === 'lane' && prevView !== 'lane') {
    state._sidebarBeforeLane = state.sidebarOpen;
    state._sidebarToggledInLane = false;
    state.sidebarOpen = false;
  } else if (route.view !== 'lane' && prevView === 'lane') {
    const narrow = window.matchMedia?.('(max-width: 50rem)').matches;
    if (!narrow && !state._sidebarToggledInLane && state._sidebarBeforeLane != null) {
      state.sidebarOpen = state._sidebarBeforeLane;
    }
    state._sidebarBeforeLane = null;
  }
  const active = document.activeElement;
  const descriptor = active && !active.closest?.('.modal-overlay, .toast-container')
    ? focusDescriptor(active)
    : null;
  const activeInModal = Boolean(active?.closest?.('.modal-overlay'));
  const shellRef = ensureShell();
  shellRef.app.classList.toggle('sidebar-closed', !state.sidebarOpen);
  shellRef.app.classList.toggle('sidebar-open', state.sidebarOpen);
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
/* parseRoute (defined in shell.js; re-exported here for the barrel)  */
/* ------------------------------------------------------------------ */
export { parseRoute } from './shell.js';

let pendingFocus = null;
