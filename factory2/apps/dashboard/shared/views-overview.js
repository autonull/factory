// Overview page: lane cards + system status bar.
import { state, currentProject, laneData, planContextOf, planContextNode } from './state-core.js';
import { modelSummary, queueSummary } from './state-models.js';
import { openModal } from './modals.js';
import { h, icon, statusBadge } from './dom.js';
import { fmtDuration, coolingLeft } from './helpers.js';
import { STATUS_ICONS } from './constants.js';

function overviewModelText(project) {
  const summary = modelSummary(project);
  const now = Date.now();
  if (project.model) {
    const preferred = summary.preferred;
    const label = preferred
      ? (!preferred.enabled ? 'disabled' : preferred.cooldown_until && preferred.cooldown_until > now ? 'cooling' : 'ready')
      : 'not in queue';
    const tail = summary.ready.length ? ` · next ${summary.next}` : summary.cooling.length ? ' · all cooling' : '';
    return `prefers ${project.model} (${label})${tail}`;
  }
  if (summary.ready.length) return `next ${summary.next}`;
  if (summary.cooling.length) return 'all cooling';
  return summary.models.length === 0 ? 'no models configured' : 'no model enabled';
}
function systemStatusBar() {
  const { models, enabled, ready, cooling } = queueSummary();
  const tasks = state.snapshot.tasks;
  const runs = state.snapshot.runs;
  const queued = tasks.filter((task) => task.status === 'queued' || task.status === 'pending').length;
  const failed = tasks.filter((task) => task.status === 'failed').length;
  const active = runs.filter((run) => run.status === 'running').length;
  const modelTone = enabled.length === 0 ? 'bad' : ready.length === 0 ? 'warn' : '';
  const nextCooling = cooling.toSorted((a, b) => (a.cooldown_until ?? 0) - (b.cooldown_until ?? 0))[0];
  const modelDetail = models.length === 0
    ? 'no models configured'
    : enabled.length === 0
      ? 'no models enabled'
      : ready.length > 0
        ? `${ready.length} ready · next ${ready[0].identifier}`
        : `all cooling · next ${nextCooling.identifier} in ${coolingLeft(nextCooling.cooldown_until)}s`;
  const pills = [
    h('a', { class: `status-pill ${modelTone}`.trim(), href: '#/models', title: 'Open the model queue (M)' },
      h('span', { class: 'status-label' }, icon('🧠'), ' Models'),
      h('span', {}, modelDetail),
    ),
  ];
  if (queued) {
    pills.push(h('span', { class: 'status-pill warn' },
      h('span', { class: 'status-label' }, icon('⏳'), ' Queue'),
      h('span', {}, `${queued} waiting`),
    ));
  }
  if (active) {
    pills.push(h('a', { class: 'status-pill live', href: '#/activity', title: 'Open Activity' },
      h('span', { class: 'status-label' }, icon('🏃'), ' Running'),
      h('span', {}, String(active)),
    ));
  }
  if (failed) {
    pills.push(h('a', {
      class: 'status-pill bad',
      href: '#/runs',
      title: 'Open Runs filtered to failed',
      on: { click: () => { state.runFilter.status = 'failed'; } },
    },
      h('span', { class: 'status-label' }, icon('❌'), ' Failed'),
      h('span', {}, String(failed)),
    ));
  }
  return h('div', { class: 'status-strip', role: 'status', 'aria-label': 'System status' }, ...pills);
}
export function overviewView() {
  const snap = state.snapshot;
  const cards = snap.projects.map((project) => {
    const data = laneData(project.id);
    const failed = data.counts.failed;
    const plan = planContextOf(project.id);
    return h('a', {
      class: 'lane-card',
      href: `#lane/${project.id}`,
      'aria-label': `Open lane ${project.name ?? project.id}`,
    },
      h('div', { class: 'spread lane-card-head' },
        h('strong', {}, icon('📁'), ' ', project.name ?? project.id),
        statusBadge(data.status),
      ),
      project.repo_path
        ? h('div', { class: 'small muted lane-card-path', title: project.repo_path }, project.repo_path)
        : null,
      h('div', { class: 'row small' },
        h('span', { class: 'muted' }, icon('🧠'), ' model'),
        h('span', {}, overviewModelText(project)),
      ),
      h('div', { class: 'row small muted lane-card-meta' },
        data.counts.queued ? h('span', {}, icon('⏳'), ` ${data.counts.queued} queued`) : null,
        failed ? h('span', {}, icon('❌'), ` ${failed} failed`) : null,
        h('span', {}, icon('📊'), ` ${data.runs.length} run${data.runs.length === 1 ? '' : 's'}`),
        data.counts.done ? h('span', {}, icon('✅'), ` ${data.counts.done} done`) : null,
      ),
      failed
        ? h('div', { class: 'small bad lane-card-next' }, `Open the lane to retry ${failed === 1 ? 'it' : 'them'}.`)
        : data.counts.queued
          ? h('div', { class: 'small warn lane-card-next' }, 'Queued — will run when a model is ready.')
          : data.tasks.length === 0
            ? h('div', { class: 'small muted lane-card-next' }, 'No tasks yet — add one in the lane.')
            : null,
      planContextNode(plan) ? h('div', { class: 'row small muted plan-context-row' }, planContextNode(plan)) : null,
    );
  });
  return h('div', { class: 'stack overview-view' },
    h('header', { class: 'spread page-header' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('📁'), ' Lanes'),
        h('span', { class: 'muted small' }, `${snap.projects.length} lane${snap.projects.length === 1 ? '' : 's'}`),
      ),
      h('button', {
        class: 'primary',
        type: 'button',
        on: { click: () => openModal('addLane') },
      }, icon('➕'), ' Add lane'),
    ),
    systemStatusBar(),
    snap.projects.length === 0
      ? h('div', { class: 'empty' },
        h('span', { class: 'emoji' }, '📁'),
        h('p', {}, 'No lanes yet — register a repository to start.'),
        h('button', { class: 'primary', type: 'button', on: { click: () => openModal('addLane') } }, icon('➕'), ' Add lane'),
      )
      : h('div', { class: 'lane-cards' }, ...cards),
  );
}
