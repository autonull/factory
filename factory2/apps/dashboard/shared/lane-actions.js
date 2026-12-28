// Lane-level actions: continue / wrap-up / retry, plus the status line.
// Imports state + RPC only — acyclic.
import { state, laneData, displayedRun } from './state-core.js';
import { call, fail } from './rpc.js';
import {
  fmtDuration, coolingLeft, queueSummaryFromModels, resolvePlanPathFrom, shortText,
} from './helpers.js';
import { STATUS_ICONS } from './constants.js';
import { nextReadyModel } from './state-models.js';

function visibleLane() {
  const route = (() => {
    const hash = location.hash.replace(/^#\/?/, '');
    if (!hash) return { view: 'overview' };
    if (hash.startsWith('lane/')) return { view: 'lane', projectId: hash.slice(5) };
    if (hash === 'models') return { view: 'models' };
    if (hash === 'activity') return { view: 'activity' };
    if (hash === 'runs') return { view: 'runs' };
    return { view: 'overview' };
  })();
  return route.view === 'lane' ? route : null;
}
function addPlanPromptTask(projectId, prompt, planPath, dispatch = 'continue') {
  return call('task.addPrompt', { projectId, prompt, planPath, dispatch }).catch(fail);
}
/** Queued/running task for the same plan; used to prevent duplicate queueing. */
function activePlanTask(projectId, planPath) {
  return laneData(projectId).tasks.find((task) =>
    (task.status === 'running' || task.status === 'queued' || task.status === 'pending')
    && task.plan_path === planPath) ?? null;
}
function activeWrapUpTask(projectId, planPath) {
  return laneData(projectId).tasks.find((task) =>
    (task.status === 'running' || task.status === 'queued' || task.status === 'pending')
    && task.plan_path === planPath
    && String(task.prompt ?? '').startsWith('Wrap it up')) ?? null;
}
function resolvePlanPath(projectId) {
  return resolvePlanPathFrom({
    draftPlan: state.draft.planPath,
    tasks: laneData(projectId).tasks,
    info: state.info?.projectId === projectId ? state.info : null,
  });
}
export function continuePlan() {
  const route = visibleLane();
  if (!route) return;
  const plan = resolvePlanPath(route.projectId);
  if (!plan) {
    fail(new Error('No plan found — pick a TODO plan or enter a path in Add task.'));
    return;
  }
  const existing = activePlanTask(route.projectId, plan);
  if (existing) {
    toast(`Already ${existing.status} for ${plan} — not queued again`, 'warn');
    return;
  }
  const prompt = state.draft.prompt.trim() || `Continue implementing the \`${plan}\` plan
- After completing work:
  - Update the plan to track progress and facilitate/clarify remaining work
  - git commit
- Minimize/batch unnecessary/redundant test executions, saving time/energy
- End your reply with one line: \`Plan progress: <N>%\` (estimated percentage of the plan completed so far).`;
  addPlanPromptTask(route.projectId, prompt, plan, 'continue')
    .then(() => toast('Continue queued', 'info'));
}
export function wrapUp() {
  const route = visibleLane();
  if (!route) return;
  const plan = resolvePlanPath(route.projectId);
  if (!plan) {
    fail(new Error('No plan found — pick a TODO plan or enter a path in Add task.'));
    return;
  }
  const existing = activeWrapUpTask(route.projectId, plan);
  if (existing) {
    toast(`Wrap-up already ${existing.status} for ${plan}`, 'warn');
    return;
  }
  const prompt = `Wrap it up — finish the ${plan} plan. Complete any remaining items, verify the changes, and commit.`;
  addPlanPromptTask(route.projectId, prompt, plan, 'continue')
    .then(() => toast('Wrap-up queued — finishing current plan', 'info'));
}
export function retryLast() {
  const route = visibleLane();
  if (!route) return;
  const { tasks } = laneData(route.projectId);
  const last = tasks.toReversed().find((task) => task.status === 'failed' || task.status === 'stopped');
  if (!last) return;
  call('task.retry', { id: last.id }).catch(fail);
}
export function statusLineText(projectId) {
  const lane = laneData(projectId);
  if (lane.queued.length && !lane.running && lane.project) {
    const next = nextReadyModel(lane.project);
    if (!next) {
      const queue = queueSummaryFromModels(state.snapshot.models ?? [], Date.now());
      if (queue.models.length === 0 || queue.enabled.length === 0) {
        return `⛔ no model enabled — ${lane.queued.length} queued · open 🧠 Models (M)`;
      }
      const earliest = queue.cooling.toSorted((a, b) => (a.cooldown_until ?? 0) - (b.cooldown_until ?? 0))[0];
      if (earliest) {
        return `⏳ all enabled models cooling — ${lane.queued.length} queued · next ${earliest.identifier} in ${coolingLeft(earliest.cooldown_until)}s`;
      }
    }
  }
  const run = displayedRun(projectId);
  if (!run) return '';
  const model = run.model ? ` · ${run.model.split('/').pop()}` : '';
  if (run.status !== 'running') {
    const took = run.ended_at ? ` · took ${Math.round((run.ended_at - run.started_at) / 1000)}s` : '';
    const next = run.status === 'failed'
      ? ' — 🔄 Retry (R) or 🧠 switch model (M)'
      : run.status === 'stopped' ? ' — 🔄 Retry (R)' : '';
    return `${STATUS_ICONS[run.status] ?? '•'} ${run.status}${model}${run.error ? `: ${run.error}` : ''}${took}${next}`;
  }
  const age = Math.max(0, Math.round((Date.now() - (run.started_at ?? Date.now())) / 1000));
  const idle = state.outputRunId === run.id && state.lastOutputAt
    ? ` · last output ${Math.max(0, Math.round((Date.now() - state.lastOutputAt) / 1000))}s ago`
    : '';
  return `🏃 running${model} · started ${age}s ago${idle}`;
}


