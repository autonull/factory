import { h, state, icon, currentProject, call, fail, modelSelect, modelHintNode, planContextOf, planContextNode, toggleSidebar, shortText, statusBadge, wrapUp, displayedRun, fmtDuration } from '../shared/state.js';

export function createLaneHeaderPane() {
  const header = h('div', { class: 'lane-header-pane' });
  return {
    el: header,
    update(projectId, data) {
      const { project, status, tasks, queued, running } = data;
      const failed = tasks.filter((t) => t.status === 'failed').length;
      const info = state.info?.projectId === project.id ? state.info : null;
      const plan = planContextOf(project.id);
      // Get running run for context info
      const run = displayedRun(projectId);
      const outputMeta = run ? state.outputMeta.get(run.id) ?? {} : {};
      const contextPercent = run?.context_tokens && run?.context_window
        ? Math.round((run.context_tokens / run.context_window) * 100)
        : null;
      const stallMs = state.snapshot.limits?.stallMs ?? 0;
      const lastActivity = run ? state.runActivity.get(run.id) ?? run.started_at : 0;
      const idleMs = running && run ? Date.now() - lastActivity : 0;
      const stalled = Boolean(running && run && stallMs > 0 && idleMs >= stallMs * 0.8);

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
          // Context %, last tool, current file
          running && contextPercent !== null
            ? h('span', { class: 'small muted context-info' }, icon('🧠'), ` ${contextPercent}% context`)
            : null,
          running && outputMeta.lastTool
            ? h('span', { class: 'small muted tool-info' }, icon('🔧'), ` ${outputMeta.lastTool}`)
            : null,
          running && outputMeta.currentFile
            ? h('span', { class: 'small muted file-info', title: outputMeta.currentFile }, icon('📄'), ` ${shortText(outputMeta.currentFile, 40)}`)
            : null,
          running && run && stallMs > 0
            ? h('span', {
              class: 'small warn stalled',
              'data-stall-last': lastActivity,
              'data-stall-ms': stallMs,
              hidden: !stalled,
              title: `No output for ${fmtDuration(idleMs)}; stall timeout ${fmtDuration(stallMs)}`,
            }, `⚠️ stalled (${fmtDuration(idleMs)})`)
            : null,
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