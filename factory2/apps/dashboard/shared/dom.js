import { icon, h } from './state.js';

export function fmtTime(ts) {
  return ts ? new Date(ts).toLocaleTimeString() : '—';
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