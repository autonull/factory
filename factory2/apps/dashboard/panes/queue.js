import { h, state, icon, DISPATCHES, dispatchOptions, taskLabel, call, fail, fmtDuration, statusBadge, laneData, fmtTime } from '../shared/state.js';

export function createQueuePane() {
  const list = h('ul', { class: 'tasks', 'aria-label': 'Tasks' });
  const empty = h('p', { class: 'empty' }, icon('📋'), ' Nothing queued yet.');
  const el = h('div', { class: 'pane pane-side pane-queue' }, empty, list);
  return {
    el,
    update(projectId, data) {
      const { tasks, snap } = data;
      empty.style.display = tasks.length === 0 ? '' : 'none';
      if (tasks.length === 0) { list.replaceChildren(); return; }
      const pendingOrder = new Map(
        tasks.filter((task) => task.status === 'pending').map((task, index) => [task.id, index + 1]),
      );
      list.replaceChildren(...tasks.toReversed().map((task) => {
        const taskRuns = snap.runs.filter((r) => r.task_id === task.id);
        const activeRun = taskRuns.find((r) => r.status === 'running');
        const queuePos = pendingOrder.get(task.id);
        const label = taskLabel(task);
        const select = h('select', {
          'aria-label': `Dispatch for ${label}`,
          on: { change: (event) => call('task.setDispatch', { id: task.id, dispatch: event.target.value }).catch(fail) },
        }, ...dispatchOptions(true));
        select.value = task.dispatch;
        const retryHint = task.dispatch === 'fresh'
          ? 'Retry (R) starts a fresh session.'
          : 'Retry (R) resumes the session.';
        return h('li', { class: `task ${task.status}${task.id === state.viewTaskId ? ' viewed' : ''}`, 'data-id': task.id },
          h('button', {
            class: 'task-main',
            on: { click: () => { state.viewTaskId = task.id; render(); } },
          },
            h('span', { class: `badge kind ${task.kind}` }, badgeIcon(task.kind), ` ${task.kind}`),
            h('strong', { title: label ?? '' }, (label ?? '').slice(0, 120)),
            statusBadge(task.status),
          ),
          h('span', { class: 'row' },
            h('span', { class: 'muted small' }, icon('📊'), ` ${taskRuns.length} run${taskRuns.length === 1 ? '' : 's'}`,
              snap.limits?.runListLimit && taskRuns.length >= snap.limits.runListLimit
                ? ` (newest ${snap.limits.runListLimit})`
                : ''),
            queuePos ? h('span', { class: 'small muted' }, icon('⏳'), ` #${queuePos} in queue`) : null,
            activeRun ? h('span', { class: 'small muted' }, icon('⏱'), ' ',
              h('span', { 'data-started': activeRun.started_at }, `${fmtDuration(Date.now() - activeRun.started_at)} elapsed`)) : null,
            h('span', { class: 'small muted' }, icon('🔗'), ' session'),
            select,
            task.status === 'pending' ? h('button', {
              title: 'Stop this queued task before it starts',
              on: { click: () => call('task.stop', { id: task.id }).catch(fail) },
            }, icon('⏹'), ' Stop') : null,
            task.status === 'failed' || task.status === 'stopped' ? h('button', {
              title: 'Retry this task (R)',
              on: { click: () => call('task.retry', { id: task.id }).catch(fail) },
            }, icon('🔄'), ' Retry') : null,
            task.status !== 'running' ? h('button', {
              title: 'Remove this task from the lane',
              on: { click: () => call('task.remove', { id: task.id }).catch(fail) },
            }, icon('🗑'), ' Remove') : null,
            task.status === 'pending' ? h('button', {
              class: 'drag-handle',
              title: 'Drag to reorder',
              'aria-label': 'Drag to reorder',
              draggable: true,
              on: {
                dragstart: (e) => {
                  e.dataTransfer?.setData('text/plain', task.id);
                  e.currentTarget.classList.add('dragging');
                },
                dragend: (e) => {
                  e.currentTarget.classList.remove('dragging');
                },
                dragover: (e) => {
                  e.preventDefault();
                  const target = e.currentTarget;
                  const dragging = document.querySelector('.dragging');
                  if (dragging && dragging !== target) {
                    const listEl = target.closest('ul.tasks');
                    if (listEl) listEl.insertBefore(dragging.closest('li')!, target.closest('li')!);
                  }
                },
                drop: async (e) => {
                  e.preventDefault();
                  const ids = Array.from(document.querySelectorAll('ul.tasks li.task[data-id]'))
                    .map(li => li.getAttribute('data-id')!);
                  const r = parseRoute();
                  if (r.projectId) {
                    await call('task.reorder', { projectId: r.projectId, ids });
                  }
                },
              },
            }, icon('⋮⋮')) : null,
          ),
          task.error ? h('span', { class: 'error small' },
            `${task.error} — ${task.status === 'stopped' ? 'Retry (R) to run it again.' : retryHint}`) : null,
        );
      }));

      tasks.forEach(task => {
        if (task.kind !== 'plan') return;
        const taskRuns = snap.runs.filter((r) => r.task_id === task.id);
        for (const run of taskRuns.toReversed()) {
          if (run.output) {
            const match = run.output.match(/Plan progress:\s*(\d+)%/i);
            if (match) {
              const el = document.getElementById(`progress-${task.id}`);
              if (el) el.textContent = `📈 ${match[1]}%`;
              break;
            }
          }
        }
      });
    },
  };
}