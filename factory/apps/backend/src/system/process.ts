import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Clamp a setTimeout delay to [1, 2^31-1] (Node overflow guard). */
export function clampTimeoutMs(ms: number): number {
  return Math.min(Math.max(ms, 1), 2_147_483_647);
}
/** Signal a child's whole process group (detached spawn), falling back to the child. */
export function killProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (child.pid) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    child.kill(signal);
  }
}
/** Signal the group led by `pid`, falling back to `pid` itself; gone is silent. */
export function killProcessGroupByPid(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // Process already gone.
    }
  }
}
/** SIGTERM now, SIGKILL after `graceMs`; caller clears the returned timer on settle. */
export function escalateKill(child: ChildProcess, graceMs = 5_000): NodeJS.Timeout {
  killProcessGroup(child, 'SIGTERM');
  const timer = setTimeout(() => killProcessGroup(child, 'SIGKILL'), graceMs);
  timer.unref();
  return timer;
}

function signalZero(target: number): boolean {
  try {
    process.kill(target, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but is owned by another user.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  return signalZero(pid);
}

/** True when any process remains in the group led by `pid`. */
export function processGroupAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  return signalZero(-pid);
}

/** Command line of `pid`, or null when /proc is unavailable for it. */
export function procCmdline(pid: number): string | null {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
  } catch {
    return null;
  }
}
