import { h, state, icon, currentProject, parseRoute, call, fail, fmtDuration, shortText, statusBadge, taskLabel, laneData, render } from '../shared/state.js';

export function createSidebarPane() {
  let sidebarEl = sidebar(parseRoute());
  return {
    el: sidebarEl,
    update() {
      const fresh = sidebar(parseRoute());
      sidebarEl.replaceWith(fresh);
      sidebarEl = fresh;
      this.el = fresh;
    },
  };
}

function sidebar(r) {
  const projects = state.snapshot.projects;
  return h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' },
      h('h1', {}, icon('📁'), ' Lanes'),
      h('p', { class: 'brand-sub' }, projects.length ? `${projects.length} lane${projects.length === 1 ? '' : 's'}` : 'No lanes yet'),
    ),
    h('nav', {},
      h('a', { class: 'nav-overview' + (r.view === 'overview' ? ' active' : ''), href: '#', on: { click: (e) => { e.preventDefault(); location.hash = ''; } } }, icon('🏠'), h('span', {}, 'Overview')),
      h('a', { class: 'nav-models' + (r.view === 'models' ? ' active' : ''), href: '#/models' }, icon('🧠'), h('span', {}, 'Models'), h('kbd', { class: 'key key-models' }, 'M')),
      h('a', { class: 'nav-activity' + (r.view === 'activity' ? ' active' : ''), href: '#/activity' }, icon('📜'), h('span', {}, 'Activity')),
      ...projects.map((project) => h('a', { class: 'nav-lane' + (r.view === 'lane' && r.projectId === project.id ? ' active' : ''), href: `#lane/${project.id}` }, icon('📁'), h('span', {}, project.name))),
    ),
    h('div', { class: 'side-group' }, icon('➕'), ' Add lane'),
    registerLaneForm(),
    h('div', { class: 'side-group' }, icon('⌨️'), ' Help'),
    h('button', {
      class: 'help-btn',
      title: 'Keyboard shortcuts (?)',
      on: { click: () => { state.modal = { type: 'hotkeys', data: {} }; render(); } },
    }, '?'),
    state.notice ? h('p', { class: 'error small' }, icon('⚠️'), ' ', state.notice) : null,
  );
}

function registerLaneForm() {
  return h('button', {
    class: 'add-lane-btn',
    on: { click: () => { state.modal = { type: 'addLane', data: {} }; render(); } },
  }, icon('➕'), ' Add lane');
}