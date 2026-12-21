import { icon, shortText, h } from './state.js';

export function fmtTime(ts) {
  return ts ? new Date(ts).toLocaleTimeString() : '—';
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