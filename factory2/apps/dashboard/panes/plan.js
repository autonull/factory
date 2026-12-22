import { h, icon } from '../shared/dom.js';
import { state, call, toast, fail, planOptions } from '../shared/state.js';

export function createPlanPane() {
  let currentProjectId = null;
  let loadedProjectId = null;
  let loadedPath = null;
  let original = '';
  let filesSig = '';
  let loadingKey = null;

  const select = h('select', {
    class: 'plan-select',
    'aria-label': 'Select plan file',
    on: { change: (event) => { state.selectedPlan = event.target.value; loadPlan(event.target.value); } },
  });
  const reloadBtn = h('button', {
    class: 'small',
    type: 'button',
    title: 'Reload plan from disk',
    on: { click: () => loadPlan(select.value, true) },
  }, icon('🔄'), ' Reload');
  const saveBtn = h('button', {
    class: 'small primary',
    type: 'button',
    title: 'Save changes to plan file',
    on: { click: () => savePlan() },
  }, icon('💾'), ' Save');
  const queueBtn = h('button', {
    class: 'small primary',
    type: 'button',
    title: 'Queue the selected plan file',
    on: { click: () => queuePlan() },
  }, icon('➕'), ' Queue plan');
  const statusEl = h('span', { class: 'plan-status small muted', role: 'status', 'aria-live': 'polite' });
  const content = h('textarea', {
    class: 'plan-content',
    spellcheck: 'false',
    'aria-label': 'Plan content',
    placeholder: 'Select a plan file to load its contents…',
  });
  const el = h('div', { class: 'pane pane-plan' },
    h('div', { class: 'row small plan-toolbar' }, select, reloadBtn, saveBtn, queueBtn),
    statusEl,
    h('div', { class: 'plan-editor' }, content),
  );

  function setStatus(message, isError = false) {
    statusEl.textContent = message;
    statusEl.classList.toggle('error', isError);
  }

  async function loadPlan(path = select.value, force = false) {
    if (!currentProjectId) return;
    if (!path) {
      setStatus('Pick a plan file.');
      return;
    }
    if (!force && loadedProjectId === currentProjectId && loadedPath === path && original !== content.value) {
      setStatus('Unsaved changes — use Reload to discard.');
      return;
    }
    const key = `${currentProjectId}:${path}`;
    if (!force && loadingKey === key) return;
    loadingKey = key;
    setStatus('Loading…');
    try {
      const res = await call('project.readFile', { id: currentProjectId, path });
      const text = res.content ?? '';
      content.value = text;
      original = text;
      loadedPath = path;
      loadedProjectId = currentProjectId;
      setStatus(`Loaded ${path} (${text.length} chars)`);
    } catch (error) {
      setStatus(`Error: ${error instanceof Error ? error.message : String(error)}`, true);
    } finally {
      if (loadingKey === key) loadingKey = null;
    }
  }

  async function savePlan() {
    if (!currentProjectId) return;
    const path = select.value;
    if (!path) {
      setStatus('Pick a plan file first.', true);
      return;
    }
    const next = content.value;
    if (next === original) {
      setStatus('No changes');
      return;
    }
    setStatus('Saving…');
    try {
      await call('project.writeFile', { id: currentProjectId, path, content: next });
      original = next;
      loadedPath = path;
      loadedProjectId = currentProjectId;
      setStatus(`Saved ${path}`);
      toast('Plan saved', 'success');
    } catch (error) {
      setStatus(`Error: ${error instanceof Error ? error.message : String(error)}`, true);
    }
  }

  async function queuePlan() {
    if (!currentProjectId) return;
    const path = select.value;
    if (!path) {
      setStatus('Pick a plan file first.', true);
      return;
    }
    if (content.value !== original) {
      setStatus('Save changes first — the runner reads the file on disk.', true);
      return;
    }
    try {
      await call('task.add', {
        projectId: currentProjectId,
        path,
        dispatch: state.draft.dispatch ?? 'continue',
      });
      setStatus(`Queued ${path}`);
      toast(`Plan queued: ${path}`, 'success');
      state.lane?.setTab('tasks');
    } catch (error) {
      setStatus(`Error: ${error instanceof Error ? error.message : String(error)}`, true);
      fail(error);
    }
  }

  return {
    el,
    focus() {
      content.focus();
    },
    update(projectId) {
      if (currentProjectId !== projectId) {
        currentProjectId = projectId;
        loadedProjectId = null;
        loadedPath = null;
        original = '';
        content.value = '';
        filesSig = '';
        loadingKey = null;
        setStatus('');
      }
      const info = state.info?.projectId === projectId ? state.info : null;
      const todoFiles = info?.todoFiles ?? [];
      const sig = todoFiles.join('\n');
      if (sig !== filesSig) {
        filesSig = sig;
        select.replaceChildren(...planOptions(todoFiles));
      }
      const previous = select.value;
      let wanted = todoFiles.includes(previous) ? previous : '';
      if (!wanted) {
        const draftPlan = state.draft.planPath.trim();
        if (todoFiles.includes(draftPlan)) wanted = draftPlan;
        else if (todoFiles.includes(state.selectedPlan)) wanted = state.selectedPlan;
        else if (todoFiles.length) wanted = todoFiles[0];
      }
      if (select.value !== wanted) select.value = wanted;
      if (wanted && (loadedProjectId !== projectId || !loadedPath)) {
        loadPlan(wanted);
      }
    },
  };
}
