// Pure, side-effect-free helpers shared by the dashboard views.

export function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

export function coolingLeft(until, now = Date.now()) {
  return Math.max(1, Math.ceil((until - now) / 1000));
}

export function isCooling(model, now = Date.now()) {
  return Boolean(model?.enabled && model.cooldown_until && model.cooldown_until > now);
}

export function modelAvailability(model, now = Date.now()) {
  if (!model?.enabled) return 'disabled';
  return isCooling(model, now) ? 'cooling' : 'ready';
}

export function contextFraction(tokens, window) {
  return tokens && window ? tokens / window : null;
}

export function contextPercent(tokens, window) {
  const fraction = contextFraction(tokens, window);
  return fraction !== null ? Math.round(fraction * 100) : null;
}

export function dispatchLabel(value) {
  if (value === 'continue') return '🔗 continue session';
  if (value === 'fresh') return '🆕 fresh (new session)';
  if (value === 'fork') return '🌿 fork session';
  return `🔗 ${value ?? 'continue'} session`;
}

export function taskLabel(task) {
  if (!task) return '';
  if (task.kind !== 'prompt') return task.path ?? task.prompt ?? task.kind ?? '';
  if (task.plan_path && task.prompt === 'continue') return `continue ${task.plan_path}`;
  if (task.plan_path && (task.iteration ?? 1) > 1) return `fresh ${task.plan_path}`;
  return task.prompt ?? task.plan_path ?? 'prompt';
}

export function shortText(text, max = 48) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function lastLines(raw, count) {
  const lines = String(raw ?? '').split('\n');
  while (lines.length && lines.at(-1) === '') lines.pop();
  return lines.slice(-count).join('\n');
}

export function runSortNewest(a, b) {
  return (b?.started_at ?? 0) - (a?.started_at ?? 0) || (b?.created_at ?? 0) - (a?.created_at ?? 0);
}

/** Choose the run driven by task selection: task running run, task latest run, lane running run, lane latest run. */
export function displayedRunFrom(runs, tasks, viewTaskId) {
  const sorted = [...runs].toSorted(runSortNewest);
  if (viewTaskId) {
    const taskRuns = sorted.filter((run) => run.task_id === viewTaskId);
    const runningTaskRun = taskRuns.find((run) => run.status === 'running');
    if (runningTaskRun) return runningTaskRun;
    if (taskRuns[0]) return taskRuns[0];
  }
  const running = sorted.find((run) => run.status === 'running');
  return running ?? sorted[0] ?? null;
}

/** Resolve the active plan path: draft path, last plan task, first TODO file. */
export function resolvePlanPathFrom({ draftPlan, tasks, info }) {
  const draft = String(draftPlan ?? '').trim();
  if (draft) return draft;
  const lastPlan = [...(tasks ?? [])].toReversed().find((task) => task.kind === 'plan' && task.path);
  if (lastPlan?.path) return lastPlan.path;
  return info?.todoFiles?.[0] ?? null;
}

export function queueSummaryFromModels(models, now = Date.now()) {
  const list = models ?? [];
  const enabled = list.filter((model) => model.enabled);
  const cooling = enabled.filter((model) => model.cooldown_until && model.cooldown_until > now);
  const ready = enabled.filter((model) => !(model.cooldown_until && model.cooldown_until > now));
  const disabled = list.filter((model) => !model.enabled);
  return { models: list, enabled, ready, cooling, disabled, summary: { enabled, ready, cooling, disabled } };
}

export function filterEvents(entries, { text = '', level = '' } = {}) {
  const needle = String(text ?? '').trim().toLowerCase();
  return (entries ?? []).filter((entry) => {
    if (level && entry.level !== level) return false;
    if (!needle) return true;
    return JSON.stringify(entry).toLowerCase().includes(needle);
  });
}
