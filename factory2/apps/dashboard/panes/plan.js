import { h, state, laneDock, icon, call, fail, toast, laneData, fmtDuration } from '../shared/state.js';

export function createPlanPane() {
  const select = h('select', {
    class: 'plan-select',
    'aria-label': 'Select plan file',
    on: { change: (e) => { state.selectedPlan = e.target.value; loadPlan(); } },
  });
  const content = h('pre', { class: 'plan-content', contentEditable: 'true', spellcheck: 'false', 'aria-label': 'Plan content' });
  const saveBtn = h('button', {
    class: 'small',
    title: 'Save changes to plan file',
    on: { click: () => savePlan() },
  }, icon('💾'), ' Save');
  const refreshBtn = h('button', {
    class: 'small',
    title: 'Reload plan from disk',
    on: { click: () => loadPlan() },
  }, icon('🔄'), ' Reload');
  const statusEl = h('span', { class: 'plan-status small muted' });

  const el = h('div', { class: 'pane pane-side pane-plan' },
    h('div', { class: 'row small' }, select, saveBtn, refreshBtn, statusEl),
    h('div', { class: 'plan-editor' }, content),
  );

  async function loadPlan() {
    const planPath = select.value;
    if (!planPath || !laneDock) return;
    statusEl.textContent = 'Loading…';
    try {
      const res = await call('project.readFile', { id: laneDock.projectId, path: planPath });
      content.textContent = res.content ?? '';
      content.dataset.original = res.content ?? '';
      statusEl.textContent = `Loaded ${planPath} (${(res.content?.length ?? 0)} chars)`;
    } catch (error) {
      statusEl.textContent = `Error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  async function savePlan() {
    const planPath = select.value;
    if (!planPath || !laneDock) return;
    const newContent = content.textContent;
    if (newContent === content.dataset.original) {
      statusEl.textContent = 'No changes';
      return;
    }
    statusEl.textContent = 'Saving…';
    try {
      await call('project.writeFile', { id: laneDock.projectId, path: planPath, content: newContent });
      content.dataset.original = newContent;
      statusEl.textContent = `Saved ${planPath}`;
      toast('Plan saved', 'success');
    } catch (error) {
      statusEl.textContent = `Error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  return {
    el,
    update(projectId) {
      const info = state.info?.projectId === projectId ? state.info : null;
      const todoFiles = info?.todoFiles ?? [];
      select.replaceChildren(
        h('option', { value: '' }, '📝 Select plan…'),
        ...todoFiles.map((file) => h('option', { value: file }, file)),
      );
      if (state.selectedPlan && todoFiles.includes(state.selectedPlan)) {
        select.value = state.selectedPlan;
        loadPlan();
      } else {
        select.value = '';
        content.textContent = '';
        content.dataset.original = '';
        statusEl.textContent = '';
      }
    },
  };
}