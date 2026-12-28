// Model selection, readiness hints, and the lane model picker.
// Reads the live `state` object; all functions are pure in `state`/`now`.
import { state } from './state.js';
import {
  isCooling, coolingLeft, modelAvailability, contextFraction, contextPercent,
  dispatchLabel, shortText, queueSummaryFromModels,
} from './helpers.js';
import { h, icon } from './dom.js';

export function listModels() {
  return state.snapshot.models ?? [];
}
export function queueSummary(now = Date.now()) {
  return queueSummaryFromModels(listModels(), now);
}
export function modelSummary(project) {
  const { models, ready, cooling, disabled } = queueSummary();
  const now = Date.now();
  const preferred = project?.model ? models.find((model) => model.identifier === project.model) ?? null : null;
  const preferredCooling = Boolean(preferred?.enabled && isCooling(preferred, now));
  const preferredReady = Boolean(preferred?.enabled && !preferredCooling);
  const sortedCooling = cooling.toSorted((a, b) => (a.cooldown_until ?? 0) - (b.cooldown_until ?? 0));
  const next = ready[0] ?? sortedCooling[0] ?? null;
  return {
    preferred,
    preferredReady,
    preferredCooling,
    preferredDisabled: Boolean(preferred && !preferred.enabled),
    ready,
    cooling,
    disabled,
    next: next?.identifier,
    waitingFor: next?.identifier ?? 'none',
  };
}
function stateNode(value) {
  if (value === 'ready') return h('span', {}, 'ready');
  if (value === 'cooling') return h('span', { class: 'warn' }, 'cooling');
  return h('span', { class: 'muted' }, 'disabled');
}
export function modelHintNode(project) {
  if (!project?.model) {
    const summary = modelSummary(project);
    const enabledCount = summary.ready.length + summary.cooling.length;
    if (listModels().length === 0) return [icon('⚙️'), ' no models configured — open Models (M)'];
    if (enabledCount === 0) return [icon('⛔'), ' no model enabled — open Models (M)'];
    if (summary.ready.length === 0 && summary.cooling.length > 0) {
      return [icon('⏳'), ` all enabled models cooling down · next ${summary.waitingFor}`];
    }
    if (enabledCount < 2) {
      return [icon('⚠️'), ` only ${enabledCount} enabled model — a provider failure has no fallback. Add one in Models (M).`];
    }
    return [];
  }
  const summary = modelSummary(project);
  if (summary.preferredReady) return [];
  if (!summary.preferred) {
    return [icon('⚠️'), ` prefers ${project.model} (not in queue) · next ${summary.next ?? '—'}`];
  }
  if (summary.preferredCooling) {
    const until = summary.preferred?.cooldown_until ?? 0;
    const coolingEl = h('span', {
      class: 'warn',
      'data-cooldown': until || '',
      'data-before': 'cooling (',
      'data-after': ')',
    }, `cooling (${until > Date.now() ? coolingLeft(until) : 1}s)`);
    return [icon('⏳'), ` prefers ${project.model} (`, coolingEl, `) · waiting for ${summary.waitingFor}`];
  }
  if (summary.preferredDisabled) {
    return [icon('⛔'), ` prefers ${project.model} (`, stateNode('disabled'), ') · disabled'];
  }
  if (summary.ready.length) {
    return [icon('✅'), ` ${summary.ready.length} ready · `, icon('⏳'), ` ${summary.cooling.length} cooling · `, icon('⏸️'), ` ${summary.disabled.length} disabled`];
  }
  if (summary.cooling.length) {
    return [icon('⏳'), ` all enabled models cooling down · next ${summary.waitingFor}`];
  }
  return listModels().length === 0
    ? [icon('⚙️'), ' no models configured — open Models (M)']
    : [icon('⛔'), ' no model enabled — open Models (M)'];
}
function modelCandidates(project) {
  const queue = listModels();
  if (queue.length === 0) return [];
  const byName = new Map(queue.map((model) => [model.identifier, model]));
  const enabled = queue
    .filter((model) => model.enabled)
    .toSorted((left, right) => (left.priority ?? 0) - (right.priority ?? 0) || (left.created_at ?? 0) - (right.created_at ?? 0))
    .map((model) => model.identifier);
  const candidates = [];
  const add = (identifier) => {
    if (!identifier) return;
    const row = byName.get(identifier);
    if (row && !row.enabled) return;
    if (!candidates.includes(identifier)) candidates.push(identifier);
  };
  add(project?.model);
  for (const identifier of enabled) add(identifier);
  return candidates;
}
export function nextReadyModel(project) {
  const now = Date.now();
  const candidates = modelCandidates(project);
  if (candidates.length === 0) return null;
  return candidates.find((identifier) => {
    const model = listModels().find((item) => item.identifier === identifier);
    return model && !isCooling(model, now);
  }) ?? null;
}
export function fillModelSelect(select, project) {
  const models = listModels();
  const marker = project.model && models.some((model) => model.identifier === project.model) ? '⭐ ' : '';
  const now = Date.now();
  select.replaceChildren(
    h('option', { value: '' }, marker + 'Auto (queue)'),
    ...models.map((model) => {
      const cooling = isCooling(model, now);
      let label = `${model.enabled ? '' : '⏸️ '}${model.identifier}`;
      if (cooling) label += ` ⏳ ${coolingLeft(model.cooldown_until, now)}s`;
      return h('option', {
        value: model.identifier,
        'data-cooldown': cooling ? model.cooldown_until : '',
        'data-before': cooling ? `${label.split('⏳')[0].trim()} ⏳ ` : '',
        'data-after': cooling ? 's' : '',
      }, label);
    }),
  );
  select.value = project.model ?? '';
}
export function modelSelect(project) {
  const select = h('select', {
    class: 'model-select',
    'aria-label': 'Lane model preference',
    title: 'Auto follows the model queue. A specific model is tried first; if it cools down, the next ready model takes over.',
    on: {
      change: (event) => {
        if (!project) return;
        call('project.setModel', { id: project.id, model: event.target.value || null }).catch(fail);
      },
    },
  });
  fillModelSelect(select, project);
  return select;
}

/* ------------------------------------------------------------------ */
/* Re-exports                                                         */
/* ------------------------------------------------------------------ */
export { call, fail } from './rpc.js';
export { queueSummaryFromModels } from './helpers.js';
