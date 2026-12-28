import { TOAST_DEFAULT_DURATION } from '../shared/constants.js';
import { h, icon } from '../shared/dom.js';
import {
  state, dispatchOptions, call, fail, toast,
} from '../shared/state.js';

const PROGRESS_RULE = 'End your reply with one line: `Plan progress: <N>%` (estimated percentage of the plan completed so far).';

/** Canonical prompt loaded when a TODO file is picked (mirrors the backend plan prompt). */
function planPromptText(path) {
  return [
    `Complete the plan file ${path} in this repository.`,
    'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
    "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
    'Update the plan file as you go; mark it complete when nothing remains.',
    PROGRESS_RULE,
  ].join(' ');
}

export function createEnqueuePane({ onQueued } = {}) {
  let currentProjectId = null;
  let feedbackTimer = 0;
  let advanced = null;
  let advancedTouched = false;

  const dispatch = h('select', {
    'aria-label': 'Session dispatch',
    on: { change: (event) => { state.draft.dispatch = event.target.value; } },
  }, ...dispatchOptions(true));
  dispatch.value = state.draft.dispatch ?? 'continue';

  const planChips = h('div', { class: 'plan-chips', role: 'group', 'aria-label': 'TODO plans' });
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
    'aria-label': 'Task prompt',
    placeholder: 'Write a prompt, or load one from a TODO file or preset above, then edit it here…',
    rows: 6,
    value: state.draft.prompt ?? '',
    on: { input: (event) => { state.draft.prompt = event.target.value; } },
  });
  const linkedPlan = h('input', {
    'aria-label': 'Linked plan file (optional)',
    placeholder: 'No linked plan — free-form task',
    value: state.draft.planPath ?? '',
    on: {
      input: (event) => {
        state.draft.planPath = event.target.value;
        paintChips();
      },
      keydown: (event) => {
        // Enter here means "load this plan", not "queue whatever is (not) typed".
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          const path = linkedPlan.value.trim();
          if (path && !promptText.value.trim()) loadPlan(path);
          else paintChips();
        }
      },
    },
  });
  const feedback = h('p', { class: 'small muted queue-feedback', role: 'status', 'aria-live': 'polite' });
  const queueBtn = h('button', {
    class: 'primary queue-btn',
    type: 'submit',
    title: 'Queue this task (Ctrl+Enter)',
  }, icon('➕'), ' Queue task');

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
      }, TOAST_DEFAULT_DURATION);
    }
  }

  function setPromptText(text) {
    state.draft.prompt = text;
    if (promptText.value !== text) promptText.value = text;
  }

  function setLinkedPlan(path) {
    state.draft.planPath = path ?? '';
    if (linkedPlan.value !== (path ?? '')) linkedPlan.value = path ?? '';
    paintChips();
  }

  /** Load a TODO file as the task text and link the plan loop to it. */
  function loadPlan(path) {
    const file = String(path ?? '').trim();
    if (!file) return;
    state.draft.presetId = '';
    presetSelect.value = '';
    setLinkedPlan(file);
    setPromptText(planPromptText(file));
    setFeedback('');
    advanced.open = true;
  }

  function applyPreset(preset) {
    if (!preset) return;
    const firstTodo = currentInfo()?.todoFiles?.[0] ?? null;
    if (preset.needsPlan) {
      if (!state.draft.planPath.trim() && firstTodo) setLinkedPlan(firstTodo);
    } else {
      // A free-form preset is not plan-bound; unlink so it cannot accidentally
      // become a plan-loop task for a previously picked TODO file.
      setLinkedPlan('');
    }
    const plan = state.draft.planPath.trim() || firstTodo || 'TODO.md';
    setPromptText(String(preset.template ?? '').replaceAll('{{plan}}', plan));
    setFeedback('');
    // The select is a loader, not a mode: reset it so the prompt text owns
    // the state. Plan-bound presets reveal the linked-plan field.
    state.draft.presetId = '';
    presetSelect.value = '';
    if (preset.needsPlan) advanced.open = true;
  }

  function paintChips() {
    const todoFiles = currentInfo()?.todoFiles ?? [];
    if (!todoFiles.length) {
      planChips.replaceChildren(h('span', { class: 'small muted' }, 'No TODO files detected — type a prompt or a preset below.'));
      return;
    }
    const activePath = state.draft.planPath.trim();
    planChips.replaceChildren(...todoFiles.map((file) => h('button', {
      class: `chip plan-chip${activePath === file ? ' active' : ''}`,
      type: 'button',
      'aria-pressed': String(activePath === file),
      title: `Load ${file} as the task prompt`,
      on: { click: () => loadPlan(file) },
    }, icon('📝'), ` ${file}`)));
  }

  function submit() {
    if (!currentProjectId) return;
    const prompt = promptText.value.trim();
    if (!prompt) {
      setFeedback('Load a TODO file or preset, or write a prompt first.', 'error');
      promptText.focus();
      return;
    }
    const planPathValue = state.draft.planPath.trim() || undefined;
    call('task.addPrompt', {
      projectId: currentProjectId,
      prompt,
      planPath: planPathValue,
      dispatch: dispatch.value,
    }).then(() => {
      setPromptText('');
      state.draft.presetId = '';
      presetSelect.value = '';
      state.notice = '';
      setFeedback(planPathValue ? `Queued task for ${planPathValue}` : 'Queued task');
      toast(planPathValue ? `Task queued for ${planPathValue}` : 'Task queued', 'success');
      onQueued?.();
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : String(error), 'error');
      fail(error);
    });
  }

  // Session dispatch + linked plan are one-time settings for most tasks;
  // progressive disclosure keeps the common path to prompt → Queue task.
  advanced = h('details', { class: 'compose-advanced stack tight' },
    h('summary', {
      on: { click: () => { advancedTouched = true; } },
    }, 'Session & plan loop'),
    h('div', { class: 'row compose-session' },
      h('span', { class: 'small muted', 'aria-hidden': 'true' }, 'Session'),
      dispatch,
    ),
    h('p', { class: 'small muted' }, 'Continue keeps the session, fresh starts a new one, fork branches it.'),
    h('div', { class: 'linked-plan-row' },
      h('label', { class: 'small muted', for: 'linked-plan-input' }, 'Linked plan (optional)'),
      linkedPlan,
      h('span', { class: 'small muted' }, 'Linked plans auto-continue session-by-session until progress reports 100%.'),
    ),
  );

  const form = h('form', {
    class: 'stack tight compose-form',
    on: { submit: (event) => { event.preventDefault(); submit(); } },
  },
    h('div', { class: 'side-group' }, 'Start from a TODO file'),
    planChips,
    h('div', { class: 'side-group' }, '…or load a preset'),
    presetSelect,
    h('div', { class: 'side-group' }, 'Task prompt (edit freely)'),
    promptText,
    advanced,
    h('div', { class: 'action-row compose-actions' },
      feedback,
      queueBtn,
    ),
  );
  linkedPlan.id = 'linked-plan-input';

  const el = h('div', { class: 'pane pane-add' }, form);

  paintChips();

  return {
    el,
    focus() {
      promptText.focus();
    },
    loadFromPlan(path) {
      loadPlan(path);
      promptText.focus();
    },
    update(projectId) {
      currentProjectId = projectId;
      paintChips();
      presetSelect.replaceChildren(
        h('option', { value: '' }, '✨ Preset prompt…'),
        ...state.presets.map((preset) => h('option', { value: preset.id }, `✨ ${preset.name}`)),
      );
      presetSelect.value = state.presets.some((preset) => preset.id === state.draft.presetId)
        ? state.draft.presetId
        : '';
      if (state.draft.presetId && !presetSelect.value) state.draft.presetId = '';
      dispatch.value = state.draft.dispatch ?? 'continue';
      if (!advancedTouched) {
        advanced.open = Boolean(state.draft.planPath.trim()) || dispatch.value !== 'continue';
      }
      if (linkedPlan.value !== (state.draft.planPath ?? '')) linkedPlan.value = state.draft.planPath ?? '';
      if (promptText.value !== (state.draft.prompt ?? '')) promptText.value = state.draft.prompt ?? '';
    },
    destroy() {
      if (feedbackTimer) clearTimeout(feedbackTimer);
      feedbackTimer = 0;
    },
  };
}
