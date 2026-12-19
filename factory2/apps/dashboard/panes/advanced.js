import { h, state, icon, currentProject, call, fail, fmtDuration } from '../shared/state.js';
import { fillModelSelect, modelSelect, modelHintNode } from '../shared/state.js';

export function createAdvancedPane() {
  const select = modelSelect(currentProject(laneDock?.projectId));
  const modelNote = h('span', { class: 'small muted' });
  const limits = h('div', { class: 'small muted limits' });
  const el = h('div', { class: 'pane pane-side pane-advanced' },
    h('div', { class: 'side-group' }, icon('🧠'), ' Model preference'),
    select,
    modelNote,
    h('div', { class: 'row' },
      h('a', { class: 'small', href: '#/models' }, icon('⚙️'), ' Manage model queue ', h('kbd', { class: 'key key-models' }, 'M'), ' →'),
    ),
    h('p', { class: 'small muted' },
      'Auto uses the next ready model in the queue. A specific model is tried first; if it fails, it cools down and the next ready model takes over.'),
    h('div', { class: 'side-group' }, icon('🔗'), ' Session'),
    h('div', { class: 'row' },
      h('button', {
        on: { click: () => {
          if (laneDock) call('project.clearSession', { id: laneDock.projectId }).catch(fail);
        } },
      }, icon('🧹'), ' Clear session'),
    ),
    h('div', { class: 'side-group' }, icon('⏱️'), ' Limits'),
    limits,
  );
  return {
    el,
    update(projectId) {
      const project = currentProject(projectId);
      if (!project) return;
      const snap = state.snapshot;
      if (document.activeElement !== select) fillModelSelect(select, project);
      else select.value = project.model ?? '';
      modelNote.replaceChildren(h('span', {}, ...modelHintNode(project)));
      limits.textContent = snap.limits
        ? [
          `timeouts: first output ${Math.round(snap.limits.firstOutputMs / 1000)}s · stall ${Math.round(snap.limits.stallMs / 1000)}s · total ${Math.round(snap.limits.totalMs / 1000)}s`,
          `plan loop: ${snap.limits.autoContinue ? 'on' : 'off'} · report 100% → stop · no report → assume complete + warn`,
          `fresh session above ${snap.limits.contextThresholdPercent}% context (window lookup in opencode, fallback ${snap.limits.contextWindowTokens} tokens)`,
          `continue prompt "${snap.limits.continuePrompt}" · max iterations ${snap.limits.maxIterations === 0 ? 'unlimited' : snap.limits.maxIterations}`,
        ].join('\n')
        : '';
    },
  };
}