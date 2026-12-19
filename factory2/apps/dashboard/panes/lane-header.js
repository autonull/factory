import { h, state, icon, currentProject, call, fail, modelSelect, modelHintNode, planContextOf, planContextNode, toggleSidebar, shortText, statusBadge, wrapUp } from '../shared/state.js';

export function createLaneHeaderPane() {
  const header = h('div', { class: 'lane-header-pane' });
  return {
    el: header,
    update(projectId, data) {
      const { project, status, tasks, queued } = data;
      const failed = tasks.filter((t) => t.status === 'failed').length;
      const info = state.info?.projectId === project.id ? state.info : null;
      const plan = planContextOf(project.id);
      header.replaceChildren(
        h('div', { class: 'row lane-title' },
          h('h2', {}, icon('📁'), ' ', project.name),
          h('span', { class: 'small muted path', title: project.repo_path }, project.repo_path),
        ),
        h('div', { class: 'row small muted lane-meta' },
          h('span', { class: 'lane-state' },
            statusBadge(status),
            info?.branch ? h('span', { title: 'git branch' }, icon('🌿'), ` ${info.branch}`) : null,
            planContextNode(plan),
            project.session_id
              ? h('span', { title: project.session_id }, icon('🔗'), ` session ${project.session_id.slice(0, 14)}…`)
              : h('span', {}, icon('⚪'), ' no session'),
          ),
          h('label', { class: 'row model-picker' },
            h('span', { class: 'small muted' }, icon('🧠'), ' Model'),
            modelSelect(project),
          ),
          h('span', { class: 'small muted model-hint' }, ...modelHintNode(project)),
          h('span', { class: 'lane-counts' }, icon('⏳'), ` ${queued.length} queued · `, icon('❌'), ` ${failed} failed`),
          h('button', {
            class: 'wrap-up-btn',
            title: 'Wrap Up (W) — queue a prompt to finish the current plan and commit',
            on: { click: () => wrapUp() },
          }, icon('✅'), ' Wrap Up'),
          h('button', {
            class: 'side-toggle',
            title: 'Toggle sidebar (B) — reloads the fixed default layout',
            'aria-pressed': String(state.dock.sidebar),
            on: { click: toggleSidebar },
          }, state.dock.sidebar ? [icon('⬅️'), ' Hide sidebar'] : [icon('➡️'), ' Show sidebar']),
          state.notice ? h('span', { class: 'error' }, state.notice) : null,
        ),
      );
    },
  };
}