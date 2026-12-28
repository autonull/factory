// Second tick: cooldown countdowns, elapsed timers, stall badge, timeout.
import { state } from './state-core.js';
import { fmtDuration, coolingLeft } from './helpers.js';

export function tick() {
  const now = Date.now();
  let expired = false;
  for (const el of document.querySelectorAll('[data-cooldown]')) {
    const until = Number(el.getAttribute('data-cooldown'));
    if (!until) continue;
    if (until <= now) {
      expired = true;
      el.removeAttribute('data-cooldown');
      el.removeAttribute('data-before');
      el.removeAttribute('data-after');
    } else {
      const before = el.getAttribute('data-before') ?? '';
      const after = el.getAttribute('data-after') ?? '';
      el.textContent = `${before}${coolingLeft(until, now)}s${after}`;
    }
  }
  for (const el of document.querySelectorAll('[data-started]')) {
    const started = Number(el.getAttribute('data-started'));
    if (started) el.textContent = `${fmtDuration(now - started)} elapsed`;
  }
  for (const el of document.querySelectorAll('[data-stall-last]')) {
    const last = Number(el.getAttribute('data-stall-last'));
    const stallMs = Number(el.getAttribute('data-stall-ms'));
    if (!last || !stallMs) continue;
    const idle = now - last;
    const stalled = idle >= stallMs * 0.8;
    el.hidden = !stalled;
    if (stalled) el.textContent = `⚠️ stalled (${fmtDuration(idle)})`;
  }
  if (expired) {
    render();
    return;
  }
  state.lane?.tick?.();
}

/* ------------------------------------------------------------------ */
/* Re-export                                                          */
/* ------------------------------------------------------------------ */
export { render } from './render.js';
