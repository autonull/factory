// Output line parsing: turns a raw transcript string into structured entries.
// Pure — no DOM, no state mutation.
import { GAP_MARKER_THRESHOLD_MS } from '../shared/constants.js';

export const TOOL_EMOJI = {
  edit: '✏️', write: '📝', read: '📖', bash: '🐚', grep: '🔍', glob: '🗂️',
  task: '🤖', list: '📋', webfetch: '🌐', websearch: '🔎', patch: '🩹', todo: '☑️',
};
/** One emoji per entry kind (plain text entries stay quiet with a faint ·). */
export function entryEmoji(entry) {
  switch (entry.type) {
    case 'tool': return entry.payload.failed ? '❌' : (TOOL_EMOJI[entry.payload.tool] ?? '🔧');
    case 'thinking': return '💭';
    case 'error': return '🚨';
    case 'model_wait': return '🕒';
    case 'fallback': return '🔀';
    case 'gap': return '⏸️';
    case 'system': {
      const payload = String(entry.payload);
      if (payload.includes('[run.done]')) return '✅';
      if (payload.includes('[run.failed]')) return '❌';
      if (payload.includes('[run.stopped]')) return '⏹️';
      return '▶️';
    }
    default: return '';
  }
}
/** Parse a full raw output into entries (used on shrink / cache miss). */
export function parseEntries(rawOutput) {
  const entries = [];
  let currentEntry = null;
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
      currentEntry = {
        type: 'tool',
        timestamp: Date.now(),
        payload: { tool: match?.[1] ?? 'tool', detail: match?.[2]?.trim() || '', failed: line.includes(' failed') },
      };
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
  return entries;
}
/** Incremental parse: only parse the new suffix since last consumed length. */
export function parseEntriesIncremental(rawOutput, cache) {
  const lastLen = cache?.consumedLength ?? 0;
  if (rawOutput.length <= lastLen) {
    return { entries: parseEntries(rawOutput), consumedLength: rawOutput.length };
  }
  let parseStart = lastLen;
  if (lastLen > 0) {
    const prevNewline = rawOutput.lastIndexOf('\n', lastLen - 1);
    if (prevNewline >= 0) parseStart = prevNewline + 1;
  }
  const newEntries = parseEntries(rawOutput.slice(parseStart));
  const prevEntries = cache?.entries ?? [];
  let merged = [...prevEntries];
  if (newEntries.length > 0) {
    const lastPrev = prevEntries[prevEntries.length - 1];
    const firstNew = newEntries[0];
    if (lastPrev && firstNew && firstNew.timestamp - lastPrev.timestamp > GAP_MARKER_THRESHOLD_MS) {
      const gapSec = Math.round((firstNew.timestamp - lastPrev.timestamp) / 1000);
      merged.push({ type: 'gap', timestamp: lastPrev.timestamp + GAP_MARKER_THRESHOLD_MS, payload: `gap ${gapSec}s` });
    }
    for (let i = 0; i < newEntries.length; i++) {
      newEntries[i].index = merged.length + i;
    }
    merged.push(...newEntries);
  }
  return { entries: merged, consumedLength: rawOutput.length };
}
