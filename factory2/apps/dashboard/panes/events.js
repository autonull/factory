import { h, state, laneDock, icon, call, fail, toast, laneData, matchesEvent, renderEventEntry, filterEventEntries } from '../shared/state.js';
import { EVENTS_DISPLAY_LIMIT } from '../shared/constants.js';
import { downloadBlob } from '../shared/dom.js';

export function createEventsPane() {
  const filterInput = h('input', {
    type: 'search',
    placeholder: 'Filter events…',
    class: 'event-filter',
    'aria-label': 'Filter events',
    on: { input: (e) => { state.eventFilter = e.target.value; renderEvents(); } },
  });
  const levelSelect = h('select', {
    class: 'event-level-filter',
    'aria-label': 'Filter by level',
    on: { change: (e) => { state.eventLevelFilter = e.target.value || ''; renderEvents(); } },
  }, h('option', { value: '' }, 'All levels'), h('option', { value: 'info' }, 'Info'), h('option', { value: 'warn' }, 'Warn'), h('option', { value: 'error' }, 'Error'));
  const exportBtn = h('button', {
    class: 'small',
    title: 'Export filtered events as JSON',
    on: { click: () => exportEvents() },
  }, icon('💾'), ' Export');
  const clearBtn = h('button', {
    class: 'small',
    title: 'Clear filter',
    on: { click: () => { state.eventFilter = ''; state.eventLevelFilter = ''; filterInput.value = ''; levelSelect.value = ''; renderEvents(); } },
  }, icon('✕'), ' Clear');

  const el = h('div', { class: 'pane pane-side pane-events' },
    h('div', { class: 'row small' }, filterInput, levelSelect, exportBtn, clearBtn),
    h('ul', { class: 'events', id: 'lane-events' }),
  );

  function renderEvents() {
    const list = document.getElementById('lane-events');
    if (!list) return;
    const laneEntries = state.events.filter((entry) => matchesEvent(entry, laneDock?.projectId ?? state.filter.projectId));
    list.replaceChildren(...filterEventEntries(laneEntries).slice(0, EVENTS_DISPLAY_LIMIT).map(renderEventEntry));
  }

  function exportEvents() {
    const events = state.events.filter((entry) => matchesEvent(entry, laneDock?.projectId ?? state.filter.projectId));
    const filtered = filterEventEntries(events);
    const data = JSON.stringify(filtered, null, 2);
    const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
    downloadBlob(data, `events-${stamp}.json`, 'application/json');
  }

  return {
    el,
    update() { renderEvents(); },
  };
}
