// Runs page: filtered run table.
import { state, currentProject } from './state-core.js';
import { h, icon, statusBadge } from './dom.js';
import { fmtDuration, lastLines } from './helpers.js';
import { STATUS_ICONS } from './constants.js';

export function runsView() {
  const filter = state.runFilter;
  const models = [...new Set(state.snapshot.runs.map((run) => run.model).filter(Boolean))].sort();
  const statuses = ['running', 'done', 'failed', 'stopped', 'yielded'];
  const tbody = h('tbody');
  const countEl = h('span', { class: 'muted small', role: 'status' });
  const qInput = h('input', {
    type: 'search',
    placeholder: 'Task or run ID…',
    'aria-label': 'Search runs by task or run ID',
    value: filter.q ?? '',
    on: { input: (event) => { filter.q = event.target.value; applyRuns(); } },
  });
  const statusSelect = h('select', {
    'aria-label': 'Filter runs by status',
    on: { change: (event) => { filter.status = event.target.value; applyRuns(); } },
  },
    h('option', { value: '' }, 'Any status'),
    ...statuses.map((status) => h('option', { value: status }, `${STATUS_ICONS[status] ?? '•'} ${status}`)),
  );
  statusSelect.value = filter.status ?? '';
  const modelSelectEl = h('select', {
    'aria-label': 'Filter runs by model',
    on: { change: (event) => { filter.model = event.target.value; applyRuns(); } },
  },
    h('option', { value: '' }, 'Any model'),
    ...models.map((model) => h('option', { value: model }, model)),
  );
  modelSelectEl.value = filter.model ?? '';
  const fromInput = h('input', {
    type: 'date',
    'aria-label': 'Runs started on or after',
    value: filter.from ?? '',
    on: { change: (event) => { filter.from = event.target.value; applyRuns(); } },
  });
  const toInput = h('input', {
    type: 'date',
    'aria-label': 'Runs started on or before',
    value: filter.to ?? '',
    on: { change: (event) => { filter.to = event.target.value; applyRuns(); } },
  });
  const timeOf = (ms) => (ms ? new Date(ms).toLocaleString() : '—');
  const row = (run) => {
    const project = currentProject(run.project_id);
    const took = run.started_at && run.ended_at ? fmtDuration(run.ended_at - run.started_at) : '—';
    return h('tr', { class: 'run-row', title: run.error ?? '' },
      h('td', {}, statusBadge(run.status)),
      h('td', { class: 'mono small' }, run.task_id && project
        ? h('a', {
          class: 'run-task-link',
          href: `#lane/${project.id}`,
          title: 'Open this lane at the task’s run',
          on: { click: () => { state.viewTaskId = run.task_id; } },
        }, run.task_id.slice(0, 8))
        : (run.task_id ? run.task_id.slice(0, 8) : '—')),
      h('td', { class: 'mono small' }, (run.id ?? '').slice(0, 8)),
      h('td', { class: 'small' }, run.model ?? '—'),
      h('td', { class: 'small' }, project
        ? h('a', { class: 'lane-link', href: `#lane/${project.id}` }, icon('📁'), ` ${project.name ?? project.id}`)
        : (run.project_id ?? '—')),
      h('td', { class: 'small muted' }, timeOf(run.started_at)),
      h('td', { class: 'small' }, took),
      h('td', { class: 'small muted run-error-cell' }, run.error ?? ''),
    );
  };
  function matches(run) {
    if (filter.status && run.status !== filter.status) return false;
    if (filter.model && run.model !== filter.model) return false;
    if (filter.q) {
      const needle = filter.q.toLowerCase();
      if (!`${run.task_id ?? ''} ${run.id ?? ''}`.toLowerCase().includes(needle)) return false;
    }
    const started = run.started_at ?? 0;
    if (filter.from && started < new Date(`${filter.from}T00:00:00`).getTime()) return false;
    if (filter.to && started > new Date(`${filter.to}T23:59:59.999`).getTime()) return false;
    return true;
  }
  function applyRuns() {
    const runs = state.snapshot.runs.filter(matches);
    const allCount = state.snapshot.runs.length;
    const message = allCount === 0 ? 'No runs yet — queue a task in a lane.' : 'No runs match these filters.';
    tbody.replaceChildren(...(runs.length
      ? runs.map(row)
      : [h('tr', {}, h('td', { colspan: '8', class: 'empty' }, message))]));
    countEl.textContent = `${runs.length} of ${allCount} runs`;
  }
  applyRuns();
  const limit = state.snapshot.limits?.runListLimit;
  return h('div', { class: 'stack runs-view' },
    h('header', { class: 'spread page-header' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('📊'), ' Runs'),
        limit ? h('span', { class: 'muted small runs-note' }, `Task run lists are capped to the newest ${limit} runs.`) : null,
      ),
      countEl,
    ),
    h('div', { class: 'row filter-bar run-filters' }, qInput, statusSelect, modelSelectEl, fromInput, toInput),
    h('div', { class: 'run-table-wrap' },
      h('table', { class: 'run-table' },
        h('thead', {}, h('tr', {},
          h('th', {}, 'Status'), h('th', {}, 'Task'), h('th', {}, 'Run'),
          h('th', {}, 'Model'), h('th', {}, 'Lane'), h('th', {}, 'Started'),
          h('th', {}, 'Took'), h('th', {}, 'Error'),
        )),
        tbody,
      ),
    ),
  );
}
