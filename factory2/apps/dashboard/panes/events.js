import { h, icon, downloadBlob } from '../shared/dom.js';
import {
  state, renderEventEntries, filterEvents, toast,
} from '../shared/state.js';

export function createEventsPane() {
  let currentProjectId = null;

  const filterInput = h('input', {
    type: 'search',
    placeholder: 'Filter lane events…',
    class: 'event-filter',
    'aria-label': 'Filter events',
    value: state.eventFilter ?? '',
    on: { input: (event) => { state.eventFilter = event.target.value; renderEvents(); } },
  });
  const levelSelect = h('select', {
    class: 'event-level-filter',
    'aria-label': 'Filter by level',
    on: { change: (event) => { state.eventLevelFilter = event.target.value || ''; renderEvents(); } },
  },
    h('option', { value: '' }, 'All levels'),
    h('option', { value: 'info' }, 'ℹ️ Info'),
    h('option', { value: 'warn' }, '⚠️ Warn'),
    h('option', { value: 'error' }, '❌ Error'),
  );
  levelSelect.value = state.eventLevelFilter ?? '';
  const clearBtn = h('button', {
    class: 'small',
    type: 'button',
    title: 'Clear the event filters',
    on: {
      click: () => {
        state.eventFilter = '';
        state.eventLevelFilter = '';
        filterInput.value = '';
        levelSelect.value = '';
        renderEvents();
      },
    },
  }, icon('✕'), ' Clear');
  const exportBtn = h('button', {
    class: 'small',
    type: 'button',
    title: 'Export filtered lane events as JSON',
    on: { click: () => exportEvents() },
  }, icon('💾'), ' Export');
  const listEl = h('ul', { class: 'events', 'aria-label': 'Lane events' });
  const countEl = h('span', { class: 'muted small', role: 'status' });

  const el = h('div', { class: 'pane pane-log stack' },
    h('div', { class: 'row small event-toolbar' }, filterInput, levelSelect, clearBtn, exportBtn),
    h('div', { class: 'row small' }, countEl),
    listEl,
  );

  function laneEntries() {
    return state.events.filter((entry) => entry.project_id === currentProjectId);
  }

  function filteredEntries() {
    return filterEvents(laneEntries(), { text: state.eventFilter, level: state.eventLevelFilter });
  }

  function renderEvents() {
    const all = laneEntries();
    const filtered = filteredEntries();
    const message = all.length === 0 ? 'No events for this lane yet.' : 'No events match these filters.';
    listEl.replaceChildren(...renderEventEntries(filtered, message, { showProject: false }));
    countEl.textContent = `${filtered.length} of ${all.length} events`;
  }

  function exportEvents() {
    const filtered = filteredEntries();
    const data = JSON.stringify(filtered, null, 2);
    const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
    downloadBlob(data, `events-${currentProjectId ?? 'lane'}-${stamp}.json`, 'application/json');
    toast('Events exported', 'success');
  }

  return {
    el,
    focus() {
      filterInput.focus();
    },
    refresh() {
      renderEvents();
    },
    update(projectId) {
      currentProjectId = projectId;
      if (filterInput.value !== (state.eventFilter ?? '')) filterInput.value = state.eventFilter ?? '';
      if (levelSelect.value !== (state.eventLevelFilter ?? '')) levelSelect.value = state.eventLevelFilter ?? '';
      renderEvents();
    },
  };
}
