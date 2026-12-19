import { GoldenLayout, LayoutConfig } from './vendor/golden-layout.js';
import {
  h, state, setStateRefs,
  initDock, updateDock, destroyDock, fillLaneHeader,
  registerDockComponents, loadSavedLayouts, connect, render,
  parseRoute, sidebar, mainView, activityView, modelsView,
  createAddLaneModal, createHotkeysModal, createCommandPalette,
  registerLaneForm, queueSummary, listModels, modelAvailability,
  createOutputPane, createEnqueuePane, createQueuePane,
  createAdvancedPane, createEventsPane, createSidebarPane,
  createLaneHeaderPane, createPlanPane,
  call, fail, toast, continuePlan, retryLast, wrapUp, toggleSidebar,
  fmtDuration, applyFilters, tick, coolingLeft,
} from './shared/state.js';

const app = document.getElementById('app');

const connBanner = document.createElement('div');
connBanner.className = 'conn-banner hidden';
connBanner.setAttribute('role', 'status');
connBanner.setAttribute('aria-live', 'polite');
connBanner.textContent = '⚠️ Disconnected — reconnecting…';
document.body.append(connBanner);

// Initialize shared state refs
setStateRefs({
  state,
  listModels: () => state.snapshot.models,
});

// Start the app
loadSavedLayouts();
document.documentElement.style.setProperty('--output-font-size', state.fontSize + 'rem');
connect();
render();