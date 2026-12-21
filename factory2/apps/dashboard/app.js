import {
  state, connect, render, parseRoute, laneData, call, fail, tick,
  toggleTheme, applyTheme, focusEnqueue, focusQueue,
  continuePlan, retryLast, wrapUp,
} from './shared/state.js';

const connBanner = document.createElement('div');
connBanner.className = 'conn-banner hidden';
connBanner.setAttribute('role', 'status');
connBanner.setAttribute('aria-live', 'polite');
connBanner.textContent = '⚠️ Disconnected — reconnecting…';
document.body.append(connBanner);

// Start the app
document.documentElement.style.setProperty('--output-font-size', state.fontSize + 'rem');
applyTheme();
connect();
render();

// 1s loop: cooldown countdowns, elapsed timers, stalled badge.
setInterval(tick, 1000);

window.addEventListener('hashchange', render);

document.addEventListener('keydown', (event) => {
  const target = event.target;
  const typing = target instanceof HTMLElement
    && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    const form = target instanceof HTMLElement ? target.closest('form') : null;
    if (form) { event.preventDefault(); form.requestSubmit(); }
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    state.modal = { type: 'commandPalette', data: {} };
    render();
    return;
  }
  if (event.key === 'Escape') {
    if (state.modal.type) { state.modal = { type: null, data: null }; render(); }
    else if (typing) { target.blur(); }
    else {
      const r = parseRoute();
      if (r.view === 'lane') { event.preventDefault(); call('task.stop').catch(fail); }
    }
    return;
  }
  if (typing || event.ctrlKey || event.metaKey || event.altKey || state.modal.type) return;
  const r = parseRoute();
  const key = event.key.toLowerCase();
  if (key === 'm') { event.preventDefault(); if (r.view !== 'models') location.hash = '#/models'; return; }
  if (event.key === '?' || (event.shiftKey && key === '/')) { event.preventDefault(); state.modal = { type: 'hotkeys', data: {} }; render(); return; }
  if (key === 'n') { event.preventDefault(); state.modal = { type: 'addLane', data: {} }; render(); return; }
  if (r.view === 'lane') {
    if (key === 'a') { event.preventDefault(); focusEnqueue(); }
    else if (key === 't') { event.preventDefault(); focusQueue(); }
    else if (key === 'c') { event.preventDefault(); continuePlan(); }
    else if (key === 'r') { event.preventDefault(); retryLast(); }
    else if (key === 'w') { event.preventDefault(); wrapUp(); }
  }
});
