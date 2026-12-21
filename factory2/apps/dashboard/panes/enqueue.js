import { h, state, icon, DISPATCHES, dispatchOptions, taskLabel, call, fail, toast, laneData, fmtDuration, render } from '../shared/state.js';

export function createEnqueuePane() {
  let currentProjectId = null;
  const dispatch = h('select', {
    'aria-label': 'Session dispatch',
    on: { change: (event) => { state.draft.dispatch = event.target.value; } },
  }, ...dispatchOptions(true));
  dispatch.value = state.draft.dispatch;

  const planSelect = h('select', {
    'aria-label': 'Plan file',
    value: state.draft.planPath,
    on: { change: (event) => {
      state.draft.planPath = event.target.value;
      const preset = state.presets.find((item) => item.id === state.draft.presetId);
      if (preset?.needsPlan) applyPreset(preset);
      render();
    } },
  });
  const planPath = h('input', {
    'aria-label': 'Plan file path (custom)',
    placeholder: 'TODO12.md',
    value: state.draft.planPath,
    on: { input: (event) => { state.draft.planPath = event.target.value; } },
  });
  const addPlan = h('form', {
    class: 'add-row add-plan',
    on: { submit: (event) => {
      event.preventDefault();
      const path = planPath.value.trim();
      if (!path || !currentProjectId) return;
      call('task.add', { projectId: currentProjectId, path, dispatch: dispatch.value }).then(() => {
        state.draft.planPath = '';
        planPath.value = '';
        state.notice = '';
      }).catch(fail);
    } },
  }, planPath, h('button', { type: 'submit' }, icon('➕'), ' Queue plan'));

  const promptText = h('textarea', {
    'aria-label': 'Prompt',
    placeholder: 'Ask the model to do something…',
    rows: 3,
    value: state.draft.prompt,
    on: { input: (event) => { state.draft.prompt = event.target.value; } },
  });
  const applyPreset = (preset) => {
    if (!preset) return;
    const plan = state.draft.planPath.trim() || 'TODO.md';
    state.draft.prompt = preset.template.replaceAll('{{plan}}', plan);
    promptText.value = state.draft.prompt;
  };
  const presetSelect = h('select', {
    'aria-label': 'Prompt preset',
    on: { change: (event) => {
      const preset = state.presets.find((item) => item.id === event.target.value);
      state.draft.presetId = preset?.id ?? '';
      applyPreset(preset);
    } },
  });
  const addPrompt = h('form', {
    class: 'add-row add-prompt',
    on: { submit: (event) => {
      event.preventDefault();
      const prompt = promptText.value.trim();
      if (!prompt || !currentProjectId) return;
      call('task.addPrompt', {
        projectId: currentProjectId,
        prompt,
        planPath: state.draft.planPath.trim() || undefined,
        dispatch: dispatch.value,
      }).then(() => {
        state.draft.prompt = '';
        state.draft.presetId = '';
        promptText.value = '';
        presetSelect.value = '';
        state.notice = '';
      }).catch(fail);
    } },
  }, promptText, h('button', { type: 'submit' }, icon('➕'), ' Queue prompt'));

  const el = h('div', { class: 'pane pane-side pane-enqueue' },
    h('div', { class: 'side-group' }, icon('🔗'), ' Session'),
    dispatch,
    h('div', { class: 'side-group' }, icon('📝'), ' Plan'),
    planSelect,
    addPlan,
    h('div', { class: 'side-group' }, icon('✨'), ' Preset'),
    presetSelect,
    h('div', { class: 'side-group' }, icon('💬'), ' Prompt'),
    addPrompt,
  );
  return {
    el,
    focus() {
      planPath.focus();
      planPath.select?.();
    },
    update(projectId) {
      currentProjectId = projectId;
      const info = state.info?.projectId === projectId ? state.info : null;
      const todoFiles = info?.todoFiles ?? [];
      planSelect.replaceChildren(
        h('option', { value: '' }, '📝 Select plan…'),
        ...todoFiles.map((file) => h('option', { value: file }, file)),
      );
      planSelect.value = state.draft.planPath;
      presetSelect.replaceChildren(
        h('option', { value: '' }, '✨ Preset prompt…'),
        ...state.presets.map((preset) => h('option', { value: preset.id }, `✨ ${preset.name}`)),
      );
      presetSelect.value = state.draft.presetId;

      const { tasks } = laneData(projectId);
      const lastPlanTask = tasks.toReversed().find(t => t.kind === 'plan' && t.status === 'done');
      if (lastPlanTask && state.draft.dispatch !== 'continue') {
        state.draft.dispatch = 'continue';
      }
      dispatch.value = state.draft.dispatch;

      if (planPath.value !== state.draft.planPath) planPath.value = state.draft.planPath;
      if (promptText.value !== state.draft.prompt) promptText.value = state.draft.prompt;
    },
  };
}