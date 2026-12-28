import { h, icon } from '../shared/dom.js';
import {
  state, currentProject, call, fail, toast, modelHintNode,
} from '../shared/state.js';

function seconds(ms) {
  return ms === undefined || ms === null ? '—' : `${Math.round(ms / 1000)}s`;
}

export function createAdvancedPane() {
  let currentProjectId = null;

  // Model preference has one canonical control: the lane header selector
  // (needed mid-run). Settings only summarizes it — no second selector.
  const modelSummaryEl = h('p', { class: 'small model-pref-summary' });
  const modelNote = h('span', { class: 'small muted model-hint' });
  const limits = h('div', { class: 'small muted limits' });
  const clearSessionBtn = h('button', {
    type: 'button',
    title: 'Forget the stored session so the next run starts fresh',
    on: {
      click: () => {
        if (!currentProjectId) return;
        if (!confirm('Clear this lane\'s session? The next run starts fresh.')) return;
        call('project.clearSession', { id: currentProjectId }).then(() => toast('Session cleared', 'info')).catch(fail);
      },
    },
  }, icon('🧹'), ' Clear session');

  const removeLaneBtn = h('button', {
    class: 'small danger',
    type: 'button',
    title: 'Remove this lane and its tasks from the dashboard',
    on: {
      click: () => {
        if (!currentProjectId) return;
        const project = currentProject(currentProjectId);
        const name = project?.name ?? currentProjectId;
        if (!confirm(`Remove lane "${name}"? This stops active runs and deletes its tasks, runs, and model preference.`)) return;
        const id = currentProjectId;
        call('project.remove', { id }).then(() => {
          state.viewTaskId = null;
          state.draft.planPath = '';
          state.selectedPlan = '';
          state.info = null;
          location.hash = '#/';
          toast(`Lane "${name}" removed`, 'success');
        }).catch(fail);
      },
    },
  }, icon('🗑'), ' Remove lane');

  const el = h('div', { class: 'pane pane-settings stack' },
    h('section', { class: 'settings-section stack tight' },
      h('div', { class: 'side-group' }, icon('🧠'), ' Model preference'),
      modelSummaryEl,
      modelNote,
      h('p', { class: 'small muted' },
        'Change it in the lane header. Auto uses the next ready model; a specific model is tried first, then the queue takes over.'),
      h('a', { class: 'small', href: '#/models' }, icon('⚙️'), ' Manage model queue ', h('kbd', { class: 'key key-models' }, 'M'), ' →'),
    ),
    h('section', { class: 'settings-section stack tight' },
      h('div', { class: 'side-group' }, icon('🔗'), ' Session'),
      h('div', { class: 'row' }, clearSessionBtn),
      h('p', { class: 'small muted' }, 'Clearing the session makes the next dispatch continue start a new session.'),
    ),
    h('section', { class: 'settings-section stack tight' },
      h('div', { class: 'side-group' }, icon('⏱️'), ' Limits'),
      limits,
    ),
    h('section', { class: 'settings-section stack tight danger-zone' },
      h('div', { class: 'side-group' }, icon('🗑'), ' Danger zone'),
      h('p', { class: 'small muted' }, 'Removing a lane cannot be undone.'),
      h('div', { class: 'row' }, removeLaneBtn),
    ),
  );

  return {
    el,
    focus() {
      clearSessionBtn.focus();
    },
    update(projectId) {
      currentProjectId = projectId;
      const project = currentProject(projectId);
      if (!project) return;
      modelSummaryEl.replaceChildren(icon('🧠'), ` Preference: ${project.model ?? 'Auto (queue)'}`);
      modelNote.replaceChildren(...modelHintNode(project));
      const l = state.snapshot.limits;
      const kv = (key, value) => h('div', { class: 'kv-row' },
        h('span', { class: 'kv-key' }, key),
        h('span', { class: 'kv-value' }, value),
      );
      limits.replaceChildren(...(l ? [
        kv('Timeouts', `first ${seconds(l.firstOutputMs)} · stall ${seconds(l.stallMs)} · total ${seconds(l.totalMs)}`),
        kv('Plan loop', `${l.autoContinue ? 'on' : 'off'} · 100% → stop · no report → assume complete + warn`),
        kv('Fresh session', `above ${l.contextThresholdPercent ?? '—'}% context`),
        kv('Context window', `fallback ${l.contextWindowTokens ?? '—'} tokens`),
        kv('Continue prompt', `"${l.continuePrompt ?? ''}"`),
        kv('Max iterations', l.maxIterations === 0 ? 'unlimited' : String(l.maxIterations ?? '—')),
      ] : [h('span', {}, 'Limits unavailable.')]));
    },
  };
}
