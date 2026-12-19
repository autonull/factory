import { h, state, laneDock, icon, call, fail, toast, laneData, statusBadge } from '../shared/state.js';
import { fmtTime } from '../shared/dom.js';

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
    const laneEntries = state.events.filter((entry) => matches(entry, laneDock?.projectId ?? state.filter.projectId));
    const filtered = laneEntries.filter(e => {
      const text = (state.eventFilter || '').toLowerCase();
      const level = state.eventLevelFilter || '';
      return (!text || JSON.stringify(e).toLowerCase().includes(text)) && (!level || e.level === level);
    });
    list.replaceChildren(...filtered.slice(0, 300).map((entry) => h('li', { class: `event ${entry.level}` },
      h('span', { class: 'muted small' }, fmtTime(entry.ts)),
      statusBadge(entry.level),
      h('span', { class: 'small' }, entry.type),
      entry.project_id ? h('span', { class: 'small muted' }, currentProject(entry.project_id)?.name ?? entry.project_id) : null,
      entry.payload
        ? h('span', { class: 'small muted event-payload' }, JSON.stringify(entry.payload).slice(0, 140))
        : null,
    )));
  }

  function exportEvents() {
    const events = state.events.filter((entry) => matches(entry, laneDock?.projectId ?? state.filter.projectId));
    const filtered = events.filter(e => {
      const text = (state.eventFilter || '').toLowerCase();
      const level = state.eventLevelFilter || '';
      return (!text || JSON.stringify(e).toLowerCase().includes(text)) && (!level || e.level === level);
    });
    const data = JSON.stringify(filtered, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = h('a', { href: url, download: `events-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  return {
    el,
    update() { renderEvents(); },
  };
}

function matches(entry, projectId) {
  return (!projectId || entry.project_id === projectId)
    && (!state.filter.level || entry.level === state.filter.level);
}

function currentProject(id) {
  return state.snapshot.projects.find((p) => p.id === id);
}