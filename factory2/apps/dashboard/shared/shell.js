// App shell: persistent sidebar + main + overlay root, created once.
// Imports state + modals + render — acyclic toward state-core; render() is
// invoked at runtime only (benign runtime cycle with render.js).
import { state, toggleTheme, resolvedTheme, laneData } from './state-core.js';
import { openModal } from './modals.js';
import { render } from './render.js';
import {
  h, icon, badgeIcon, statusBadge, fmtTime, makeButton, copyToClipboard, downloadBlob,
  focusDescriptor, restoreFocusDescriptor,
} from './dom.js';
import {
  fmtDuration, coolingLeft, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, taskLabel, shortText, lastLines, filterEvents,
} from './helpers.js';

// Re-exported so consumers (e.g. modals) can get the render function from
// the shell module without importing render.js directly.
export { render } from './render.js';

export function registerLaneForm() {
  return h('button', {
    class: 'add-lane-btn',
    type: 'button',
    on: { click: () => openModal('addLane') },
  }, icon('➕'), ' Add lane');
}
export function toggleSidebar() {
  state.sidebarOpen = !state.sidebarOpen;
  localStorage.setItem('factory2.sidebarOpen', state.sidebarOpen ? '1' : '0');
  if (parseRoute().view === 'lane') state._sidebarToggledInLane = true;
  render();
}

/** On narrow screens the sidebar is a drawer: navigating closes it. */
function closeSidebarOnMobile() {
  if (!state.sidebarOpen) return;
  if (!window.matchMedia?.('(max-width: 50rem)').matches) return;
  state.sidebarOpen = false;
  localStorage.setItem('factory2.sidebarOpen', '0');
}
export function ensureShell() {
  if (shell) return shell;
  const sidebarEl = h('aside', { class: 'sidebar', 'aria-label': 'Workspace navigation' });
  const mainEl = h('main', { class: 'view-root', id: 'view-root' });
  const overlayRoot = h('div', { class: 'overlay-root', id: 'overlay-root' });
  const menuBtn = h('button', {
    class: 'shell-menu',
    type: 'button',
    title: 'Open sidebar (B)',
    'aria-label': 'Open sidebar',
    on: { click: () => toggleSidebar() },
  }, icon('☰'));
  const scrim = h('button', {
    class: 'sidebar-scrim',
    type: 'button',
    'aria-label': 'Close navigation',
    on: { click: () => toggleSidebar() },
  });
  const mobileBar = h('div', { class: 'mobile-bar' },
    h('button', {
      class: 'mobile-menu-btn',
      type: 'button',
      title: 'Toggle sidebar (B)',
      'aria-label': 'Toggle sidebar',
      on: { click: () => toggleSidebar() },
    }, icon('☰')),
    h('span', { class: 'mobile-bar-title' }, 'Factory'),
    h('button', {
      class: 'mobile-palette-btn',
      type: 'button',
      title: 'Command palette (Ctrl+K)',
      'aria-label': 'Open command palette',
      on: { click: () => openModal('commandPalette') },
    }, icon('⌘'), h('kbd', { class: 'key' }, 'K')),
  );
  const mainWrap = h('div', { class: 'main-wrap' }, mobileBar, menuBtn, mainEl);
  const shellEl = h('div', { class: 'app' }, sidebarEl, scrim, mainWrap, overlayRoot);
  app.replaceChildren(shellEl);
  shell = { app: shellEl, sidebar: sidebarEl, main: mainEl, overlay: overlayRoot, menu: menuBtn, scrim, mobileBar };
  return shell;
}
let shell = null;
export function sidebar(r) {
  const projects = state.snapshot.projects;
  const navLink = ({ href, cls, iconName, label, active, key, title }) => h('a', {
    class: `${cls}${active ? ' active' : ''}`,
    href,
    title,
    'aria-current': active ? 'page' : null,
    on: { click: () => closeSidebarOnMobile() },
  }, icon(iconName), h('span', { class: 'nav-label' }, label), key ? h('kbd', { class: `key ${key.class}` }, key.text) : null);
  const laneNeedle = (state.laneFilter ?? '').toLowerCase();
  const visibleProjects = laneNeedle
    ? projects.filter((project) => (project.name ?? project.id).toLowerCase().includes(laneNeedle))
    : projects;
  return h('aside', { class: 'sidebar' },
    h('div', { class: 'sidebar-tools' },
      h('button', {
        class: 'sidebar-collapse',
        type: 'button',
        title: 'Collapse sidebar (B)',
        'aria-label': 'Collapse sidebar',
        on: { click: () => toggleSidebar() },
      }, icon('◀'), h('span', { class: 'sidebar-collapse-label' }, 'Collapse')),
    ),
    h('nav', { 'aria-label': 'Primary' },
      navLink({ href: '#/', cls: 'nav-overview', iconName: '🏠', label: 'Overview', active: r.view === 'overview' }),
      navLink({ href: '#/models', cls: 'nav-models', iconName: '🧠', label: 'Models', active: r.view === 'models', key: { text: 'M', class: 'key-models' } }),
      navLink({ href: '#/activity', cls: 'nav-activity', iconName: '📜', label: 'Activity', active: r.view === 'activity' }),
      navLink({ href: '#/runs', cls: 'nav-runs', iconName: '📊', label: 'Runs', active: r.view === 'runs' }),
    ),
    h('div', { class: 'side-group lanes-group' }, 'Lanes'),
    projects.length > 6
      ? h('input', {
        type: 'search',
        class: 'lane-filter',
        placeholder: 'Filter lanes…',
        'aria-label': 'Filter lanes',
        value: state.laneFilter ?? '',
        on: { input: (event) => { state.laneFilter = event.target.value; render(); } },
      })
      : null,
    h('nav', { 'aria-label': 'Lanes' },
      ...visibleProjects.map((project) => {
        const status = laneData(project.id).status;
        return navLink({
          href: `#lane/${project.id}`,
          cls: `nav-lane nav-lane-${status}`,
          iconName: '📁',
          label: project.name ?? project.id,
          active: r.view === 'lane' && r.projectId === project.id,
          title: `${project.name ?? project.id} — ${status}`,
        });
      }),
      visibleProjects.length === 0 && projects.length > 0
        ? h('span', { class: 'small muted nav-empty' }, 'No lanes match.')
        : null,
    ),
    registerLaneForm(),
    h('div', { class: 'sidebar-footer' },
      h('div', { class: 'row side-actions' },
        h('button', {
          class: 'help-btn',
          type: 'button',
          title: 'Keyboard shortcuts (?)',
          'aria-label': 'Show keyboard shortcuts',
          on: { click: () => openModal('hotkeys') },
        }, icon('⌨️'), ' Shortcuts ', h('kbd', { class: 'key' }, '?')),
        h('button', {
          class: 'palette-btn',
          type: 'button',
          title: 'Command palette (Ctrl+K)',
          'aria-label': 'Open command palette',
          on: { click: () => openModal('commandPalette') },
        }, icon('⌘'), ' Commands ', h('kbd', { class: 'key' }, 'K')),
      ),
      h('button', {
        class: 'theme-btn',
        type: 'button',
        title: 'Toggle light/dark theme',
        'aria-label': 'Toggle light/dark theme',
        on: { click: () => toggleTheme() },
      }, icon(resolvedTheme() === 'light' ? '🌙' : '☀️'), resolvedTheme() === 'light' ? ' Dark theme' : ' Light theme'),
      state.notice ? h('p', { class: 'error small', role: 'status' }, icon('⚠️'), ' ', state.notice) : null,
    ),
  );
}

/* ------------------------------------------------------------------ */
/* parseRoute (shared helper, no render dependency)                   */
/* ------------------------------------------------------------------ */
export function parseRoute() {
  const hash = location.hash.replace(/^#\/?/, '');
  if (!hash) return { view: 'overview' };
  if (hash.startsWith('lane/')) return { view: 'lane', projectId: hash.slice(5) };
  if (hash === 'models') return { view: 'models' };
  if (hash === 'activity') return { view: 'activity' };
  if (hash === 'runs') return { view: 'runs' };
  return { view: 'overview' };
}
