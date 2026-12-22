import { h, icon } from '../shared/dom.js';
import {
  state, dispatchOptions, call, fail, toast,
} from '../shared/state.js';

export function createEnqueuePane({ onQueued } = {}) {
  let currentProjectId = null;
  let feedbackTimer = 0;

  const dispatch = h('select', {
    'aria-label': 'Session dispatch',
    on: { change: (event) => { state.draft.dispatch = event.target.value; } },
  }, ...dispatchOptions(true));
  dispatch.value = state.draft.dispatch ?? 'continue';

  const planChips = h('div', { class: 'plan-chips', role: 'group', 'aria-label': 'TODO plans' });
  const planPath = h('input', {
    'aria-label': 'Plan file path',
    placeholder: 'TODO12.md (or pick a chip above)',
    value: state.draft.planPath ?? '',
    on: {
      input: (event) => {
        state.draft.planPath = event.target.value;
        paintChips();
        syncPresetForPlan();
      },
    },
  });

  const presetSelect = h('select', {
    'aria-label': 'Prompt preset',
    on: {
      change: (event) => {
        const preset = state.presets.find((item) => item.id === event.target.value);
        state.draft.presetId = preset?.id ?? '';
        applyPreset(preset);
      },
    },
  });
  const promptText = h('textarea', {
    'aria-label': 'Prompt',
    placeholder: 'Ask the model to do something…',
    rows: 5,
    value: state.draft.prompt ?? '',
    on: { input: (event) => { state.draft.prompt = event.target.value; } },
  });
  const feedback = h('p', { class: 'small muted queue-feedback', role: 'status', 'aria-live': 'polite' });

  function currentInfo() {
    return state.info?.projectId === currentProjectId ? state.info : null;
  }

  function setFeedback(message, tone = '') {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedback.textContent = message;
    feedback.className = `small queue-feedback${tone ? ` ${tone}` : ''}`;
    if (message) {
      feedbackTimer = setTimeout(() => {
        if (feedback.textContent === message) feedback.textContent = '';
      }, 3000);
    }
  }

  function applyPreset(preset) {
    if (!preset) return;
    const plan = state.draft.planPath.trim() || currentInfo()?.todoFiles?.[0] || 'TODO.md';
    state.draft.prompt = String(preset.template ?? '').replaceAll('{{plan}}', plan);
    if (promptText.value !== state.draft.prompt) promptText.value = state.draft.prompt;
  }

  function syncPresetForPlan() {
    if (!state.draft.presetId) return;
    const preset = state.presets.find((item) => item.id === state.draft.presetId);
    if (preset) applyPreset(preset);
  }

  function paintChips() {
    const todoFiles = currentInfo()?.todoFiles ?? [];
    if (!todoFiles.length) {
      planChips.replaceChildren(h('span', { class: 'small muted' }, 'No TODO files detected in this repo.'));
      return;
    }
    const activePath = state.draft.planPath.trim();
    planChips.replaceChildren(...todoFiles.map((file) => h('button', {
      class: `chip plan-chip${activePath === file ? ' active' : ''}`,
      type: 'button',
      'aria-pressed': String(activePath === file),
      title: file,
      on: {
        click: () => {
          state.draft.planPath = file;
          planPath.value = file;
          paintChips();
          syncPresetForPlan();
          setFeedback('');
        },
      },
    }, icon('📝'), ` ${file}`)));
  }

  function submitPlan() {
    if (!currentProjectId) return;
    const path = (planPath.value.trim() || state.draft.planPath.trim());
    if (!path) {
      setFeedback('Enter a plan path or choose a TODO chip.', 'error');
      return;
    }
    call('task.add', {
      projectId: currentProjectId,
      path,
      dispatch: dispatch.value,
    }).then(() => {
      state.draft.planPath = '';
      planPath.value = '';
      paintChips();
      state.notice = '';
      setFeedback(`Queued plan: ${path}`);
      toast(`Plan queued: ${path}`, 'success');
      onQueued?.();
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : String(error), 'error');
      fail(error);
    });
  }

  function submitPrompt() {
    if (!currentProjectId) return;
    const prompt = promptText.value.trim();
    if (!prompt) {
      setFeedback('Write a prompt before queueing.', 'error');
      return;
    }
    const planPathValue = state.draft.planPath.trim() || undefined;
    call('task.addPrompt', {
      projectId: currentProjectId,
      prompt,
      planPath: planPathValue,
      dispatch: dispatch.value,
    }).then(() => {
      state.draft.prompt = '';
      state.draft.presetId = '';
      promptText.value = '';
      presetSelect.value = '';
      state.notice = '';
      setFeedback(planPathValue ? `Queued prompt for ${planPathValue}` : 'Queued prompt');
      toast('Prompt queued', 'success');
      onQueued?.();
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : String(error), 'error');
      fail(error);
    });
  }

  const planForm = h('form', {
    class: 'stack tight add-plan',
    on: { submit: (event) => { event.preventDefault(); submitPlan(); } },
  },
    h('div', { class: 'side-group' }, icon('📝'), ' Plan'),
    planChips,
    h('div', { class: 'plan-input-row' }, planPath),
  );

  const promptForm = h('form', {
    class: 'stack tight add-prompt',
    on: { submit: (event) => { event.preventDefault(); submitPrompt(); } },
  },
    h('div', { class: 'side-group' }, icon('✨'), ' Preset'),
    presetSelect,
    h('div', { class: 'side-group' }, icon('💬'), ' Prompt'),
    promptText,
  );

  const actionRow = h('div', { class: 'action-row' },
    h('button', { class: 'primary', type: 'button', on: { click: submitPlan } }, icon('➕'), ' Queue plan'),
    h('button', { class: 'primary', type: 'button', on: { click: submitPrompt } }, icon('💬'), ' Queue prompt'),
  );

  const el = h('div', { class: 'pane pane-add' },
    h('div', { class: 'side-group' }, icon('🔗'), ' Session'),
    dispatch,
    h('p', { class: 'small muted' }, 'Continue keeps the session, fresh starts a new one, fork branches it.'),
    planForm,
    promptForm,
    actionRow,
    feedback,
  );

  paintChips();

  return {
    el,
    focus() {
      planPath.focus();
      planPath.select?.();
    },
    update(projectId) {
      currentProjectId = projectId;
      paintChips();
      const presetOptions = [
        h('option', { value: '' }, '✨ Preset prompt…'),
        ...state.presets.map((preset) => h('option', { value: preset.id }, `✨ ${preset.name}`)),
      ];
      presetSelect.replaceChildren(...presetOptions);
      presetSelect.value = state.presets.some((preset) => preset.id === state.draft.presetId)
        ? state.draft.presetId
        : '';
      if (state.draft.presetId && !presetSelect.value) state.draft.presetId = '';
      dispatch.value = state.draft.dispatch ?? 'continue';
      if (planPath.value !== (state.draft.planPath ?? '')) planPath.value = state.draft.planPath ?? '';
      if (promptText.value !== (state.draft.prompt ?? '')) promptText.value = state.draft.prompt ?? '';
    },
    destroy() {
      if (feedbackTimer) clearTimeout(feedbackTimer);
      feedbackTimer = 0;
    },
  };
}
