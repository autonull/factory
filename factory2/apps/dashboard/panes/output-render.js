// Output DOM rendering + meters: pure helpers over imported `state` and
// passed-in DOM elements. `output.js` owns the renderEntries orchestration.
import { state } from '../shared/state.js';
import { h, icon } from '../shared/dom.js';
import { contextFraction, contextPercent, taskLabel, shortText } from '../shared/helpers.js';
import {
  DEFAULT_CONTEXT_WINDOW, SPARKLINE_MAX_RUNS, SPARKLINE_WIDTH, SPARKLINE_HEIGHT,
  OUTPUT_ENTRIES_MAX, SPARKLINE_OK_RATIO, SPARKLINE_WARN_RATIO,
} from '../shared/constants.js';
import { entryEmoji, TOOL_EMOJI } from './output-parse.js';

function cssVar(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}
function truncateDetail(detail) {
  const maxLen = 200;
  if (detail.length <= maxLen) return detail;
  const pathMatch = detail.match(/(.+\/)([^/]+\.[a-z]+)(.*)/);
  if (pathMatch) {
    const [, prefix, filename, suffix] = pathMatch;
    const available = maxLen - filename.length - 3;
    if (available > 20) {
      const keepPrefix = Math.floor(available / 2);
      const keepSuffix = available - keepPrefix;
      return `${prefix.slice(-keepPrefix)}…${filename}${suffix.slice(0, keepSuffix)}`;
    }
  }
  const half = Math.floor((maxLen - 1) / 2);
  return `${detail.slice(0, half)}…${detail.slice(-half)}`;
}
export function createEntryElement(entry) {
  const isSelected = state.selectedEntryIndex === entry.index;
  const emoji = entryEmoji(entry);
  let content;
  if (entry.type === 'gap') {
    content = h('div', { class: 'entry-gap' }, entry.payload);
  } else if (entry.type === 'text') {
    content = h('pre', { class: 'entry-text' }, entry.payload);
  } else if (entry.type === 'tool') {
    const { tool, detail, failed } = entry.payload;
    const expanded = state.expandedTools.has(entry.index);
    const displayDetail = truncateDetail(detail);
    content = h('div', { class: `entry-tool${failed ? ' failed' : ''}` },
      h('span', { class: 'tool-summary', title: `[${tool}] ${detail}` }, `[${tool}] ${displayDetail}`),
      h('button', {
        class: 'tool-expand small', type: 'button',
        'aria-label': expanded ? 'Collapse tool output' : 'Expand tool output',
        on: { click: (event) => {
          event.stopPropagation();
          if (expanded) state.expandedTools.delete(entry.index);
          else state.expandedTools.add(entry.index);
          state.lane?.renderOutput?.();
        } },
      }, expanded ? '▼' : '▶'),
      expanded ? h('pre', { class: 'tool-output' }, detail) : null,
    );
  } else if (entry.type === 'thinking') {
    const expanded = state.expandedTools.has(entry.index);
    const preview = String(entry.payload).split('\n').find((line) => line.trim()) ?? '';
    content = h('div', { class: 'entry-thinking' },
      h('button', {
        class: 'tool-expand small', type: 'button',
        'aria-label': expanded ? 'Collapse thinking' : 'Expand thinking',
        on: { click: (event) => {
          event.stopPropagation();
          if (expanded) state.expandedTools.delete(entry.index);
          else state.expandedTools.add(entry.index);
          state.lane?.renderOutput?.();
        } },
      }, expanded ? '▼' : '▶'),
      h('span', { class: 'thinking-label' }, 'Thinking…'),
      expanded
        ? h('pre', { class: 'thinking-content' }, entry.payload)
        : h('span', { class: 'thinking-preview', title: String(entry.payload) }, preview),
    );
  } else if (entry.type === 'error') {
    content = h('div', { class: 'entry-error' }, entry.payload);
  } else if (entry.type === 'model_wait' || entry.type === 'fallback') {
    content = h('div', { class: `entry-model-wait ${entry.type}` }, entry.payload);
  } else {
    content = h('div', { class: 'entry-system', title: String(entry.payload) }, entry.payload);
  }
  return h('div', {
    class: `output-entry ${entry.type}${isSelected ? ' selected' : ''}`,
    'data-index': String(entry.index),
    on: { click: () => {
      state.selectedEntryIndex = entry.index;
      state.scrollLock = true;
      state.lane?.renderOutput?.();
    } },
  },
    h('div', { class: 'entry-gutter' },
      emoji ? h('span', { class: 'entry-emoji', 'aria-hidden': 'true' }, emoji)
        : h('span', { class: 'entry-marker', 'aria-hidden': 'true' }, '·'),
    ),
    content,
  );
}
export function renderEmpty(runId, raw, filteredCount, { hasTasks, onAddTask } = {}) {
  let message;
  let action = null;
  if (!runId) {
    message = hasTasks
      ? 'No run selected — press T for 📋 Tasks or queue a new one.'
      : 'No run yet — queue a plan or prompt to get started.';
    action = onAddTask ? h('button', {
      class: 'small primary', type: 'button',
      on: { click: onAddTask },
    }, icon('➕'), ' Add task') : null;
  } else if (!raw) {
    message = state.outputLoading?.has(runId) ? 'Loading output…' : 'No output yet — waiting for the run to start…';
  } else if (filteredCount === 0) {
    message = 'No entries match the filter.';
    action = h('button', {
      class: 'small', type: 'button',
      on: { click: () => { state.outputFilter = ''; state.lane?.renderOutput?.(); } },
    }, icon('✕'), ' Clear filter');
  } else {
    message = 'No output yet.';
  }
  return h('div', { class: 'empty output-empty' },
    h('span', { class: 'emoji' }, runId ? '💬' : '📭'),
    h('p', {}, message),
    action,
  );
}
export function renderShowEarlier(filteredCount, visibleCount) {
  const hidden = filteredCount - visibleCount - state.showEarlierCount;
  if (hidden <= 0) return null;
  return h('button', {
    class: 'show-earlier', type: 'button',
    title: `Show ${hidden} earlier entries`,
    on: { click: () => { state.showEarlierCount += 100; state.lane?.renderOutput?.(); } },
  }, icon('⬆️'), ` Show ${hidden} earlier entries`);
}
export function paintMeter(contextTokens, contextWindow, source, meterEl) {
  if (!contextTokens) {
    meterEl.hidden = true;
    meterEl.replaceChildren();
    meterEl.title = '';
    return;
  }
  meterEl.hidden = false;
  if (source === 'fallback') {
    meterEl.replaceChildren(
      icon('🧠'),
      h('span', { class: 'meter-detail' }, ` ${(contextTokens / 1000).toFixed(1)}k tokens (window unknown)`),
    );
    meterEl.title = 'Context window lookup failed — showing token count only.';
    return;
  }
  if (!contextWindow) {
    meterEl.replaceChildren(
      icon('🧠'),
      h('span', { class: 'meter-detail' }, ` ${(contextTokens / 1000).toFixed(1)}k tokens`),
    );
    meterEl.title = 'Context window unavailable.';
    return;
  }
  const percent = contextPercent(contextTokens, contextWindow) ?? 0;
  const colorClass = percent < 50 ? 'green' : percent < 80 ? 'amber' : 'red';
  meterEl.replaceChildren(
    icon('🧠'),
    h('span', { class: 'meter-track' },
      h('div', { class: `meter-fill ${colorClass}`, style: `width: ${Math.min(100, percent)}%` }),
    ),
    h('span', { class: 'meter-value' }, `${percent}%`),
    h('span', { class: 'meter-detail' }, `${(contextTokens / 1000).toFixed(1)}k / ${(contextWindow / 1000).toFixed(1)}k`),
  );
  meterEl.title = `${contextTokens} / ${contextWindow} tokens`;
}
export function paintTimeout(run, timeoutEl) {
  const active = run && run.status === 'running' && run.started_at;
  if (!active) {
    timeoutEl.textContent = '';
    timeoutEl.className = 'timeout-countdown';
    return;
  }
  const timeoutMs = state.snapshot.limits?.totalMs ?? 3_600_000;
  const remaining = Math.max(0, timeoutMs - (Date.now() - run.started_at));
  const mins = Math.floor(remaining / 60000);
  const secs = Math.floor((remaining % 60000) / 1000);
  timeoutEl.textContent = remaining > 0 ? `⏱ ${mins}:${String(secs).padStart(2, '0')}` : '⏱ 0:00';
  const tone = remaining < 60_000 ? ' danger' : remaining < 300_000 ? ' warn' : '';
  timeoutEl.className = `timeout-countdown${tone}`;
}
export function paintSelectedTask(tasks, taskChip) {
  if (!state.viewTaskId) { taskChip.replaceChildren(); return; }
  const task = tasks.find((item) => item.id === state.viewTaskId);
  if (!task) { taskChip.replaceChildren(); return; }
  const label = taskLabel(task) || task.kind || 'task';
  taskChip.replaceChildren(
    h('span', { class: 'chip viewed-task', title: label },
      icon(task.kind === 'plan' ? '📋' : '💬'), ` Viewing ${shortText(label, 42)} `,
      h('button', {
        class: 'chip-reset', type: 'button',
        title: 'View the latest lane run',
        'aria-label': 'View latest lane run',
        on: { click: (event) => {
          event.stopPropagation();
          state.viewTaskId = null;
          state.lane?.renderOutput?.();
        } },
      }, 'View latest'),
    ),
  );
}
export function paintLive(running, liveEl) {
  liveEl.textContent = running ? '● live' : '';
}
export function paintPulse(runId, pulseEl) {
  const meta = runId ? state.outputMeta.get(runId) : null;
  let lastTool = meta?.lastTool ?? '';
  let currentFile = meta?.currentFile ?? '';
  if (!lastTool || !currentFile) {
    for (let i = state.outputEntries.length - 1; i >= 0 && (!lastTool || !currentFile); i--) {
      const entry = state.outputEntries[i];
      if (entry.type !== 'tool') continue;
      if (!lastTool) lastTool = entry.payload.tool ?? '';
      if (!currentFile) {
        const fileMatch = String(entry.payload.detail ?? '').match(/^([^\s]+\.[a-z]+)(?:\s|$)/);
        if (fileMatch) currentFile = fileMatch[1];
      }
    }
  }
  const parts = [];
  if (lastTool) parts.push(`🔧 ${lastTool}`);
  if (currentFile) parts.push(`📄 ${currentFile}`);
  if (runId && state.lastOutputAt) {
    parts.push(`💬 ${Math.max(0, Math.round((Date.now() - state.lastOutputAt) / 1000))}s ago`);
  }
  pulseEl.hidden = parts.length === 0;
  pulseEl.textContent = parts.join(' · ');
  pulseEl.title = parts.join(' · ');
}
export function drawSparkline(runs, sparklineEl) {
  const ctx = sparklineEl.getContext('2d');
  if (!ctx) return;
  const data = [...runs]
    .toSorted((a, b) => (a.started_at ?? 0) - (b.started_at ?? 0))
    .slice(-SPARKLINE_MAX_RUNS)
    .map((run) => contextFraction(run.context_tokens, run.context_window ?? DEFAULT_CONTEXT_WINDOW))
    .filter((value) => value !== null);
  if (data.length < 2) {
    sparklineEl.hidden = true;
    ctx.clearRect(0, 0, SPARKLINE_WIDTH, SPARKLINE_HEIGHT);
    return;
  }
  sparklineEl.hidden = false;
  const w = SPARKLINE_WIDTH;
  const height = SPARKLINE_HEIGHT;
  ctx.clearRect(0, 0, w, height);
  ctx.beginPath();
  data.forEach((value, index) => {
    const x = (index / (data.length - 1)) * w;
    const y = height - value * height;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  const lastVal = data[data.length - 1];
  const color = lastVal < SPARKLINE_OK_RATIO ? cssVar('--ok', '#65d6a6') : lastVal < SPARKLINE_WARN_RATIO ? cssVar('--warn', '#f4c95d') : cssVar('--bad', '#ff7b7b');
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w - 2, height - lastVal * height, 3, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
