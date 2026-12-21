import { icon } from './state.js';
import { TOAST_DEFAULT_DURATION } from './constants.js';

export function h(tag, props = {}, ...children) {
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

export function fmtTime(ts) {
  return ts ? new Date(ts).toLocaleTimeString() : '—';
}

export function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

export function shortText(text, max = 48) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function makeSelect(options, { placeholder, value, onChange, ariaLabel } = {}) {
  const children = [];
  if (placeholder) children.push(h('option', { value: '' }, placeholder));
  children.push(...options.map(opt => h('option', { value: opt.value }, opt.label)));
  return h('select', {
    'aria-label': ariaLabel,
    value,
    on: { change: onChange },
  }, ...children);
}

export function makeButton({ label, class: cls = '', title, onClick, icon: iconName, disabled, type = 'button' }) {
  return h('button', {
    class: cls,
    title,
    disabled,
    type,
    on: { click: onClick },
  }, iconName ? icon(iconName) : null, label);
}

export function makeInput({ type = 'text', placeholder, value, onInput, ariaLabel, class: cls = '' }) {
  return h('input', {
    type,
    placeholder,
    value,
    'aria-label': ariaLabel,
    class: cls,
    on: { input: onInput },
  });
}

export function makeTextarea({ placeholder, value, onInput, ariaLabel, rows = 3 }) {
  return h('textarea', {
    placeholder,
    value,
    'aria-label': ariaLabel,
    rows,
    on: { input: onInput },
  });
}

export function makeForm({ onSubmit, children }) {
  return h('form', { on: { submit: onSubmit } }, ...children);
}

export function makeModal({ type, onClose, children }) {
  const overlay = h('div', {
    class: 'modal-overlay',
    on: { click: (e) => { if (e.target === overlay) onClose(); } },
  });
  const content = h('div', { class: 'modal-content', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 }, ...children);
  const modalEl = h('div', { class: 'modal' }, overlay, content);
  setTimeout(() => focusTrap(content), 0);
  return modalEl;
}

export function focusTrap(element) {
  const focusable = element.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  function handleTab(e) {
    if (e.key !== 'Tab') return;
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  element.addEventListener('keydown', handleTab);
  element.focus({ preventScroll: true });
  return () => element.removeEventListener('keydown', handleTab);
}

export function copyToClipboard(text, onSuccess, onError) {
  if (!text) { if (onError) onError(); return; }
  try {
    navigator.clipboard.writeText(text);
    if (onSuccess) onSuccess();
  } catch {
    if (onError) onError();
  }
}

/** Create a downloadable blob, trigger it, then revoke the object URL. */
export function downloadBlob(data, filename, type = 'text/plain', revokeDelayMs = 1_000) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
}

export function toast(message, type = 'info', duration = TOAST_DEFAULT_DURATION) {
  const id = Date.now() + Math.random();
  const toastEl = h('div', { class: `toast ${type}` },
    h('span', {}, message),
    h('button', { class: 'toast-close', on: { click: () => removeToast(id) } }, '✕'),
  );
  const container = document.querySelector('.toast-container') || h('div', { class: 'toast-container' });
  if (!container.parentElement) document.body.appendChild(container);
  container.appendChild(toastEl);
  const timer = setTimeout(() => removeToast(id), duration);
  function removeToast(id) {
    const el = container.querySelector(`[data-toast-id="${id}"]`) || toastEl;
    el?.remove();
    clearTimeout(timer);
  }
  toastEl.dataset.toastId = id;
  return toastEl;
}