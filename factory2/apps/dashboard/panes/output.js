import {
  h, icon, makeButton, copyToClipboard, downloadBlob,
} from '../shared/dom.js';
import {
  state, call, fail, toast, continuePlan, retryLast, wrapUp, displayedRun, laneData,
  ensureRunOutput, statusLineText,
} from '../shared/state.js';
import {
  SPARKLINE_WIDTH, SPARKLINE_HEIGHT, URL_REVOKE_DELAY_MS,
  FONT_SIZE_MIN, FONT_SIZE_MAX, SCROLL_NEAR_BOTTOM_PX,
} from '../shared/constants.js';
import { parseEntriesIncremental } from './output-parse.js';
import {
  createEntryElement, renderEmpty, renderShowEarlier, paintMeter, paintTimeout,
  paintSelectedTask, paintLive, paintPulse, drawSparkline,
} from './output-render.js';

export function createOutputPane() {
  let currentProjectId = null;
  const statusEl = h('span', { id: 'output-status', class: 'output-status', role: 'status', 'aria-live': 'polite' });
  const liveEl = h('span', { id: 'output-live', class: 'output-live', 'aria-live': 'polite' });
  const pulseEl = h('span', { class: 'output-pulse muted', 'aria-label': 'Latest activity', hidden: true });
  const entriesEl = h('span', { class: 'output-count muted', hidden: true });
  const taskChip = h('span', { class: 'selected-task-chip' });
  const meterEl = h('span', { id: 'context-meter', class: 'context-meter', 'aria-label': 'Context usage', hidden: true });
  const timeoutEl = h('span', { id: 'output-timeout', class: 'timeout-countdown', 'aria-live': 'polite' });
  const sparklineEl = h('canvas', {
    id: 'output-sparkline', class: 'context-sparkline', width: SPARKLINE_WIDTH, height: SPARKLINE_HEIGHT,
    'aria-label': 'Context usage trend', hidden: true,
  });
  const filterInput = h('input', {
    type: 'search', placeholder: 'Filter output…', class: 'output-filter', 'aria-label': 'Filter output entries',
    value: state.outputFilter ?? '',
    on: { input: (event) => { state.outputFilter = event.target.value; renderEntries(); } },
  });
  const fontSizeEl = h('input', {
    type: 'range', min: String(FONT_SIZE_MIN), max: String(FONT_SIZE_MAX), step: '0.05', value: String(state.fontSize),
    'aria-label': 'Output font size', class: 'font-size-slider', title: `Output font size (${FONT_SIZE_MIN}–${FONT_SIZE_MAX}rem)`,
    on: {
      input: (event) => {
        state.fontSize = parseFloat(event.target.value);
        document.documentElement.style.setProperty('--output-font-size', `${state.fontSize}rem`);
        localStorage.setItem('factory2.fontSize', String(state.fontSize));
      },
    },
  });
  const copyBtn = makeButton({
    label: '', title: 'Copy the full transcript', icon: '📋', class: 'output-action copy-btn',
    onClick: () => {
      copyToClipboard(currentText(), () => toast('Transcript copied'), () => toast('Copy failed — clipboard blocked', 'error'));
    },
  });
  copyBtn.setAttribute('aria-label', 'Copy transcript');
  copyBtn.appendChild(h('span', { class: 'copy-label' }, 'Copy'));
  const copyRunIdBtn = makeButton({
    label: 'Run ID', title: 'Copy run ID', icon: '🆔', class: 'output-action',
    onClick: () => {
      const runId = state.outputRunId;
      copyToClipboard(runId, () => toast('Run ID copied'), () => toast('Copy failed — clipboard blocked', 'error'));
    },
  });
  const downloadBtn = makeButton({
    label: 'Download', title: 'Download the transcript as a .log file', icon: '💾', class: 'output-action',
    onClick: () => {
      const runId = state.outputRunId;
      const text = currentText();
      if (!runId || !text) return;
      downloadBlob(text, `run-${runId.slice(0, 8)}.log`, 'text/plain', URL_REVOKE_DELAY_MS);
    },
  });
  const expandAllGlyph = h('span', { class: 'emoji', 'aria-hidden': 'true' }, '⊞');
  const expandAllBtn = makeButton({
    label: '', title: 'Expand or collapse all tool and thinking output', class: 'output-action',
    onClick: () => {
      const collapsibles = state.outputEntries.filter((entry) => entry.type === 'tool' || entry.type === 'thinking');
      const allOpen = collapsibles.length > 0 && collapsibles.every((entry) => state.expandedTools.has(entry.index));
      if (allOpen) state.expandedTools.clear();
      else for (const entry of collapsibles) state.expandedTools.add(entry.index);
      expandAllGlyph.textContent = allOpen ? '⊞' : '⊟';
      renderEntries();
    },
  });
  expandAllBtn.prepend(expandAllGlyph);
  const followBtn = h('button', {
    class: 'output-action follow-btn', type: 'button',
    title: 'Follow live output (auto-scroll to bottom)',
    'aria-pressed': 'true', 'aria-label': 'Toggle follow live output',
    on: {
      click: () => {
        state.scrollLock = !state.scrollLock;
        paintFollow();
        if (!state.scrollLock) renderEntries();
      },
    },
  });
  let pausedAtCount = null;
  let lastRenderedCount = 0;
  const parseCache = new Map();
  function paintFollow() {
    const following = !state.scrollLock;
    if (following) pausedAtCount = null;
    else if (pausedAtCount === null) pausedAtCount = state.outputEntries.length;
    const newCount = !following && pausedAtCount !== null
      ? state.outputEntries.length - pausedAtCount
      : 0;
    const label = following
      ? ' Following'
      : ` Paused${newCount > 0 ? ` · +${newCount} new` : ''}`;
    followBtn.replaceChildren(icon(following ? '📌' : '⏸️'), h('span', { class: 'follow-label' }, label));
    followBtn.setAttribute('aria-pressed', String(following));
    followBtn.classList.toggle('locked', !following);
    followBtn.title = following
      ? 'Following live output — click to pause auto-scroll and inspect earlier lines'
      : newCount > 0
        ? `Auto-scroll paused — ${newCount} new entries arrived. Click to jump to live output`
        : 'Auto-scroll paused — click to resume following live output';
  }
  const row1 = h('div', { class: 'output-row output-row-1' },
    statusEl, liveEl, pulseEl, meterEl, timeoutEl, sparklineEl, taskChip,
  );
  const moreMenu = h('div', { class: 'output-menu' },
    copyRunIdBtn,
    downloadBtn,
    h('label', { class: 'small muted output-font-row' }, 'Text size ', fontSizeEl),
  );
  const moreDetails = h('details', { class: 'output-more' },
    h('summary', {
      class: 'output-action output-more-btn',
      title: 'More output actions',
      'aria-label': 'More output actions',
    }, '⋯'),
    moreMenu,
  );
  moreMenu.addEventListener('click', (event) => {
    if (event.target.closest('button')) moreDetails.removeAttribute('open');
  });
  const row23 = h('div', { class: 'output-row output-row-23 output-toolbar' },
    filterInput, followBtn, expandAllBtn, copyBtn, moreDetails, entriesEl,
  );
  const entriesContainer = h('div', {
    class: 'output-entries', tabIndex: 0, 'aria-label': 'Structured output log',
  });
  entriesContainer.addEventListener('scroll', () => {
    const nearBottom = entriesContainer.scrollHeight - entriesContainer.scrollTop - entriesContainer.clientHeight <= SCROLL_NEAR_BOTTOM_PX;
    const next = !nearBottom;
    if (next !== state.scrollLock) {
      state.scrollLock = next;
      paintFollow();
    }
  });
  entriesContainer.addEventListener('keydown', (event) => {
    const entries = state.outputEntries;
    if (!entries.length) return;
    let handled = false;
    if (event.key === 'ArrowDown' || event.key === 'j') {
      state.selectedEntryIndex = Math.min(state.selectedEntryIndex + 1, entries.length - 1);
      handled = true;
    } else if (event.key === 'ArrowUp' || event.key === 'k') {
      state.selectedEntryIndex = Math.max(state.selectedEntryIndex - 1, 0);
      handled = true;
    } else if (event.key === 'Enter') {
      const entry = entries[state.selectedEntryIndex];
      if (entry && (entry.type === 'tool' || entry.type === 'thinking')) {
        if (state.expandedTools.has(entry.index)) state.expandedTools.delete(entry.index);
        else state.expandedTools.add(entry.index);
        handled = true;
      }
    } else if (event.key === 'Home') {
      state.selectedEntryIndex = 0;
      handled = true;
    } else if (event.key === 'End') {
      state.selectedEntryIndex = entries.length - 1;
      handled = true;
    }
    if (handled) {
      event.preventDefault();
      state.scrollLock = true;
      paintFollow();
      renderEntries();
    }
  });
  paintFollow();
  const actionBtn = (label, symbol, cls, key, keyClass, title, onClick) => h('button', {
    class: `action-btn ${cls}`, type: 'button', title, on: { click: onClick },
  }, icon(symbol), ` ${label} `, h('kbd', { class: `key ${keyClass}` }, key));
  const stopBtn = actionBtn('Stop', '⏹️', 'stop', 'Esc', 'key-stop', 'Stop the active run (Esc)', () => call('task.stop').catch(fail));
  const continueBtn = actionBtn('Continue', '▶️', 'continue', 'C', 'key-continue', 'Queue continue-plan for the current plan (C)', () => continuePlan());
  const retryBtn = actionBtn('Retry', '🔄', 'retry', 'R', 'key-retry', 'Retry the last failed or stopped task (R)', () => retryLast());
  const wrapupBtn = actionBtn('Wrap-up', '🏁', 'wrapup', 'W', 'key-continue', 'Wrap up — finish and commit (W)', () => wrapUp());
  const actions = h('div', { class: 'actions output-actions' }, stopBtn, continueBtn, retryBtn, wrapupBtn);
  const el = h('div', { class: 'pane pane-output' },
    h('div', { class: 'output-head' }, row1, row23),
    entriesContainer,
    actions,
  );
  function currentText() {
    const runId = state.outputRunId;
    return runId ? state.outputs.get(runId) ?? '' : '';
  }
  function renderEntries() {
    const runId = state.outputRunId;
    const raw = runId ? state.outputs.get(runId) ?? '' : '';
    let entries;
    if (raw) {
      const result = parseEntriesIncremental(raw, parseCache.get(runId));
      entries = result.entries;
      parseCache.set(runId, { entries, consumedLength: raw.length });
    } else {
      entries = [];
    }
    entries.forEach((entry, index) => { entry.index = index; });
    state.outputEntries = entries;
    copyBtn.disabled = !raw;
    downloadBtn.disabled = !raw;
    copyRunIdBtn.disabled = !runId;
    if (state.selectedEntryIndex >= entries.length) state.selectedEntryIndex = entries.length - 1;
    const collapsibles = entries.filter((entry) => entry.type === 'tool' || entry.type === 'thinking');
    const allOpen = collapsibles.length > 0 && collapsibles.every((entry) => state.expandedTools.has(entry.index));
    expandAllBtn.disabled = collapsibles.length === 0;
    expandAllBtn.title = allOpen ? 'Collapse all tool and thinking output' : 'Expand all tool and thinking output';
    expandAllBtn.setAttribute('aria-label', expandAllBtn.title);
    expandAllGlyph.textContent = allOpen ? '⊟' : '⊞';
    const filter = state.outputFilter?.toLowerCase() ?? '';
    const filtered = entries.filter((entry) => !filter || JSON.stringify(entry.payload).toLowerCase().includes(filter));
    if (!filtered.length) {
      lastRenderedCount = 0;
      entriesEl.hidden = true;
      entriesEl.textContent = '';
      paintPulse(runId, pulseEl);
      entriesContainer.replaceChildren(renderEmpty(runId, raw, filtered.length, {
        hasTasks: currentProjectId ? laneData(currentProjectId).tasks.length > 0 : false,
        onAddTask: () => state.lane?.focusTab?.('add'),
      }));
      return;
    }
    const windowSize = OUTPUT_ENTRIES_MAX + state.showEarlierCount;
    const start = Math.max(0, filtered.length - windowSize);
    const visible = filtered.slice(start);
    const existingChildren = Array.from(entriesContainer.children);
    const newChildren = [];
    for (let i = 0; i < visible.length; i++) {
      const entry = visible[i];
      const existing = existingChildren.find((c) => c.dataset.index === String(entry.index));
      if (existing) {
        existing.classList.toggle('selected', state.selectedEntryIndex === entry.index);
        newChildren.push(existing);
      } else {
        newChildren.push(createEntryElement(entry));
      }
    }
    const showEarlierBtn = renderShowEarlier(filtered.length, visible.length);
    if (showEarlierBtn) newChildren.unshift(showEarlierBtn);
    entriesContainer.replaceChildren(...newChildren);
    const freshIndex = entries.length - 1;
    if (!state.scrollLock && lastRenderedCount > 0 && entries.length > lastRenderedCount && freshIndex >= 0) {
      const freshEl = entriesContainer.querySelector(`[data-index="${freshIndex}"]`);
      if (freshEl) {
        freshEl.classList.add('entry-fresh');
        setTimeout(() => freshEl.classList.remove('entry-fresh'), 1400);
      }
    }
    lastRenderedCount = entries.length;
    if (state.scrollLock) paintFollow();
    const toolCount = entries.filter((entry) => entry.type === 'tool').length;
    entriesEl.hidden = entries.length === 0;
    entriesEl.textContent = entries.length
      ? `🧱 ${entries.length} entries${toolCount ? ` · 🔧 ${toolCount} tools` : ''}`
      : '';
    paintPulse(runId, pulseEl);
    if (!state.scrollLock) entriesContainer.scrollTop = entriesContainer.scrollHeight;
  }
  function updateMeter(run) {
    paintMeter(run?.context_tokens ?? null, run?.context_window ?? null, run?.context_source ?? null, meterEl);
  }
  return {
    el,
    render: renderEntries,
    focus() { entriesContainer.focus(); },
    setContext: (contextTokens, contextWindow, source) => paintMeter(contextTokens, contextWindow, source, meterEl),
    tick(projectId, data) {
      if (projectId) currentProjectId = projectId;
      const lane = data ?? (currentProjectId ? laneData(currentProjectId) : null);
      const run = currentProjectId ? displayedRun(currentProjectId) : null;
      paintTimeout(run, timeoutEl);
      paintPulse(state.outputRunId, pulseEl);
      if (currentProjectId) statusEl.textContent = statusLineText(currentProjectId);
      if (lane) paintLive(lane.running, liveEl);
    },
    update(projectId, data) {
      currentProjectId = projectId;
      stopBtn.disabled = !data.running;
      retryBtn.disabled = !data.retryable;
      const run = displayedRun(projectId);
      const nextRunId = run?.id ?? null;
      if (nextRunId !== state.outputRunId) {
        state.expandedTools.clear();
        state.selectedEntryIndex = -1;
      }
      state.outputRunId = nextRunId;
      paintSelectedTask(data.tasks, taskChip);
      if (run) {
        updateMeter(run);
        ensureRunOutput(run.id);
      } else {
        updateMeter(null);
      }
      drawSparkline(data.runs, sparklineEl);
      paintTimeout(run, timeoutEl);
      statusEl.textContent = statusLineText(projectId);
      paintLive(data.running, liveEl);
      renderEntries();
    },
  };
}
