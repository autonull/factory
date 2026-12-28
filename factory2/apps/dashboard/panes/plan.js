import { h, icon } from '../shared/dom.js';
import { state, call, toast, planOptions, shortText } from '../shared/state.js';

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
  const openAddBtn = h('button', {
    class: 'small primary',
    type: 'button',
    title: 'Open the Add task composer with this plan loaded',
    on: { click: () => openInAddTask() },
  }, icon('➕'), ' Open in Add task');
  const statusEl = h('span', { class: 'plan-status small muted', role: 'status', 'aria-live': 'polite' });
  const progressEl = h('div', { class: 'row small plan-progress-row' });
  const content = h('textarea', {
    class: 'plan-content',
    spellcheck: 'false',
    'aria-label': 'Plan content',
    placeholder: 'Select a plan file to load its contents…',
  });
  const el = h('div', { class: 'pane pane-plan' },
    h('div', { class: 'row small plan-toolbar' }, select, reloadBtn, saveBtn, openAddBtn),
    statusEl,
    progressEl,
    h('div', { class: 'plan-editor' }, content),
  );

  function setStatus(message, isError = false) {
    statusEl.textContent = message;
    statusEl.classList.toggle('error', isError);
  }

  /** Progress from the loaded editor text (selected file, incl. unsaved edits). */
  function refreshProgress() {
    const text = content.value;
    const marker = /factory:\s*progress:\s*(\d{1,3})\s*%/i.exec(text);
    const items = [...text.matchAll(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/gm)]
      .map((match) => ({ done: match[1].toLowerCase() === 'x', text: match[2].trim() }));
    if (!marker && !items.length) {
      progressEl.replaceChildren(h('span', { class: 'muted' }, 'No checkbox progress detected in this plan yet.'));
      return;
    }
    const done = items.filter((item) => item.done).length;
    const percent = marker ? Number(marker[1]) : Math.round((done / items.length) * 100);
    const next = items.find((item) => !item.done);
    progressEl.replaceChildren(
      h('span', { class: 'plan-progress' }, icon('📈'), ` ${percent}%`),
      items.length ? h('span', { class: 'plan-progress' }, icon('📋'), ` ${done}/${items.length} done`) : null,
      next
        ? h('span', { class: 'muted', title: next.text }, 'next: ', shortText(next.text, 60))
        : h('span', { class: 'muted' }, 'all items checked'),
    );
  }
  content.addEventListener('input', refreshProgress);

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
      refreshProgress();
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

  function openInAddTask() {
    const path = select.value;
    if (!path) {
      setStatus('Pick a plan file first.', true);
      return;
    }
    if (content.value !== original) {
      setStatus('Unsaved edits in this editor are not included — the composer loads the file from disk.');
    }
    // All queueing goes through the one composer; it loads this plan's
    // prompt text (editable) linked to the file.
    state.lane?.openAddTask?.(null, { planPath: path });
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
      refreshProgress();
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
