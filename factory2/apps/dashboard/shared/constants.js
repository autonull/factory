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
export const TOAST_ERROR_DURATION = 5_000;
export const MODELS_LIST_CAP = 100;
export const FETCHED_MODELS_LIMIT = 200;
export const FONT_SIZE_MIN = 0.7;
export const FONT_SIZE_MAX = 1.3;
export const STALL_THRESHOLD_RATIO = 0.8;
export const OUTPUT_RENDER_MIN_MS = 200;
export const SCROLL_NEAR_BOTTOM_PX = 32;
export const SPARKLINE_OK_RATIO = 0.5;
export const SPARKLINE_WARN_RATIO = 0.8;

export const STATUS_ICONS = {
  running: '🏃', queued: '⏳', waiting: '🕒', blocked: '🚫', done: '✅', failed: '❌', stopped: '⏹️',
  idle: '⚪', pending: '⏳', error: '❌', warn: '⚠️', info: 'ℹ️', ready: '✅', cooling: '⏳', disabled: '⏸️',
  success: '✅', next: '▶', plan: '📝', prompt: '💬',
};

export const DISPATCHES = ['continue', 'fresh', 'fork'];
