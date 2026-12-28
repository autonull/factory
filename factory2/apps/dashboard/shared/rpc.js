// WebSocket RPC, toasts, output streaming, and the connection lifecycle.
// Imports only the live `state` object from state-core — acyclic.
import { state } from './state-core.js';
import {
  EVENTS_ARRAY_LIMIT, OUTPUT_MAX_BYTES, TOAST_DEFAULT_DURATION, TOAST_ERROR_DURATION,
  OUTPUT_RENDER_MIN_MS,
} from './constants.js';
import { render, parseRoute } from './shell.js';

let ws;
let nextId = 1;
let outputTimer = 0;
let lastOutputRenderAt = 0;
const pending = new Map();

export function call(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    if (!ws || ws.readyState !== 1) { pending.delete(id); reject(new Error('not connected')); return; }
    ws.send(JSON.stringify({ id, method, params }));
  });
}

export function fail(error) {
  const message = error instanceof Error ? error.message : String(error);
  state.notice = message;
  toast(message, 'error', TOAST_ERROR_DURATION);
}

export function toast(message, type = 'info', duration = TOAST_DEFAULT_DURATION) {
  const text = String(message ?? '');
  const id = Date.now() + Math.random();
  state.toasts.push({ id, message: text, type, duration });
  render();
  setTimeout(() => {
    state.toasts = state.toasts.filter((item) => item.id !== id);
    render();
  }, duration);
}

export function appendOutput(runId, text) {
  const next = (state.outputs.get(runId) ?? '') + text;
  state.outputs.set(runId, next.length > OUTPUT_MAX_BYTES ? next.slice(-OUTPUT_MAX_BYTES) : next);
  state.runActivity.set(runId, Date.now());
  if (runId === state.outputRunId) {
    state.lastOutputAt = Date.now();
    scheduleOutputRender();
  }
  state.lane?.notifyOutput(runId);
}
export function scheduleOutputRender() {
  // Streaming chunks can arrive many times per second; re-parsing/rebuilding
  // the whole entry DOM every frame wastes CPU and janks scrolling. Render
  // at most every 200ms (trailing edge included); snapshot-driven lane
  // updates still render immediately on run completion.
  if (outputTimer) return;
  const waitMs = Math.max(0, OUTPUT_RENDER_MIN_MS - (Date.now() - lastOutputRenderAt));
  outputTimer = setTimeout(() => {
    outputTimer = 0;
    lastOutputRenderAt = Date.now();
    state.lane?.renderOutput?.();
  }, waitMs);
}
export function ensureRunOutput(runId) {
  if (!runId || state.outputs.has(runId) || state.outputLoading.has(runId)) return;
  state.outputLoading.add(runId);
  call('run.get', { id: runId })
    .then((run) => {
      if (!state.outputs.has(run.id)) state.outputs.set(run.id, run.output ?? '');
      if (state.outputRunId === run.id) scheduleOutputRender();
      state.lane?.notifyOutput(run.id);
    })
    .catch(() => { /* output stays empty until the run streams */ })
    .finally(() => state.outputLoading.delete(runId));
}
export function ensureInfo(projectId) {
  if (state.info?.projectId === projectId) return;
  call('project.info', { id: projectId })
    .then((info) => {
      const route = parseRoute();
      if (route.view !== 'lane' || route.projectId !== projectId) return;
      state.info = { ...info, projectId };
      render();
    })
    .catch(() => { /* info stays null */ });
}

/* ------------------------------------------------------------------ */
/* WebSocket + lifecycle                                              */
/* ------------------------------------------------------------------ */
export function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const banner = () => document.querySelector('.conn-banner');
  ws = new WebSocket(`${protocol}//${location.host}/ws`);
  ws.onopen = () => {
    banner()?.classList.add('hidden');
    state.ready = true;
    call('prompt.presets').then((list) => {
      state.presets = list ?? [];
      render();
    }).catch(() => { /* presets optional */ });
    call('event.list', { limit: 200 }).then((list) => {
      state.events = list ?? [];
      refreshEventViews();
    }).catch(() => { /* retried on reconnect */ });
    render();
  };
  ws.onclose = () => {
    banner()?.classList.remove('hidden');
    state.ready = false;
    setTimeout(connect, 1500);
  };
  ws.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.type === 'snapshot') {
      state.snapshot = msg.snapshot ?? state.snapshot;
      if (!state.snapshot.limits) state.snapshot.limits = {};
      render();
    } else if (msg.type === 'event') {
      state.events.unshift(msg.event);
      if (state.events.length > EVENTS_ARRAY_LIMIT) state.events.length = EVENTS_ARRAY_LIMIT;
      refreshEventViews();
    } else if (msg.type === 'output') {
      appendOutput(msg.runId, msg.text);
    } else if (msg.type === 'context') {
      const run = state.snapshot.runs?.find((item) => item.id === msg.runId);
      if (run) {
        run.context_tokens = msg.contextTokens;
        run.context_window = msg.contextWindow;
        run.context_source = msg.source;
      }
      if (msg.runId === state.outputRunId) {
        state.lane?.setContext?.(msg.contextTokens, msg.contextWindow, msg.source);
      }
      state.lane?.notifyContext?.(msg.runId);
      state.lane?.refreshHeader?.();
    } else if ('id' in msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error));
      else entry.resolve(msg.result);
    }
  };
}

export function refreshEventViews() {
  if (state.activityRefresh) state.activityRefresh();
  else if (state.lane) state.lane.refreshEvents();
}

