import type { Task } from '@factory/shared';

export function formatTime(value: Date | string | null | undefined) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

export function formatDurationMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function statusTone(value: string) {
  if (['completed', 'finished', 'healthy', 'available', 'passed', 'connected'].includes(value)) {
    return 'ok';
  }
  if (['blocked', 'failed', 'crashed', 'error', 'down', 'unavailable', 'disconnected'].includes(value)) {
    return 'bad';
  }
  return 'warn';
}

const BADGE_ICONS: Record<string, string> = {
  completed: '✓', finished: '✓', passed: '✓', healthy: '●', available: '●',
  running: '▶', active: '▶', blocked: '⚠', failed: '✗', error: '✗', crashed: '✗',
  paused: '⏸', idle: '○', pending: '…', disconnected: '✗', unavailable: '⚠', down: '⚠',
};

export function Badge({ value }: { value: string }) {
  const icon = BADGE_ICONS[value];
  return <span className={`badge ${statusTone(value)}`}>{icon ? `${icon} ${value}` : value}</span>;
}

const CYCLING_STATES = ['selecting', 'preparing', 'executing', 'checking', 'reviewing', 'verifying', 'committing'];

export function stateDot(state: string): string {
  if (CYCLING_STATES.includes(state)) return 'connected';
  if (state === 'blocked' || state === 'error') return 'disconnected';
  if (state === 'paused') return 'connecting';
  return 'idle';
}

export function taskLabel(task: Task): string {
  return task.kind === 'maintenance'
    ? (task.meta.promptJobName ?? task.path)
    : task.path;
}

export type BuiltInTemplate = { name: string; description: string; prompt: string };
export type QuickPrompt = { name: string; prompt: string; requireCommit: boolean };

export const PROMPT_VARIABLE_LIST = [
  'project.name', 'project.repoPath', 'project.maxContinuations',
  'task.path', 'task.plan', 'task.kind', 'task.content',
  'task.continuationCount', 'task.lastProgress', 'task.commits',
  'task.feedback', 'git.branch', 'git.status', 'git.recent',
  'maintenance.name', 'maintenance.description', 'maintenance.prompt',
];
