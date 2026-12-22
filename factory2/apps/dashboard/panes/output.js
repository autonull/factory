import {
  h, icon, makeButton, copyToClipboard, downloadBlob,
} from '../shared/dom.js';
import {
  state, call, fail, toast, continuePlan, retryLast, wrapUp, displayedRun, laneData,
  ensureRunOutput, statusLineText, render,
} from '../shared/state.js';
import {
  DEFAULT_CONTEXT_WINDOW, SPARKLINE_MAX_RUNS, SPARKLINE_WIDTH, SPARKLINE_HEIGHT,
  URL_REVOKE_DELAY_MS, OUTPUT_ENTRIES_MAX, GAP_MARKER_THRESHOLD_MS,
} from '../shared/constants.js';
import { contextFraction, contextPercent, taskLabel, shortText } from '../shared/helpers.js';

export function createOutputPane() {
  let currentProjectId = null;

  const statusEl = h('span', { id: 'output-status', class: 'output-status', role: 'status', 'aria-live': 'polite' });
  const liveEl = h('span', { id: 'output-live', class: 'output-live', 'aria-live': 'polite' });
  const taskChip = h('span', { class: 'selected-task-chip' });
  const row1 = h('div', { class: 'output-row output-row-1' }, statusEl, liveEl, taskChip);

  const modelEl = h('span', { id: 'output-model', class: 'model-badge' });
  const sessionEl = h('span', { id: 'output-session', class: 'session-badge' });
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
    type: 'range', min: '0.7', max: '1.3', step: '0.05', value: String(state.fontSize),
    'aria-label': 'Output font size', class: 'font-size-slider', title: 'Output font size (0.7–1.3rem)',
    on: {
      input: (event) => {
        state.fontSize = parseFloat(event.target.value);
        document.documentElement.style.setProperty('--output-font-size', `${state.fontSize}rem`);
        localStorage.setItem('factory2.fontSize', String(state.fontSize));
      },
    },
  });
  const copyBtn = makeButton({
    label: 'Copy', title: 'Copy the full transcript', icon: '📋', class: 'output-action',
    onClick: () => {
      copyToClipboard(currentText(), () => toast('Transcript copied'), () => toast('Copy failed — clipboard blocked', 'error'));
    },
  });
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
    class: 'output-action follow-btn',
    type: 'button',
    title: 'Follow live output (auto-scroll to bottom)',
    'aria-pressed': 'true',
    'aria-label': 'Toggle follow live output',
    on: {
      click: () => {
        state.scrollLock = !state.scrollLock;
        paintFollow();
        if (!state.scrollLock) renderEntries();
      },
    },
  });
  function paintFollow() {
    const following = !state.scrollLock;
    followBtn.replaceChildren(icon(following ? '📌' : '⏸️'), following ? ' Following' : ' Paused');
    followBtn.setAttribute('aria-pressed', String(following));
    followBtn.classList.toggle('locked', !following);
    followBtn.title = following
      ? 'Following live output — click to pause auto-scroll and inspect earlier lines'
      : 'Auto-scroll paused — click to resume following live output';
  }

  // One combined toolbar row (badges/meter + filter/actions) saves a full
  // header row of vertical space versus separate badge and toolbar rows.
  const row23 = h('div', { class: 'output-row output-row-23 output-toolbar' },
    modelEl, sessionEl, meterEl, timeoutEl, sparklineEl,
    filterInput, expandAllBtn, followBtn, fontSizeEl, copyBtn, copyRunIdBtn, downloadBtn,
  );

  const entriesContainer = h('div', {
    class: 'output-entries', tabIndex: 0, 'aria-label': 'Structured output log',
  });
  entriesContainer.addEventListener('scroll', () => {
    const nearBottom = entriesContainer.scrollHeight - entriesContainer.scrollTop - entriesContainer.clientHeight <= 32;
    const next = !nearBottom;
    if (next !== state.scrollLock) {
      state.scrollLock = next;
      paintFollow();
    }
  });
  // 4.5 Keyboard navigation: ↑/↓ (or j/k) moves entry selection; Enter toggles expand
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
    class: `action-btn ${cls}`,
    type: 'button',
    title,
    on: { click: onClick },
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

  function parseEntries(rawOutput, runId = null) {
    const entries = [];
    let currentEntry = null;
    let lastTool = '';
    let currentFile = '';
    const lines = rawOutput.split('\n');
    for (const line of lines) {
      if (line.trim() === '' && (!currentEntry || currentEntry.type !== 'text')) continue;
      if (line.startsWith('[thinking]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'thinking', timestamp: Date.now(), payload: line.slice(10).trim() };
      } else if (line.startsWith('[error]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'error', timestamp: Date.now(), payload: line.slice(7).trim() };
      } else if (line.match(/^\[(edit|read|write|bash|grep|glob|task|list|webfetch|websearch|patch|todo)/)) {
        if (currentEntry) entries.push(currentEntry);
        const match = line.match(/^\[(\w+)(?: failed)?\]\s*(.*)/);
        const tool = match?.[1] ?? 'tool';
        const detail = match?.[2]?.trim() || '';
        currentEntry = {
          type: 'tool',
          timestamp: Date.now(),
          payload: { tool, detail, failed: line.includes(' failed') },
        };
        lastTool = tool;
        const fileMatch = detail.match(/^([^\s]+\.[a-z]+)(?:\s|$)/);
        if (fileMatch) currentFile = fileMatch[1];
      } else if (line.startsWith('[models]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'model_wait', timestamp: Date.now(), payload: line.slice(8).trim() };
      } else if (line.startsWith('[fallback]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'fallback', timestamp: Date.now(), payload: line.slice(10).trim() };
      } else if (line.startsWith('[run.started]') || line.startsWith('[run.done]') || line.startsWith('[run.failed]') || line.startsWith('[run.stopped]')) {
        if (currentEntry) entries.push(currentEntry);
        currentEntry = { type: 'system', timestamp: Date.now(), payload: line };
      } else {
        if (!currentEntry || currentEntry.type !== 'text') {
          if (currentEntry) entries.push(currentEntry);
          currentEntry = { type: 'text', timestamp: Date.now(), payload: line };
        } else {
          currentEntry.payload += `\n${line}`;
        }
      }
    }
    if (currentEntry) entries.push(currentEntry);
    if (runId) state.outputMeta.set(runId, { lastTool, currentFile });
    return entries;
  }

  /** Incremental parse: only parse the new suffix of rawOutput since last consumed length. */
  function parseEntriesIncremental(rawOutput, runId) {
    const cache = state.outputParseCache.get(runId);
    const lastLen = cache?.consumedLength ?? 0;
    if (rawOutput.length <= lastLen) {
      // Output shrunk (e.g., new run) — full reparse
      return { entries: parseEntries(rawOutput, runId), consumedLength: rawOutput.length };
    }
    const newText = rawOutput.slice(lastLen);
    // Prepend the last partial line if we cut mid-line
    let parseStart = lastLen;
    if (lastLen > 0) {
      const prevNewline = rawOutput.lastIndexOf('\n', lastLen - 1);
      if (prevNewline >= 0) parseStart = prevNewline + 1;
    }
    const suffix = rawOutput.slice(parseStart);
    const newEntries = parseEntries(suffix);
    // Merge with cached entries, handling gap markers
    const prevEntries = cache?.entries ?? [];
    let merged = [...prevEntries];
    if (newEntries.length > 0) {
      // Check for gap between last cached entry and first new entry
      const lastPrev = prevEntries[prevEntries.length - 1];
      const firstNew = newEntries[0];
      if (lastPrev && firstNew && firstNew.timestamp - lastPrev.timestamp > GAP_MARKER_THRESHOLD_MS) {
        const gapSec = Math.round((firstNew.timestamp - lastPrev.timestamp) / 1000);
        merged.push({ type: 'gap', timestamp: lastPrev.timestamp + GAP_MARKER_THRESHOLD_MS, payload: `gap ${gapSec}s` });
      }
      // Append new entries with adjusted indices
      for (let i = 0; i < newEntries.length; i++) {
        newEntries[i].index = merged.length + i;
      }
      merged.push(...newEntries);
    }
    state.outputParseCache.set(runId, { entries: merged, consumedLength: rawOutput.length });
    return { entries: merged, consumedLength: rawOutput.length };
  }

  function createEntryElement(entry) {
    const isSelected = state.selectedEntryIndex === entry.index;
    const dotColors = {
      text: 'var(--muted)', tool: 'var(--accent)', thinking: 'var(--violet)', error: 'var(--bad)',
      model_wait: 'var(--warn)', fallback: 'var(--warn)', system: 'var(--info)', gap: 'var(--muted)',
    };
    const dotColor = dotColors[entry.type] ?? 'var(--muted)';
    const markers = { text: '·', tool: '▸', thinking: '◆', error: '✕', model_wait: '⏳', fallback: '↗', system: 'ℹ', gap: '⏸' };
    const marker = markers[entry.type] ?? '·';

    let content;
    if (entry.type === 'gap') {
      content = h('div', { class: 'entry-gap' }, entry.payload);
    } else if (entry.type === 'text') {
      content = h('pre', { class: 'entry-text' }, entry.payload);
    } else if (entry.type === 'tool') {
      const { tool, detail, failed } = entry.payload;
      const expanded = state.expandedTools.has(entry.index);
      // Middle-truncate long paths in detail (keep filename visible)
      const truncateDetail = (detail) => {
        const maxLen = 120;
        if (detail.length <= maxLen) return detail;
        // Try to find a path-like segment and truncate the middle
        const pathMatch = detail.match(/(.+\/)([^/]+\.[a-z]+)(.*)/);
        if (pathMatch) {
          const [, prefix, filename, suffix] = pathMatch;
          const available = maxLen - filename.length - 3; // 3 for '…'
          if (available > 20) {
            const keepPrefix = Math.floor(available / 2);
            const keepSuffix = available - keepPrefix;
            return `${prefix.slice(-keepPrefix)}…${filename}${suffix.slice(0, keepSuffix)}`;
          }
        }
        // Fallback: simple middle truncation
        const half = Math.floor((maxLen - 1) / 2);
        return `${detail.slice(0, half)}…${detail.slice(-half)}`;
      };
      const displayDetail = truncateDetail(detail);
      content = h('div', { class: `entry-tool${failed ? ' failed' : ''}` },
        h('span', { class: 'tool-summary', title: `[${tool}] ${detail}` }, `[${tool}] ${displayDetail}`),
        h('button', {
          class: 'tool-expand small',
          type: 'button',
          'aria-label': expanded ? 'Collapse tool output' : 'Expand tool output',
          on: {
            click: (event) => {
              event.stopPropagation();
              if (expanded) state.expandedTools.delete(entry.index);
              else state.expandedTools.add(entry.index);
              renderEntries();
            },
          },
        }, expanded ? '▼' : '▶'),
        expanded ? h('pre', { class: 'tool-output' }, detail) : null,
      );
    } else if (entry.type === 'thinking') {
      const expanded = state.expandedTools.has(entry.index);
      const preview = String(entry.payload).split('\n').find((line) => line.trim()) ?? '';
      content = h('div', { class: 'entry-thinking' },
        h('button', {
          class: 'tool-expand small',
          type: 'button',
          'aria-label': expanded ? 'Collapse thinking' : 'Expand thinking',
          on: {
            click: (event) => {
              event.stopPropagation();
              if (expanded) state.expandedTools.delete(entry.index);
              else state.expandedTools.add(entry.index);
              renderEntries();
            },
          },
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

    const el = h('div', {
      class: `output-entry ${entry.type}${isSelected ? ' selected' : ''}`,
      'data-index': String(entry.index),
      on: {
        click: () => {
          state.selectedEntryIndex = entry.index;
          state.scrollLock = true;
          paintFollow();
          renderEntries();
        },
      },
    },
      h('div', { class: 'entry-gutter' },
        h('span', { class: 'entry-marker', style: `color: ${dotColor}` }, marker),
        h('span', { class: 'entry-dot', style: `background: ${dotColor}` }),
      ),
      content,
    );
    return el;
  }

  function renderEmpty(runId, raw, filteredCount) {
    let message;
    let action = null;
    if (!runId) {
      const hasTasks = currentProjectId ? laneData(currentProjectId).tasks.length > 0 : false;
      message = hasTasks
        ? 'No run selected — pick a task in Tasks or queue a new one.'
        : 'No run yet — queue a plan or prompt to get started.';
      action = h('button', {
        class: 'small primary',
        type: 'button',
        on: { click: () => state.lane?.focusTab('add') },
      }, icon('➕'), ' Add task');
    } else if (!raw) {
      message = state.outputLoading?.has(runId) ? 'Loading output…' : 'No output yet — waiting for the run to start…';
    } else if (filteredCount === 0) {
      message = 'No entries match the filter.';
      action = h('button', {
        class: 'small',
        type: 'button',
        on: { click: () => { state.outputFilter = ''; filterInput.value = ''; renderEntries(); } },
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

  /** Show-earlier button for 4.4 Earlier-entries window. */
  function renderShowEarlier(filteredCount, visibleCount) {
    const hidden = filteredCount - visibleCount - state.showEarlierCount;
    if (hidden <= 0) return null;
    return h('button', {
      class: 'show-earlier',
      type: 'button',
      title: `Show ${hidden} earlier entries`,
      on: { click: () => { state.showEarlierCount += 100; renderEntries(); } },
    }, icon('⬆️'), ` Show ${hidden} earlier entries`);
  }

  function renderEntries() {
    const runId = state.outputRunId;
    const raw = runId ? state.outputs.get(runId) ?? '' : '';
    let entries;
    if (raw) {
      const result = parseEntriesIncremental(raw, runId);
      entries = result.entries;
    } else {
      entries = [];
    }
    // Assign indices to all entries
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
    expandAllBtn.setAttribute('aria-label', allOpen ? 'Collapse all tool and thinking output' : 'Expand all tool and thinking output');
    expandAllGlyph.textContent = allOpen ? '⊟' : '⊞';
    const filter = state.outputFilter?.toLowerCase() ?? '';
    const filtered = entries.filter((entry) => !filter || JSON.stringify(entry.payload).toLowerCase().includes(filter));
    if (!filtered.length) {
      entriesContainer.replaceChildren(renderEmpty(runId, raw, filtered.length));
      return;
    }
    // 4.4 Earlier-entries window: show newest OUTPUT_ENTRIES_MAX + showEarlierCount
    const windowSize = OUTPUT_ENTRIES_MAX + state.showEarlierCount;
    const start = Math.max(0, filtered.length - windowSize);
    const visible = filtered.slice(start);
    // Append-only DOM: reuse existing entry elements where possible
    const existingChildren = Array.from(entriesContainer.children);
    const newChildren = [];
    for (let i = 0; i < visible.length; i++) {
      const entry = visible[i];
      const existing = existingChildren.find((c) => c.dataset.index === String(entry.index));
      if (existing) {
        // Reuse: just update selection state
        existing.classList.toggle('selected', state.selectedEntryIndex === entry.index);
        newChildren.push(existing);
      } else {
        newChildren.push(createEntryElement(entry));
      }
    }
    // Add show-earlier button at top if there are hidden entries
    const showEarlierBtn = renderShowEarlier(filtered.length, visible.length);
    if (showEarlierBtn) newChildren.unshift(showEarlierBtn);
    // Replace children efficiently
    if (entriesContainer.children.length === 0) {
      entriesContainer.replaceChildren(...newChildren);
    } else {
      // Clear and re-append (simpler than full diff for now; still avoids full re-parse)
      entriesContainer.replaceChildren(...newChildren);
    }
    if (!state.scrollLock) entriesContainer.scrollTop = entriesContainer.scrollHeight;
  }

  function paintMeter(contextTokens, contextWindow, source) {
    if (!contextTokens) {
      // No data yet: hide entirely instead of reserving space for a placeholder.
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

  function updateMeter(run) {
    if (!run) {
      paintMeter(null, null, null);
      return;
    }
    paintMeter(run.context_tokens, run.context_window, run.context_source);
  }

  function cssVar(name, fallback) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  }

  function drawSparkline(runs) {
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
    const color = lastVal < 0.5
      ? cssVar('--ok', '#65d6a6')
      : lastVal < 0.8 ? cssVar('--warn', '#f4c95d') : cssVar('--bad', '#ff7b7b');
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w - 2, height - lastVal * height, 3, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function paintTimeout(run) {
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

  function paintSelectedTask(tasks) {
    if (!state.viewTaskId) {
      taskChip.replaceChildren();
      return;
    }
    const task = tasks.find((item) => item.id === state.viewTaskId);
    if (!task) {
      taskChip.replaceChildren();
      return;
    }
    const label = taskLabel(task) || task.kind || 'task';
    taskChip.replaceChildren(
      h('span', { class: 'chip viewed-task', title: label },
        icon(task.kind === 'plan' ? '📋' : '💬'), ` Viewing ${shortText(label, 42)} `,
        h('button', {
          class: 'chip-reset',
          type: 'button',
          title: 'View the latest lane run instead',
          'aria-label': 'View latest lane run',
          on: {
            click: (event) => {
              event.stopPropagation();
              state.viewTaskId = null;
              render();
            },
          },
        }, 'View latest'),
      ),
    );
  }

  function paintModelAndSession(run, runs) {
    if (run?.model) {
      const windowSize = run.context_window ?? DEFAULT_CONTEXT_WINDOW;
      const modelName = run.model.split('/').pop() ?? run.model;
      modelEl.textContent = `🤖 ${modelName} • ${(windowSize / 1000).toFixed(0)}k ctx`;
      modelEl.hidden = false;
    } else {
      modelEl.textContent = '';
      modelEl.hidden = true;
    }
    if (run?.session_id) {
      sessionEl.textContent = `🔗 ${run.session_id.slice(0, 12)}… (${runs.length} runs)`;
      sessionEl.hidden = false;
    } else {
      sessionEl.textContent = '';
      sessionEl.hidden = true;
    }
  }

  function paintLive(running) {
    liveEl.textContent = running ? '● live' : '';
  }

  return {
    el,
    render: renderEntries,
    focus() {
      entriesContainer.focus();
    },
    setContext: (contextTokens, contextWindow, source) => paintMeter(contextTokens, contextWindow, source),
    tick(projectId, data) {
      if (projectId) currentProjectId = projectId;
      const lane = data ?? (currentProjectId ? laneData(currentProjectId) : null);
      const run = currentProjectId ? displayedRun(currentProjectId) : null;
      paintTimeout(run);
      if (currentProjectId) statusEl.textContent = statusLineText(currentProjectId);
      if (lane) paintLive(lane.running);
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
      paintSelectedTask(data.tasks);
      paintModelAndSession(run, data.runs);
      if (run) {
        updateMeter(run);
        ensureRunOutput(run.id);
      } else {
        updateMeter(null);
      }
      drawSparkline(data.runs);
      paintTimeout(run);
      statusEl.textContent = statusLineText(projectId);
      paintLive(data.running);
      renderEntries();
    },
  };
}
