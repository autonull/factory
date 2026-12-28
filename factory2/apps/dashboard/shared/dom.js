import { STATUS_ICONS } from './constants.js';

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'on') for (const [event, fn] of Object.entries(value)) node.addEventListener(event, fn);
    else if (key === 'text') node.textContent = value;
    else if (key === 'style' && typeof value === 'string') node.setAttribute('style', value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

export function icon(symbol) {
  return Object.assign(document.createElement('span'), {
    className: 'emoji',
    'aria-hidden': 'true',
    textContent: symbol,
  });
}

export function badgeIcon(status) {
  return icon(STATUS_ICONS[status] ?? '•');
}

export function statusBadge(status, extra = '') {
  return h('span', { class: `badge ${status}${extra ? ` ${extra}` : ''}` },
    badgeIcon(status), ' ', status);
}

export function fmtTime(ts) {
  return ts ? new Date(ts).toLocaleTimeString([], { hour12: false }) : '—';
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

export function copyToClipboard(text, onSuccess, onError) {
  if (!text) { if (onError) onError(); return; }
  const fail = () => { if (onError) onError(); };
  try {
    const result = navigator.clipboard?.writeText(text);
    if (result?.then) result.then(onSuccess).catch(fail);
    else if (onSuccess) onSuccess();
  } catch {
    fail();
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

const FOCUSABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']);

function focusCriteria(el) {
  return {
    id: el.id || '',
    aria: el.getAttribute('aria-label') || '',
    placeholder: el.getAttribute('placeholder') || '',
    name: el.getAttribute('name') || '',
    title: el.getAttribute('title') || '',
    text: el.tagName === 'BUTTON' || el.tagName === 'A' ? (el.textContent ?? '').trim().slice(0, 80) : '',
  };
}

function matchesCriteria(el, desc) {
  if (el.tagName !== desc.tag) return false;
  const c = focusCriteria(el);
  if (desc.id) return c.id === desc.id;
  if (desc.aria || desc.placeholder || desc.name) {
    return c.aria === desc.aria && c.placeholder === desc.placeholder && c.name === desc.name;
  }
  if (desc.title) return c.title === desc.title;
  return c.text === desc.text;
}

function collectFocusMatches(desc) {
  return [...document.querySelectorAll(desc.tag.toLowerCase())].filter((el) => matchesCriteria(el, desc));
}

/** Describe a focused form control or button so it can be found after a render. */
export function focusDescriptor(el) {
  if (!(el instanceof HTMLElement) || !FOCUSABLE_TAGS.has(el.tagName)) return null;
  const tag = el.tagName;
  const criteria = focusCriteria(el);
  if (!criteria.id && !criteria.aria && !criteria.placeholder && !criteria.name && !criteria.title && !criteria.text) return null;
  const desc = { tag, ...criteria };
  desc.index = Math.max(0, collectFocusMatches(desc).indexOf(el));
  try {
    if (typeof el.selectionStart === 'number') {
      desc.selectionStart = el.selectionStart;
      desc.selectionEnd = el.selectionEnd;
    }
  } catch { /* not a text selection control */ }
  return desc;
}

export function restoreFocusDescriptor(desc) {
  if (!desc) return false;
  const matches = collectFocusMatches(desc);
  const el = matches[Math.min(desc.index ?? 0, matches.length - 1)];
  if (!el) return false;
  el.focus({ preventScroll: true });
  if (desc.selectionStart !== undefined && desc.selectionEnd !== undefined) {
    try { el.setSelectionRange(desc.selectionStart, desc.selectionEnd); } catch { /* unsupported */ }
  }
  return true;
}
/** Esc closes, backdrop click closes, Tab stays trapped inside the dialog. */
export function attachOverlayKeys(overlay, dialog, onClose) {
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
