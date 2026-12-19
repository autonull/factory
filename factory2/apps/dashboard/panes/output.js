import { h, icon, STATUS_ICONS, badgeIcon, statusBadge, fmtDuration, scheduleOutputRender, ensureRunOutput, call, fail, toast } from '../app.js';
import { MAX_OUTPUT_CHARS, DEFAULT_CONTEXT_WINDOW, SPARKLINE_MAX_RUNS, URL_REVOKE_DELAY_MS, OUTPUT_ENTRIES_MAX } from '../shared/constants.js';
import { makeSelect, makeButton, makeInput, makeTextarea, makeForm } from '../shared/dom.js';

let state;
let laneDock;
let outputEl = null;

export function setSharedRefs(refs) {
  state = refs.state;
  laneDock = refs.laneDock;
}

function createOutputPane() {
  const statusEl = h('span', { id: 'output-status' });
  const liveEl = h('span', { id: 'output-live' });
  const statsEl = h('div', { class: 'row small stats', 'aria-label': 'Run counts' });
  const meterEl = h('span', { id: 'context-meter', class: 'context-meter', 'aria-label': 'Context usage' });
  const timeoutEl = h('span', { id: 'output-timeout', class: 'timeout-countdown', 'aria-live': 'polite' });
  const modelEl = h('span', { id: 'output-model', class: 'model-badge' });
  const sessionEl = h('span', { id: 'output-session', class: 'session-badge' });
  const sparklineEl = h('canvas', { id: 'output-sparkline', class: 'context-sparkline', width: '120', height: '24', 'aria-label': 'Context usage trend' });
  const fontSizeEl = h('input', {
    type: 'range', min: '0.7', max: '1.3', step: '0.05', value: String(state.fontSize),
    'aria-label': 'Font size', class: 'font-size-slider', title: 'Font size (0.7–1.3rem)',
    on: { input: (event) => {
      state.fontSize = parseFloat(event.target.value);
      document.documentElement.style.setProperty('--output-font-size', state.fontSize + 'rem');
      localStorage.setItem('factory2.fontSize', String(state.fontSize));
    } },
  });
  const entriesContainer = h('div', { class: 'output-entries', tabindex: 0, 'aria-label': 'Structured output log' });
  const filterInput = h('input', {
    type: 'search', placeholder: 'Filter entries…', class: 'output-filter', 'aria-label': 'Filter output entries',
    on: { input: (event) => { state.outputFilter = event.target.value; renderEntries(); } },
  });
  const currentText = () => {
    const runId = state.outputRunId;
    return runId ? state.outputs.get(runId) ?? '' : '';
  };
  const copyBtn = makeButton({ label: 'Copy', title: 'Copy the full transcript', icon: '📋', class: 'output-action', onClick: async () => {
    const text = currentText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('Transcript copied');
    } catch {
      toast('Copy failed — clipboard blocked', 'error');
    }
  }});
  const copyRunIdBtn = makeButton({ label: 'Run ID', title: 'Copy run ID', icon: '🆔', class: 'output-action', onClick: async () => {
    const runId = state.outputRunId;
    if (!runId) return;
    try {
      await navigator.clipboard.writeText(runId);
      toast('Run ID copied');
    } catch {
      toast('Copy failed — clipboard blocked', 'error');
    }
  }});
  const downloadBtn = makeButton({ label: 'Download', title: 'Download the transcript as a .log file', icon: '💾', class: 'output-action', onClick: () => {
    const runId = state.outputRunId;
    const text = currentText();
    if (!runId || !text) return;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = h('a', { href: url, download: `run-${runId.slice(0, 8)}.log` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), URL_REVOKE_DELAY_MS);
  }});
  const expandAllGlyph = h('span', { class: 'emoji', 'aria-hidden': 'true' }, '⊞');
  const expandAllBtn = makeButton({ label: '', title: 'Expand or collapse all tool output', icon: '⊞', class: 'output-action', onClick: () => {
    const tools = state.outputEntries.filter((entry) => entry.type === 'tool');
    const allOpen = tools.length > 0 && tools.every((entry) => state.expandedTools.has(entry.index));
    if (allOpen) state.expandedTools.clear();
    else for (const entry of tools) state.expandedTools.add(entry.index);
    renderEntries();
  }});
  expandAllBtn.prepend(expandAllGlyph);

  const stopBtn = makeButton({ label: 'Stop', title: 'Stop the active run (Esc)', icon: '⏹️', class: 'stop', onClick: () => call('task.stop').catch(fail) });
  const continueBtn = makeButton({ label: 'Continue', title: 'Queue continue-plan for the current plan (C)', icon: '▶️', class: 'continue', onClick: () => continuePlan() });
  const retryBtn = makeButton({ label: 'Retry', title: 'Retry the last failed or stopped task (R)', icon: '🔄', class: 'retry', onClick: () => retryLast() });
  const wrapupBtn = makeButton({ label: 'Wrap-up', title: 'Wrap up — finish and commit (W)', icon: '🏁', class: 'wrapup', onClick: () => wrapUp() });

  const el = h('div', { class: 'pane pane-output' },
    h('div', { class: 'spread output-head' },
      h('div', { class: 'row small muted' }, statusEl, liveEl, meterEl, timeoutEl, modelEl, sessionEl, copyBtn, downloadBtn, copyRunIdBtn),
      h('div', { class: 'row small stats' }, statsEl, sparklineEl),
      h('div', { class: 'row small output-toolbar' }, expandAllBtn, fontSizeEl, filterInput),
    ),
    entriesContainer,
    h('div', { class: 'row actions' }, stopBtn, continueBtn, retryBtn, wrapupBtn),
  );

  const stageChip = (count, label, tone = '') =>
    h('span', { class: `stage-chip ${tone}`.trim() }, badgeIcon(label), ` ${count} ${label}`);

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
        const tool = match[1];
        const detail = match[2]?.trim() || '';
        currentEntry = {
          type: 'tool',
          timestamp: Date.now(),
          payload: { tool, detail, failed: line.includes(' failed') },
        };
        // Track last tool and file
        lastTool = tool;
        // Extract file path from detail (e.g., "path/to/file.ts" or "path/to/file.ts 1: hello")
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
          currentEntry.payload += '\n' + line;
        }
      }
    }
    if (currentEntry) entries.push(currentEntry);
    if (runId) state.outputMeta.set(runId, { lastTool, currentFile });
    return entries;
  }

  function renderEntry(entry, index) {
    const filter = state.outputFilter?.toLowerCase() ?? '';
    const match = !filter || JSON.stringify(entry.payload).toLowerCase().includes(filter);
    if (!match) return null;

    const isSelected = state.selectedEntryIndex === index;
    const dotColors = {
      text: 'var(--muted)',
      tool: 'var(--accent)',
      thinking: '#a855f7',
      error: 'var(--bad)',
      model_wait: 'var(--warn)',
      fallback: 'var(--warn)',
      system: 'var(--info)',
    };
    const dotColor = dotColors[entry.type] ?? 'var(--muted)';
    const markers = { text: '·', tool: '▸', thinking: '◆', error: '✕', model_wait: '⏳', fallback: '↗', system: 'ℹ' };
    const marker = markers[entry.type] ?? '·';

    let content;
    if (entry.type === 'text') {
      content = h('pre', { class: 'entry-text' }, entry.payload);
    } else if (entry.type === 'tool') {
      const { tool, detail, failed } = entry.payload;
      const expanded = state.expandedTools.has(entry.index);
      content = h('div', { class: `entry-tool${failed ? ' failed' : ''}` },
        h('span', { class: 'tool-summary' }, `[${tool}] ${detail}`),
        h('button', {
          class: 'tool-expand small',
          'aria-label': expanded ? 'Collapse tool output' : 'Expand tool output',
          on: { click: () => { if (expanded) state.expandedTools.delete(entry.index); else state.expandedTools.add(entry.index); renderEntries(); } },
        }, expanded ? '▼' : '▶'),
        expanded ? h('pre', { class: 'tool-output' }, detail) : null,
      );
    } else if (entry.type === 'thinking') {
      content = h('div', { class: 'entry-thinking' }, h('span', { class: 'thinking-label' }, 'Thinking…'), h('pre', { class: 'thinking-content' }, entry.payload));
    } else if (entry.type === 'error') {
      content = h('div', { class: 'entry-error' }, entry.payload);
    } else if (entry.type === 'model_wait' || entry.type === 'fallback') {
      content = h('div', { class: `entry-model-wait ${entry.type}` }, entry.payload);
    } else {
      content = h('div', { class: 'entry-system' }, entry.payload);
    }

    return h('div', {
      class: `output-entry ${entry.type}${isSelected ? ' selected' : ''}`,
      'data-index': String(index),
      on: { click: () => { state.selectedEntryIndex = index; renderEntries(); entriesContainer.scrollTop = entriesContainer.scrollHeight; } },
    },
      h('div', { class: 'entry-gutter' }, h('span', { class: 'entry-marker', style: `color: ${dotColor}` }, marker), h('span', { class: 'entry-dot', style: `background: ${dotColor}` })),
      content,
    );
  }

  function renderEntries() {
    const runId = state.outputRunId;
    const raw = runId ? state.outputs.get(runId) ?? '' : '';
    const entries = raw ? parseEntries(raw, runId) : [];
    entries.forEach((entry, index) => { entry.index = index; });
    state.outputEntries = entries;
    copyBtn.disabled = !raw;
    downloadBtn.disabled = !raw;
    copyRunIdBtn.disabled = !raw;
    const tools = entries.filter((entry) => entry.type === 'tool');
    const allOpen = tools.length > 0 && tools.every((entry) => state.expandedTools.has(entry.index));
    expandAllBtn.disabled = tools.length === 0;
    expandAllBtn.title = allOpen ? 'Collapse all tool output' : 'Expand all tool output';
    expandAllBtn.setAttribute('aria-label', allOpen ? 'Collapse all tool output' : 'Expand all tool output');
    expandAllGlyph.textContent = allOpen ? '⊟' : '⊞';
    const filtered = entries.filter((e) => {
      const filter = state.outputFilter?.toLowerCase() ?? '';
      return !filter || JSON.stringify(e.payload).toLowerCase().includes(filter);
    });
    if (state.selectedEntryIndex >= filtered.length) state.selectedEntryIndex = filtered.length - 1;
    const start = Math.max(0, filtered.length - OUTPUT_ENTRIES_MAX);
    const visible = filtered.slice(start);
    const offset = start;
    if (visible.length === 0) {
      const message = !runId
        ? 'No run selected — queue a task or pick one in Tasks.'
        : !raw
          ? (state.outputLoading?.has(runId) ? 'Loading output…' : 'No output yet — waiting for the run to start…')
          : 'No entries match the filter.';
      entriesContainer.replaceChildren(h('p', { class: 'empty output-empty' }, message));
      return;
    }
    entriesContainer.replaceChildren(...visible.map((entry, i) => renderEntry(entry, i + offset)));
    if (!state.scrollLock) entriesContainer.scrollTop = entriesContainer.scrollHeight;
  }

  function paintMeter(contextTokens, contextWindow, source) {
    if (!contextTokens || !contextWindow) {
      meterEl.textContent = '🧠 —';
      return;
    }
    if (source === 'fallback') {
      meterEl.textContent = `🧠 ${(contextTokens / 1000).toFixed(1)}k tokens (window unknown)`;
      return;
    }
    const percent = Math.round((contextTokens / contextWindow) * 100);
    const colorClass = percent < 50 ? 'green' : percent < 80 ? 'amber' : 'red';
    meterEl.innerHTML = `<span class="meter-label">🧠</span> <div class="meter-track"><div class="meter-fill ${colorClass}" style="width: ${percent}%"></div></div> <span class="meter-value">${percent}%</span> <span class="meter-detail">${(contextTokens/1000).toFixed(1)}k / ${(contextWindow/1000).toFixed(1)}k</span>`;
  }

  function updateMeter(run) {
    if (!run) { meterEl.textContent = ''; return; }
    paintMeter(run.context_tokens, run.context_window, run.context_source);
  }

  function drawSparkline(runs) {
    const ctx = sparklineEl.getContext('2d');
    if (!ctx) return;
    const data = runs
      .slice(-SPARKLINE_MAX_RUNS)
      .map(r => r.context_tokens ? r.context_tokens / (r.context_window || DEFAULT_CONTEXT_WINDOW) : null)
      .filter(v => v !== null);
    if (data.length < 2) { ctx.clearRect(0, 0, 120, 24); return; }
    const w = 120, h = 24;
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    data.forEach((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - v * h;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    const lastVal = data[data.length - 1];
    const color = lastVal < 0.5 ? 'var(--ok)' : lastVal < 0.8 ? 'var(--warn)' : 'var(--bad)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w - 2, h - lastVal * h, 3, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  return {
    el,
    render: renderEntries,
    setContext: (contextTokens, contextWindow, source) => paintMeter(contextTokens, contextWindow, source),
    update(projectId, data) {
      const { running, queued, tasks, runs, retryable } = data;
      stopBtn.disabled = !running;
      retryBtn.disabled = !retryable;
      liveEl.textContent = running ? '● live' : '';
      const failed = tasks.filter((t) => t.status === 'failed').length;
      const done = tasks.filter((t) => t.status === 'done').length;
      statsEl.replaceChildren(
        stageChip(running ? 1 : 0, 'running', running ? 'live' : ''),
        stageChip(queued.length, 'queued', queued.length ? 'warn' : ''),
        stageChip(done, 'done', done ? 'ok' : ''),
        stageChip(failed, 'failed', failed ? 'bad' : ''),
        h('span', { class: 'stage-chip muted' }, icon('📊'), ` ${runs.length} run${runs.length === 1 ? '' : 's'}`),
      );

      const run = displayedRun(projectId);
      if (run && running && run.started_at) {
        const timeoutMs = 3_600_000;
        const elapsed = Date.now() - run.started_at;
        const remaining = Math.max(0, timeoutMs - elapsed);
        const mins = Math.floor(remaining / 60000);
        const secs = Math.floor((remaining % 60000) / 1000);
        timeoutEl.textContent = remaining > 0 ? `⏱ ${mins}:${String(secs).padStart(2, '0')}` : '';
        timeoutEl.className = 'timeout-countdown' + (remaining < 300000 ? ' warn' : remaining < 60000 ? ' danger' : '');
      } else {
        timeoutEl.textContent = '';
      }

      if (run?.model) {
        const window = run.context_window ?? DEFAULT_CONTEXT_WINDOW;
        const modelName = run.model.split('/').pop() ?? run.model;
        modelEl.textContent = `🤖 ${modelName} • ${(window/1000).toFixed(0)}k ctx`;
        modelEl.className = 'model-badge';
      } else {
        modelEl.textContent = '';
      }

      if (run?.session_id) {
        const sessionShort = run.session_id.slice(0, 12) + '…';
        sessionEl.textContent = `🔗 ${sessionShort} (${runs.length} runs)`;
        sessionEl.className = 'session-badge';
      } else {
        sessionEl.textContent = '';
      }

      drawSparkline(runs);

      const nextRunId = run?.id ?? null;
      if (nextRunId !== state.outputRunId) state.expandedTools.clear();
      state.outputRunId = nextRunId;
      if (run) {
        updateMeter(run);
        ensureRunOutput(run.id);
      }
      renderEntries();
      updateStatusLine();
    },
  };
}

export { createOutputPane };