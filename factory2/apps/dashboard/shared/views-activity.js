// Activity / event rendering (lane log + Activity page).
import { state, currentProject } from './state-core.js';
import { h, icon, statusBadge } from './dom.js';
import { fmtTime, shortText, fmtDuration, filterEvents } from './helpers.js';
import { EVENTS_DISPLAY_LIMIT } from './constants.js';

/** One-line human summary of an event payload; raw JSON stays behind the expander. */
function eventSummary(entry) {
  const payload = entry.payload;
  if (!payload || typeof payload !== 'object') return payload ? String(payload) : '';
  const shortModel = (value) => String(value).split('/').pop() ?? value;
  const parts = [];
  if (payload.error) parts.push(shortText(String(payload.error), 90));
  if (payload.from && payload.to) parts.push(`${shortModel(payload.from)} → ${shortModel(payload.to)}`);
  else if (payload.model) parts.push(shortModel(payload.model));
  if (payload.planPath || payload.progress !== undefined) {
    parts.push([
      payload.planPath,
      payload.progress !== undefined ? `${payload.progress}%` : '',
      payload.iteration ? `iteration ${payload.iteration}` : '',
      payload.fresh ? 'fresh session' : '',
    ].filter(Boolean).join(' · '));
  }
  if (payload.prompt && parts.length === 0) parts.push(shortText(String(payload.prompt), 70));
  if (payload.durationMs) parts.push(fmtDuration(payload.durationMs));
  if (!parts.length) {
    const skip = new Set(['sessionID', 'sessionId', 'fromTaskId', 'taskId', 'runId', 'projectId', 'outputBytes', 'outputMessages']);
    for (const [key, value] of Object.entries(payload)) {
      if (skip.has(key) || value === null || value === undefined || value === '') continue;
      if (typeof value === 'object') continue;
      parts.push(`${key}: ${shortText(String(value), 60)}`);
      if (parts.length >= 3) break;
    }
  }
  return parts.filter(Boolean).join(' · ');
}
export function renderEventEntry(entry, { showProject = true } = {}) {
  const level = entry.level ?? 'info';
  const summary = eventSummary(entry);
  const detail = entry.payload && typeof entry.payload === 'object'
    ? h('pre', { class: 'event-payload-json' }, JSON.stringify(entry.payload, null, 2))
    : null;
  return h('li', { class: `event ${level}` },
    h('details', { class: 'event-details' },
      h('summary', { class: 'event-row' },
        h('span', { class: 'muted small event-time' }, fmtTime(entry.ts)),
        level !== 'info'
          ? statusBadge(level)
          : h('span', { class: 'event-dot', 'aria-hidden': 'true' }, '•'),
        h('span', { class: 'small event-type' }, entry.type ?? 'event'),
        showProject && entry.project_id
          ? h('span', { class: 'small muted event-project' }, currentProject(entry.project_id)?.name ?? entry.project_id)
          : null,
        summary ? h('span', { class: 'small muted event-payload' }, summary) : null,
        detail ? h('span', { class: 'event-chevron muted', 'aria-hidden': 'true' }, '▸') : null,
      ),
      detail,
    ),
  );
}
export function renderEventEntries(entries, emptyMessage = 'No events.', opts = {}) {
  if (!entries.length) return [h('li', { class: 'empty' }, emptyMessage)];
  return entries.slice(0, EVENTS_DISPLAY_LIMIT).map((entry) => renderEventEntry(entry, opts));
}
