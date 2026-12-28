// Barrel over the focused state modules. Consumers keep a single import path:
//   import { state, call, render, laneData, ... } from './shared/state.js';
import {
  state,
  resolvedTheme, applyTheme, toggleTheme,
  currentProject, runsOf, laneData, displayedRun,
  planContextOf, planContextNode, dispatchOptions, planOptions,
  listModels, queueSummary,
  h, icon, badgeIcon, statusBadge, fmtTime, makeButton, copyToClipboard, downloadBlob,
  fmtDuration, coolingLeft, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, taskLabel, shortText, lastLines, filterEvents,
  STATUS_ICONS, DISPATCHES, GAP_MARKER_THRESHOLD_MS, OUTPUT_ENTRIES_MAX,
} from './state-core.js';
import {
  modelSummary, modelHintNode, modelSelect, nextReadyModel, fillModelSelect,
} from './state-models.js';
import { call, fail, toast, connect, refreshEventViews } from './rpc.js';
import { appendOutput, scheduleOutputRender, ensureRunOutput, ensureInfo } from './rpc.js';
import { continuePlan, wrapUp, retryLast, statusLineText } from './lane-actions.js';
import { registerLaneForm, toggleSidebar, parseRoute } from './shell.js';
import {
  openModal, closeModal, modal, createAddLaneModal, createHotkeysModal, createCommandPalette,
} from './modals.js';
import { renderEventEntry, renderEventEntries } from './views-activity.js';
import { mainView, render } from './render.js';
import { modelsView } from './views-models.js';
import { tick } from './tick.js';

export { state };
export { resolvedTheme, applyTheme, toggleTheme };
export { currentProject, runsOf, laneData, displayedRun };
export { planContextOf, planContextNode, dispatchOptions, planOptions };
export { listModels, queueSummary, modelSummary, modelHintNode, modelSelect, nextReadyModel, fillModelSelect };
export {
  h, icon, badgeIcon, statusBadge, fmtTime, makeButton, copyToClipboard, downloadBlob,
};
export {
  fmtDuration, coolingLeft, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, taskLabel, shortText, lastLines, filterEvents,
};
export { STATUS_ICONS, DISPATCHES };
export { GAP_MARKER_THRESHOLD_MS, OUTPUT_ENTRIES_MAX };
export { call, fail, toast, connect, refreshEventViews };
export { appendOutput, scheduleOutputRender, ensureRunOutput, ensureInfo };
export { continuePlan, wrapUp, retryLast, statusLineText };
export { registerLaneForm, toggleSidebar, parseRoute };
export { openModal, closeModal, modal, createAddLaneModal, createHotkeysModal, createCommandPalette };
export { renderEventEntry, renderEventEntries };
export { modelsView, mainView, render, tick };
