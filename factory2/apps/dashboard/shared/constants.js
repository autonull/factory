export const DEFAULT_CONTEXT_WINDOW = 1_000_000;
export const URL_REVOKE_DELAY_MS = 1_000;
export const SPARKLINE_MAX_RUNS = 20;
export const SPARKLINE_WIDTH = 120;
export const SPARKLINE_HEIGHT = 24;
export const PREVIEW_LINES = 10;
export const EVENTS_DISPLAY_LIMIT = 300;
export const EVENTS_ARRAY_LIMIT = 2_000;
export const OUTPUT_ENTRIES_MAX = 250;
export const OUTPUT_MAX_BYTES = 512_000;
export const GAP_MARKER_THRESHOLD_MS = 5_000;
export const TOAST_DEFAULT_DURATION = 3_000;
export const MODELS_LIST_CAP = 100;
export const FETCHED_MODELS_LIMIT = 200;

export const STATUS_ICONS = {
  running: '🏃', queued: '⏳', waiting: '🕒', blocked: '🚫', done: '✅', failed: '❌', stopped: '⏹️',
  idle: '⚪', pending: '⏳', error: '❌', warn: '⚠️', info: 'ℹ️', ready: '✅', cooling: '⏳', disabled: '⏸️',
  success: '✅', next: '▶', plan: '📝', prompt: '💬',
};

export const DISPATCHES = ['continue', 'fresh', 'fork'];
