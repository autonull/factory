import {
  state, connect, render, applyTheme, parseRoute, laneData, toggleSidebar, call, fail, tick,
  openModal, closeModal, continuePlan, retryLast, wrapUp,
} from './shared/state.js';

const connBanner = document.createElement('div');
connBanner.className = 'conn-banner hidden';
connBanner.setAttribute('role', 'status');
connBanner.setAttribute('aria-live', 'polite');
connBanner.textContent = '⚠️ Disconnected — reconnecting…';
document.body.append(connBanner);

document.documentElement.style.setProperty('--output-font-size', `${state.fontSize}rem`);
applyTheme();
connect();
render();

setInterval(tick, 1000);

window.addEventListener('hashchange', render);

document.addEventListener('keydown', (event) => {
  const target = event.target;
  const typing = target instanceof HTMLElement
    && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    const form = target instanceof HTMLElement ? target.closest('form') : null;
    if (form) {
      event.preventDefault();
      form.requestSubmit();
    }
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openModal('commandPalette');
    return;
  }
  if (event.key === 'Escape') {
    if (state.lane?.isAddOpen?.()) {
      event.preventDefault();
      state.lane.closeAddTask();
    } else if (state.lane?.isPanelOpen?.()) {
      event.preventDefault();
      state.lane.closePanel();
    } else if (state.modal.type) {
      event.preventDefault();
      closeModal();
    } else if (typing) {
      target.blur();
    } else {
      const r = parseRoute();
      if (r.view === 'lane' && laneData(r.projectId).running) {
        event.preventDefault();
        call('task.stop').catch(fail);
      }
    }
    return;
  }
  if (typing || event.ctrlKey || event.metaKey || event.altKey || state.modal.type) return;
  const r = parseRoute();
  const key = event.key.toLowerCase();
  if (key === 'm') {
    event.preventDefault();
    if (r.view !== 'models') location.hash = '#/models';
    return;
  }
  if (event.key === '?' || (event.shiftKey && key === '/')) {
    event.preventDefault();
    openModal('hotkeys');
    return;
  }
  if (key === 'b') { event.preventDefault(); toggleSidebar(); return; }
  if (key === 'n') { event.preventDefault(); openModal('addLane'); return; }
  if (r.view === 'lane') {
    if (key === 'a') { event.preventDefault(); state.lane?.openAddTask(); }
    else if (key === 't') { event.preventDefault(); state.lane?.setTab('tasks'); }
    else if (key === 'p') { event.preventDefault(); state.lane?.focusTab('plan'); }
    else if (key === 's') { event.preventDefault(); state.lane?.setTab('settings'); }
    else if (key === 'l') { event.preventDefault(); state.lane?.setTab('log'); }
    else if (key === 'c') { event.preventDefault(); continuePlan(); }
    else if (key === 'r') { event.preventDefault(); retryLast(); }
    else if (key === 'w') { event.preventDefault(); wrapUp(); }
  }
});
