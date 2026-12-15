const truncate = (text: string) => (text.length > 220 ? `${text.slice(0, 220)}…` : text);

export function fullPayload(payload: unknown): string {
  if (payload == null) return '—';
  if (typeof payload === 'string') return payload;
  return JSON.stringify(payload) ?? String(payload);
}

export function formatPayload(payload: unknown) {
  if (payload == null) return '—';
  if (typeof payload === 'string') return truncate(payload);
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const str = (key: string) => (typeof record[key] === 'string' ? record[key] : undefined);
    if (str('chunk')) return truncate(str('chunk')!.replace(/\s+/g, ' ').trim());
    if (str('method')) return str('method')!;
    if (str('from') && str('to')) return `${str('from')} → ${str('to')}`;
    if (str('status')) return record.exitCode != null ? `${str('status')} · exit ${String(record.exitCode)}` : str('status')!;
    if (str('template') && str('model')) return `${str('template')} · ${str('model')}`;
    if (str('reason')) return str('reason')!;
  }
  return truncate(JSON.stringify(payload));
}

