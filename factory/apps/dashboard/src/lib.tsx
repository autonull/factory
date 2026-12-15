import type { ReactNode } from 'react';
import type { AgentInfo, Execution, LaneSession, Model, Turn } from '@factory/shared';

export { errorMessage } from '@factory/shared';

export { formatAgo, formatTime } from './time';

export { readLocal, writeLocal, removeLocal, readJSON } from './storage';
/** onBlur for numeric fields: revert empty/invalid/below-min to current, else save when changed. */
export function blurInt(current: number, min: number, save: (value: number) => void) {
  return (event: { target: { value: string } }) => {
    const raw = event.target.value.trim();
    const value = Number(raw);
    if (raw === '' || !Number.isInteger(value) || value < min) {
      event.target.value = String(current);
      return;
    }
    if (value !== current) save(value);
  };
}
/** onBlur for text fields: revert empty to current, else save the trimmed value when changed. */
export function blurText(current: string, save: (value: string) => void) {
  return (event: { target: { value: string } }) => {
    const value = event.target.value.trim();
    if (!value) {
      event.target.value = current;
      return;
    }
    if (value !== current) save(value);
  };
}
export function formatDurationMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Clickable detected-plan chips: prompt-line starters queue one on click. */
export function PlanChips({ candidates, active, label = 'Detected:', onPick }: {
  candidates: string[];
  active?: string;
  label?: string;
  onPick: (file: string) => void;
}) {
  if (candidates.length === 0) return null;
  return (
    <span className="row">
      <span className="muted small">{label}</span>
      {candidates.map((file) => (
        <button
          key={file}
          type="button"
          className="small-btn"
          aria-pressed={active === undefined ? undefined : active === file}
          onClick={() => onPick(file)}
        >
          {file}
        </button>
      ))}
    </span>
  );
}

/** `<datalist>` of OpenCode agents for `list="…"` inputs (Settings/PromptLine). */
export function AgentOptions({ agents, id }: { agents: AgentInfo[] | undefined; id: string }) {
  return (
    <datalist id={id}>
      {(agents ?? []).map((agent) => (
        <option key={agent.id} value={agent.id}>{agent.description || agent.name}</option>
      ))}
    </datalist>
  );
}

export function modelForExecution(models: Model[], execution: Execution | null | undefined) {
  return models.find((model) => model.id === execution?.modelId);
}

export { laneHref, parseProjectRoute } from './routes';

function statusTone(value: string) {
  if (['completed', 'finished', 'healthy', 'available', 'passed', 'connected'].includes(value)) {
    return 'ok';
  }
  if (['blocked', 'failed', 'crashed', 'error', 'down', 'unavailable', 'disconnected'].includes(value)) {
    return 'bad';
  }
  // Actively cycling lanes are progress, not a warning; paused is the only
  // attention state here. Everything else (idle, info, pending, unknown…)
  // is neutral — the old amber fallback made normal states look broken.
  if (['selecting', 'preparing', 'executing', 'checking', 'reviewing', 'verifying', 'committing', 'advancing', 'running', 'active'].includes(value)) {
    return 'run';
  }
  if (['warn', 'paused'].includes(value)) return 'warn';
  return 'neutral';
}

const BADGE_ICONS: Record<string, string> = {
  completed: '✓', finished: '✓', passed: '✓', healthy: '●', available: '●', clean: '✓',
  running: '▶', active: '▶', executing: '▶', advancing: '▶', verifying: '✓', checking: '✓',
  committing: '⎇', reviewing: '◐', preparing: '…', selecting: '…', queued: '…',
  blocked: '⚠', failed: '✗', error: '✗', crashed: '✗',
  paused: '⏸', idle: '○', pending: '…', skipped: '↷', disconnected: '✗', unavailable: '⚠', down: '⚠',
};

export function Badge({ value, label }: { value: string; label?: string }) {
  const icon = BADGE_ICONS[value];
  const text = label ?? value;
  return <span className={`badge ${statusTone(value)}`}>{icon ? `${icon} ${text}` : text}</span>;
}

/**
 * Two-step confirm button (see `useArmed`): first click arms (danger
 * styling + confirm label/title), second click runs `onConfirm`.
 * Pass the shared `useArmed()` return so keyed arming stays coordinated.
 */
export function ArmedButton({
  armed, armKey, busy, label, confirmLabel, title, confirmTitle, className, onConfirm,
}: {
  armed: { isArmed(key?: string): boolean; arm(action: () => void, key?: string): void };
  armKey?: string;
  busy?: boolean;
  label: ReactNode;
  confirmLabel: ReactNode;
  title?: string;
  confirmTitle?: string;
  className?: string;
  onConfirm: () => void;
}) {
  const isArmed = armed.isArmed(armKey);
  return (
    <button
      type="button"
      className={isArmed ? 'danger' : className}
      disabled={busy}
      title={isArmed ? confirmTitle ?? title : title}
      onClick={() => armed.arm(onConfirm, armKey)}
    >
      {isArmed ? confirmLabel : label}
    </button>
  );
}
/** ↑/↓ reorder pair with per-item aria labels (icon-only buttons). */
export function MoveButtons({ label, busy, upDisabled, downDisabled, onMove }: {
  label: string;
  busy?: boolean;
  upDisabled?: boolean;
  downDisabled?: boolean;
  onMove: (delta: 1 | -1) => void;
}) {
  return (
    <>
      <button type="button" disabled={busy || upDisabled} title={`Move ${label} up`} aria-label={`Move ${label} up`} onClick={() => onMove(-1)}>↑</button>
      <button type="button" disabled={busy || downDisabled} title={`Move ${label} down`} aria-label={`Move ${label} down`} onClick={() => onMove(1)}>↓</button>
    </>
  );
}

/** Inline error line (`role=alert`), rendered only when `when` is truthy. */
export function ErrorNote({ when, children }: { when?: unknown; children?: ReactNode }) {
  if (!when) return null;
  return <div className="error small" role="alert">{children}</div>;
}

/** Inline status line (`role=status`), rendered only when `when` is truthy. */
export function StatusNote({ when, muted = false, children }: { when?: unknown; muted?: boolean; children?: ReactNode }) {
  if (!when) return null;
  return <div className={`${muted ? 'muted ' : ''}small`} role="status">{children}</div>;
}

const CYCLING_STATES = ['selecting', 'preparing', 'executing', 'checking', 'reviewing', 'verifying', 'committing', 'advancing'];

/** True while a lane is actively cycling through pipeline states. */
export function isCyclingState(state: string): boolean {
  return CYCLING_STATES.includes(state);
}

/** True for lane states surfaced with the ⚠ attention marker. */
export function isBlockedState(state: string): boolean {
  return state === 'blocked' || state === 'error';
}

export function stateDot(state: string): string {
  if (isCyclingState(state)) return 'connected';
  if (isBlockedState(state)) return 'disconnected';
  if (state === 'paused') return 'connecting';
  return 'idle';
}

export function turnLabel(turn: Turn): string {
  if (turn.kind !== 'maintenance') return turn.path;
  const name = turn.meta.promptJobName;
  // One-off pasted prompts share a generic name; the prompt's first line is
  // the only thing that tells queued one-offs apart.
  if (name && name !== 'One-off prompt') return name;
  return turn.meta.promptPreview ?? name ?? turn.path;
}

/** Compact token count: `850`, `9.4k`, `1.2M` (gauge readouts, §3 strip). */
export function formatTokens(value?: number): string {
  if (value === undefined) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

/** 5-block occupancy bar for a percent (0–100); empty when unknown. */
export function ctxBar(percent?: number): string {
  if (percent === undefined || !Number.isFinite(percent)) return '';
  const filled = Math.max(0, Math.min(5, Math.round((percent / 100) * 5)));
  return '▓'.repeat(filled) + '░'.repeat(5 - filled);
}

/** Context-gauge thresholds (`.8` §2.3) — display mirror; the gates
 * chain (`gates/service.ts`) owns enforcement. */
export const CONTEXT_WARN_PERCENT = 70;
export const CONTEXT_BLOCK_PERCENT = 90;

/** Occupancy percent of the lane session gauge, when both readings exist. */
export function gaugePercent(session?: LaneSession): number | undefined {
  if (session?.contextTokens === undefined || !session.contextLimit) return undefined;
  return Math.round((session.contextTokens / session.contextLimit) * 100);
}

/** One-line ctx gauge for the status strip / dispatch toggle, or
 * undefined when the lane session has no reading yet. Unknown limit ⇒
 * absolute tokens only, never a fabricated percent (§2.3). */
export function gaugeText(session?: LaneSession): string | undefined {
  if (session?.contextTokens === undefined) return undefined;
  const tokens = formatTokens(session.contextTokens);
  if (!session.contextLimit) return `ctx ${tokens}`;
  const percent = Math.round((session.contextTokens / session.contextLimit) * 100);
  return `ctx ${ctxBar(percent)} ${percent}% · ${tokens}/${formatTokens(session.contextLimit)}`;
}

export function reasonLabel(reason: string): string {
  const labels: Record<string, string> = {
    dirty_worktree: 'Dirty work tree',
    commit_missing: 'Commit missing',
    commit_approval_required: 'Commit approval',
    verification_failed: 'Verification failed',
    verification_unavailable: 'Verification unavailable',
    verification_error: 'Verification error',
    review_failed: 'Review failed',
    review_limit: 'Review limit reached',
    review_missing_status: 'Review verdict missing',
    retry_limit: 'Retry limit reached',
    execution_failure_limit: 'Execution failure limit',
    continuation_limit: 'Continuation limit reached',
    generator_limit: 'Generator limit reached (turns per run/item)',
    context_full: 'Session context nearly full — wrap up or go Fresh',
    session_missing: 'Session no longer exists — queue a Fresh turn',
    no_available_model: 'No available model',
    todo_missing: 'Plan file missing',
    repo_missing: 'Repository missing',
    reconciler_error: 'Internal error (repeated)',
  };
  return labels[reason] ?? reason.replace(/_/g, ' ');
}

