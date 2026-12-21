import { h, state, icon, dispatchOptions, taskLabel, call, fail, fmtDuration, statusBadge, render, ensureRunOutput, contextPercent } from '../shared/state.js';
import { PREVIEW_LINES } from '../shared/constants.js';

function lastLines(raw) {
  const lines = raw.split('\n');
  while (lines.length && lines.at(-1) === '') lines.pop();
  return lines.slice(-PREVIEW_LINES).join('\n');
}

export function createQueuePane() {
  const list = h('ul', { class: 'tasks', 'aria-label': 'Tasks' });
  const empty = h('p', { class: 'empty' }, icon('📋'), ' Nothing queued yet.');
  let currentProjectId = null;
  const previewRefs = new Map();

  const pauseBtn = h('button', {
    class: 'queue-pause',
    title: 'Pause or resume this queue',
    on: { click: () => togglePause() },
  });
  const cancelAllBtn = h('button', {
    class: 'queue-cancel',
    title: 'Stop every queued task in this lane',
    on: { click: () => cancelAll() },
  }, icon('⏹'), ' Stop all');
  const toolbar = h('div', { class: 'row small queue-toolbar' }, pauseBtn, cancelAllBtn);
  const el = h('div', { class: 'pane pane-side pane-queue' }, toolbar, empty, list);

  function paintPause() {
    pauseBtn.replaceChildren(icon(state.queuePaused ? '▶️' : '⏸️'), state.queuePaused ? ' Resume' : ' Pause');
    pauseBtn.classList.toggle('paused', state.queuePaused);
    pauseBtn.setAttribute('aria-pressed', String(state.queuePaused));
  }

  async function togglePause() {
    const result = await call(state.queuePaused ? 'queue.resume' : 'queue.pause').catch(fail);
    if (!result) return;
    state.queuePaused = Boolean(result.paused);
    state.queueKnown = true;
    paintPause();
  }

  async function cancelAll() {
    if (!currentProjectId) return;
    await call('task.cancelAll', { projectId: currentProjectId }).catch(fail);
  }

  function reorderFromDom() {
    return Array.from(list.querySelectorAll('li.task.queued[data-id]'))
      .map((li) => li.getAttribute('data-id'))
      .filter(Boolean)
      .reverse();
  }

  function paintMeta(ref) {
    const run = ref.run;
    const end = run.ended_at ?? Date.now();
    const duration = run.started_at ? `${fmtDuration(end - run.started_at)}${run.ended_at ? '' : ' elapsed'}` : '';
    const pct = contextPercent(run.context_tokens, run.context_window);
    const context = pct !== null ? `${pct}% ctx` : '';
    ref.meta.textContent = [duration, context].filter(Boolean).join(' · ');
  }

  function paintOutput(runId) {
    const ref = previewRefs.get(runId);
    if (!ref) return;
    ref.pre.textContent = lastLines(state.outputs.get(runId) ?? '');
  }

  function previewFor(task, taskRuns) {
    const latest = task.status === 'running'
      ? taskRuns.find((run) => run.status === 'running') ?? taskRuns[0]
      : taskRuns[0];
    if (!latest) return null;
    ensureRunOutput(latest.id);
    const pre = h('pre', { class: 'run-preview-text' }, lastLines(state.outputs.get(latest.id) ?? ''));
    const meta = h('span', { class: 'small muted run-preview-meta' });
    const ref = { pre, meta, run: latest };
    previewRefs.set(latest.id, ref);
    paintMeta(ref);
    return h('details', {
      class: 'run-preview',
      open: task.status === 'running',
      title: `Run ${latest.id} · ${latest.status}`,
    },
      h('summary', {},
        icon('📜'), ` run ${latest.id.slice(0, 6)} `,
        h('span', { class: `badge status ${latest.status}` }, latest.status),
        meta,
      ),
      pre,
    );
  }

  paintPause();

  return {
    el,
    onOutput(runId) {
      paintOutput(runId);
    },
    onContext(runId) {
      const ref = previewRefs.get(runId);
      if (ref) paintMeta(ref);
    },
    update(projectId, data) {
      currentProjectId = projectId;
      if (!state.queueKnown) {
        state.queueKnown = true;
        call('queue.state')
          .then((queue) => { state.queuePaused = Boolean(queue?.paused); paintPause(); })
          .catch(() => {});
      }
      paintPause();
      const { tasks, queued, runs } = data;
      const running = tasks.filter((task) => task.status === 'running');
      const visible = [...running, ...queued.toReversed()];
      previewRefs.clear();
      empty.style.display = visible.length === 0 ? '' : 'none';
      if (visible.length === 0) { list.replaceChildren(); return; }
      const queueOrder = new Map(queued.map((task, index) => [task.id, index + 1]));
      list.replaceChildren(...visible.map((task) => {
        const taskRuns = runs.filter((run) => run.task_id === task.id);
        const queuePos = queueOrder.get(task.id);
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
            h('span', { class: `badge kind ${task.kind}` }, icon(task.kind === 'plan' ? '📋' : '💬'), ` ${task.kind}`),
            h('strong', { title: label ?? '' }, (label ?? '').slice(0, 120)),
            statusBadge(task.status),
          ),
          h('span', { class: 'row' },
            h('span', { class: 'muted small' }, icon('📊'), ` ${taskRuns.length} run${taskRuns.length === 1 ? '' : 's'}`,
              state.snapshot.limits?.runListLimit && taskRuns.length >= state.snapshot.limits.runListLimit
                ? ` (newest ${state.snapshot.limits.runListLimit})`
                : ''),
            queuePos ? h('span', { class: 'small muted' }, icon('⏳'), ` #${queuePos} in queue`) : null,
            h('span', { class: 'small muted' }, icon('🔗'), ' session'),
            select,
            task.status === 'queued' ? h('button', {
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
            task.status === 'queued' ? h('button', {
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
                    const source = dragging.closest('li');
                    const destination = target.closest('li');
                    if (listEl && source && destination) listEl.insertBefore(source, destination);
                  }
                },
                drop: async (e) => {
                  e.preventDefault();
                  if (!currentProjectId) return;
                  await call('task.reorder', { projectId: currentProjectId, ids: reorderFromDom() }).catch(fail);
                },
              },
            }, icon('⋮⋮')) : null,
          ),
          previewFor(task, taskRuns),
          task.error ? h('span', { class: 'error small' },
            `${task.error} — ${task.status === 'stopped' ? 'Retry (R) to run it again.' : retryHint}`) : null,
        );
      }));
    },
  };
}
