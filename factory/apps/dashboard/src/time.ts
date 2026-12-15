function toDate(value: Date | string | number | null | undefined) {
  if (value == null || value === '') return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Local wall-clock time (the old ISO/UTC rendering misled non-UTC hosts). */
export function formatTime(value: Date | string | number | null | undefined) {
  const date = toDate(value);
  if (!date) return '—';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/** Compact relative stamp for glanceable surfaces; falls back to formatTime. */
export function formatAgo(value: Date | string | number | null | undefined, now = Date.now()) {
  const date = toDate(value);
  if (!date) return '—';
  const seconds = Math.floor((now - date.getTime()) / 1000);
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)}d ago`;
  return formatTime(date);
}
