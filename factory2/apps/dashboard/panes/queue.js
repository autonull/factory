import { h, icon, statusBadge } from '../shared/dom.js';
import {
  state, call, fail, render, ensureRunOutput, dispatchOptions,
  taskLabel, fmtDuration, contextPercent, shortText,
} from '../shared/state.js';
import { PREVIEW_LINES } from '../shared/constants.js';
import { lastLines } from '../shared/helpers.js';

export function createQueuePane() {
  let currentProjectId = null;
  let draggedId = null;
  const previewRefs = new Map();

  const list = h('ul', { class: 'tasks', 'aria-label': 'Tasks', tabIndex: -1 });
  const empty = h('div', { class: 'empty' });
  const pausedBadge = h('span', { class: 'queue-state small warn', role: 'status', 'aria-live': 'polite' });
  const pauseBtn = h('button', {
    class: 'queue-pause',
    type: 'button',
    title: 'Pause or resume this queue',
    on: { click: () => togglePause() },
  });
  const cancelAllBtn = h('button', {
    class: 'queue-cancel',
    type: 'button',
    title: 'Stop every queued task in this lane',
    on: { click: () => cancelAll() },
  }, icon('⏹'), ' Stop all');
  const toolbar = h('div', { class: 'row small queue-toolbar' }, pausedBadge, pauseBtn, cancelAllBtn);
  const el = h('div', { class: 'pane pane-queue' }, toolbar, empty, list);

  function paintPause() {
    pauseBtn.replaceChildren(icon(state.queuePaused ? '▶️' : '⏸️'), state.queuePaused ? ' Resume' : ' Pause');
    pauseBtn.classList.toggle('paused', state.queuePaused);
    pauseBtn.setAttribute('aria-pressed', String(state.queuePaused));
    pausedBadge.hidden = !state.queuePaused;
    pausedBadge.textContent = state.queuePaused ? '⏸ Queue paused' : '';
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
    return Array.from(list.querySelectorAll('li.task[data-queued="1"][data-id]'))
      .map((li) => li.getAttribute('data-id'))
      .filter(Boolean);
  }

  function paintOutput(runId) {
    const ref = previewRefs.get(runId);
    if (!ref) return;
    ref.pre.textContent = lastLines(state.outputs.get(runId) ?? '', PREVIEW_LINES);
  }

  function paintContext(ref) {
    const pct = contextPercent(ref.run.context_tokens, ref.run.context_window);
    ref.contextEl.textContent = pct !== null ? `${pct}% ctx` : '';
  }

  function previewFor(task, taskRuns) {
    const latest = taskRuns.find((run) => run.status === 'running') ?? taskRuns[0];
    if (!latest) return null;
    ensureRunOutput(latest.id);
    const pre = h('pre', { class: 'run-preview-text' }, lastLines(state.outputs.get(latest.id) ?? '', PREVIEW_LINES));
    const contextEl = h('span', { class: 'small muted' });
    const durationEl = latest.ended_at && latest.started_at
      ? h('span', { class: 'small muted' }, fmtDuration(latest.ended_at - latest.started_at))
      : latest.started_at
        ? h('span', { class: 'small muted', 'data-started': latest.started_at }, `${fmtDuration(Date.now() - latest.started_at)} elapsed`)
        : null;
    const ref = { pre, run: latest, contextEl };
    previewRefs.set(latest.id, ref);
    paintContext(ref);
    return h('details', {
      class: 'run-preview',
      open: task.status === 'running',
      title: `Run ${latest.id} · ${latest.status}`,
    },
      h('summary', {},
        icon('📜'), ` run ${latest.id.slice(0, 6)} `,
        statusBadge(latest.status),
        durationEl,
        contextEl,
      ),
      pre,
    );
  }

  function taskActions(task, label) {
    const actions = [];
    if (task.status === 'queued' || task.status === 'pending') {
      actions.push(h('button', {
        type: 'button',
        title: 'Stop this queued task before it starts',
        on: { click: () => call('task.stop', { id: task.id }).catch(fail) },
      }, icon('⏹'), ' Stop'));
    }
    if (task.status === 'failed' || task.status === 'stopped') {
      actions.push(h('button', {
        type: 'button',
        title: 'Retry this task (R)',
        'aria-label': `Retry ${shortText(label, 40)}`,
        on: { click: () => call('task.retry', { id: task.id }).catch(fail) },
      }, icon('🔄'), ' Retry'));
    }
    if (task.status !== 'running') {
      actions.push(h('button', {
        type: 'button',
        title: 'Remove this task from the lane',
        'aria-label': `Remove ${shortText(label, 40)}`,
        on: { click: () => call('task.remove', { id: task.id }).catch(fail) },
      }, icon('🗑'), ' Remove'));
    }
    if (task.status === 'queued' || task.status === 'pending') {
      actions.push(h('button', {
        class: 'drag-handle',
        type: 'button',
        title: 'Drag to reorder',
        'aria-label': `Drag ${shortText(label, 30)} to reorder`,
        draggable: true,
        on: {
          dragstart: (event) => {
            draggedId = task.id;
            event.dataTransfer?.setData('text/plain', task.id);
            if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
            event.currentTarget.closest('li.task')?.classList.add('dragging');
          },
          dragend: (event) => {
            event.currentTarget.closest('li.task')?.classList.remove('dragging');
            draggedId = null;
          },
        },
      }, icon('⋮⋮')));
    }
    return actions;
  }

  /** Done tasks: one selectable line. Detail stays one click away in the output pane. */
  function compactDoneRow(task) {
    const label = taskLabel(task) || task.kind || 'task';
    const iteration = task.iteration ?? 1;
    return h('div', { class: `task compact ${task.id === state.viewTaskId ? 'viewed' : ''}` },
      h('span', { class: 'status-dot done', 'aria-hidden': 'true' }),
      h('button', {
        class: 'task-main compact-main',
        type: 'button',
        title: label,
        on: { click: () => { state.viewTaskId = task.id; render(); } },
      },
        h('strong', { title: label }, shortText(label, 90)),
        task.plan_path ? h('span', { class: 'small muted compact-meta' }, task.plan_path) : null,
        iteration > 1 ? h('span', { class: 'small muted compact-meta' }, `iter ${iteration}`) : null,
      ),
      h('button', {
        type: 'button',
        class: 'compact-remove',
        title: 'Remove this task from the lane',
        'aria-label': `Remove ${shortText(label, 40)}`,
        on: { click: () => call('task.remove', { id: task.id }).catch(fail) },
      }, icon('🗑')),
    );
  }

  function taskRow(task, taskRuns, queuePos) {
    const label = taskLabel(task) || task.kind || 'task';
    const dispatchLocked = task.status === 'running' || task.status === 'done';
    const select = h('select', {
      'aria-label': `Dispatch for ${shortText(label, 40)}`,
      disabled: dispatchLocked,
      title: dispatchLocked
        ? `Dispatch is fixed while this task is ${task.status}`
        : 'Session dispatch for this task (used on start/retry)',
      on: { change: (event) => call('task.setDispatch', { id: task.id, dispatch: event.target.value }).catch(fail) },
    }, ...dispatchOptions(true));
    select.value = task.dispatch ?? 'continue';

    const retryHint = task.dispatch === 'fresh'
      ? 'Retry (R) starts a fresh session.'
      : 'Retry (R) resumes the session.';
    const errorText = task.error
      ? `${task.error} — ${task.status === 'stopped' ? 'Retry (R) to run it again.' : retryHint}`
      : (task.status === 'failed' || task.status === 'stopped')
        ? `${task.status} — ${task.status === 'stopped' ? 'Retry (R) to run it again.' : retryHint}`
        : null;

    // 3.3 Loop budget: show iteration with warning if > threshold
    const iteration = task.iteration ?? 1;
    const maxIterations = state.snapshot.limits?.maxIterations ?? 0;
    const iterationWarn = maxIterations > 0 && iteration >= maxIterations ? ' ⚠️' : '';

    // 3.4 Retry counters: count auto-retries from runs
    const autoRetryRuns = taskRuns.filter((r) =>
      r.status === 'failed' &&
      (r.error?.includes('auto-retry') || r.error?.includes('stall') || r.error?.includes('timeout'))
    ).length;
    const providerRetryRuns = taskRuns.filter((r) =>
      r.status === 'failed' && r.error?.includes('providerAutoRetry')
    ).length;

    const rowProps = {
      class: `task ${task.status}${task.id === state.viewTaskId ? ' viewed' : ''}`,
      'data-id': task.id,
    };
    if (task.status === 'queued' || task.status === 'pending') {
      rowProps['data-queued'] = '1';
      rowProps.on = {
        dragover: (event) => {
          if (!draggedId || draggedId === task.id) return;
          event.preventDefault();
          const source = Array.from(list.children).find((node) => node.dataset?.id === draggedId);
          const target = event.currentTarget;
          if (!source || !target || source === target || source.dataset.queued !== '1') return;
          const children = Array.from(list.children);
          if (children.indexOf(source) < children.indexOf(target)) {
            list.insertBefore(source, target.nextSibling);
          } else {
            list.insertBefore(source, target);
          }
        },
        drop: (event) => {
          event.preventDefault();
          if (!currentProjectId) return;
          const ids = reorderFromDom();
          if (ids.length) call('task.reorder', { projectId: currentProjectId, ids }).catch(fail);
        },
      };
    }

    return h('li', rowProps,
      h('button', {
        class: 'task-main',
        type: 'button',
        on: { click: () => { state.viewTaskId = task.id; render(); } },
      },
        task.kind === 'plan'
          ? h('span', { class: 'badge kind plan' }, icon('📋'), ' plan')
          : null,
        h('strong', { title: label }, shortText(label, 120)),
        statusBadge(task.status),
      ),
      h('div', { class: 'row small task-meta' },
        h('span', { class: 'muted' }, icon('📊'), ` ${taskRuns.length} run${taskRuns.length === 1 ? '' : 's'}`,
          state.snapshot.limits?.runListLimit && taskRuns.length >= state.snapshot.limits.runListLimit
            ? ` (newest ${state.snapshot.limits.runListLimit})`
            : ''),
        queuePos ? h('span', { class: 'muted' }, icon('⏳'), ` #${queuePos} in queue`) : null,
        task.plan_path ? h('span', { class: 'muted' }, icon('📄'), ` ${task.plan_path}`) : null,
        iteration > 1
          ? h('span', { class: iterationWarn ? 'warn' : 'muted' }, icon('🔁'), ` iteration ${iteration}${iterationWarn}`) : null,
        // 3.4 Retry counters
        (providerRetryRuns > 0 || autoRetryRuns > 0)
          ? h('span', { class: 'muted' }, icon('🔄'), ` retries: ${providerRetryRuns}p/${autoRetryRuns}s`) : null,
        select,
        ...taskActions(task, label),
      ),
      errorText ? h('span', { class: 'error small task-error' }, errorText) : null,
      previewFor(task, taskRuns),
    );
  }

  paintPause();

  return {
    el,
    focus() { list.focus?.(); },
    onOutput(runId) {
      paintOutput(runId);
    },
    onContext(runId) {
      const ref = previewRefs.get(runId);
      if (ref) paintContext(ref);
    },
    update(projectId, data) {
      currentProjectId = projectId;
      if (!state.queueKnown) {
        state.queueKnown = true;
        call('queue.state')
          .then((queue) => {
            state.queuePaused = Boolean(queue?.paused);
            paintPause();
          })
          .catch(() => {});
      }
      paintPause();
      const { tasks, queued, history, runs } = data;
      const running = tasks.filter((task) => task.status === 'running');
      const attention = history.filter((task) => task.status === 'failed' || task.status === 'stopped');
      const doneHistory = history.filter((task) => task.status === 'done');
      previewRefs.clear();
      const total = running.length + queued.length + history.length;
      empty.hidden = total > 0;
      toolbar.hidden = total === 0;
      cancelAllBtn.hidden = queued.length === 0;
      if (total === 0) {
        empty.replaceChildren(
          h('span', { class: 'emoji' }, '📋'),
          h('p', {}, 'No tasks yet — queue a plan or prompt.'),
          h('button', { class: 'small primary', type: 'button', on: { click: () => state.lane?.focusTab('add') } }, icon('➕'), ' Add task'),
        );
        list.replaceChildren();
        return;
      }
      const queueOrder = new Map(queued.map((task, index) => [task.id, index + 1]));
      const nodes = [];
      const runsFor = (task) => runs
        .filter((run) => run.task_id === task.id)
        .toSorted((left, right) => (right.started_at ?? 0) - (left.started_at ?? 0));
      if (running.length) {
        nodes.push(h('li', { class: 'task-group', role: 'presentation' }, icon('🏃'), ' Running'));
        for (const task of running) nodes.push(taskRow(task, runsFor(task), null));
      }
      if (queued.length) {
        nodes.push(h('li', { class: 'task-group', role: 'presentation' }, icon('⏳'), ' Queued (execution order)'));
        for (const task of queued) nodes.push(taskRow(task, runsFor(task), queueOrder.get(task.id)));
      }
      if (attention.length) {
        nodes.push(h('li', { class: 'task-group', role: 'presentation' }, icon('⚠️'), ' Needs attention'));
        for (const task of attention) nodes.push(taskRow(task, runsFor(task), null));
      }
      if (doneHistory.length) {
        nodes.push(h('li', { class: 'task-group history-group', role: 'presentation' },
          h('details', { class: 'history-details' },
            h('summary', {}, icon('🕘'), ` History · ${doneHistory.length} done`),
            h('div', { class: 'compact-list' }, ...doneHistory.map(compactDoneRow)),
          ),
        ));
      }
      list.replaceChildren(...nodes);
    },
    destroy() {
      previewRefs.clear();
      draggedId = null;
    },
  };
}
