import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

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

export interface RunCapturedOutcome {
  exitCode: number | null;
  timedOut: boolean;
  aborted: boolean;
  spawnError?: string;
  durationMs: number;
}

export interface RunCapturedOptions {
  command: string;
  args?: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Timeout/abort kill policy: immediate group SIGKILL (`kill`) or
   * SIGTERM→SIGKILL escalation (`escalate`, default). */
  killOnTimeout?: 'kill' | 'escalate';
  /** After a timeout/abort kill, settle (destroying stdio) this long
   * after the kill if `close` never fires — a daemonized grandchild
   * can inherit the pipe and hold it open past SIGKILL. Omit with
   * `kill` = settle on the kill itself. */
  hardFinishMs?: number;
  onStdout?: (text: string) => void;
  onStderr?: (text: string) => void;
}

/** Shared spawn/timeout/kill/capture core (`.7` P1-8): detached group
 * spawn, StringDecoder-streamed stdout/stderr delivered to callbacks
 * (multibyte splits stay intact; decoder tails flush before settle),
 * clamped timeout + abort signal driving the caller's kill policy,
 * settle-once. Callers own accumulation caps and outcome mapping —
 * this core only reports raw facts. */
export function runCaptured(options: RunCapturedOptions): Promise<RunCapturedOutcome> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let spawnError: string | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    let hardTimer: NodeJS.Timeout | undefined;

    const child = spawn(options.command, options.args ?? [], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });

    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    const flushDecoders = () => {
      const outTail = stdoutDecoder.end();
      if (outTail) options.onStdout?.(outTail);
      const errTail = stderrDecoder.end();
      if (errTail) options.onStderr?.(errTail);
    };

    // Timer first: a pre-aborted signal settles synchronously below
    // (kill mode), before any later declaration could initialize.
    // The callback only fires async, after terminate() exists.
    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, clampTimeoutMs(options.timeoutMs));

    const settle = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (hardTimer) clearTimeout(hardTimer);
      options.signal?.removeEventListener('abort', onAbort);
      flushDecoders();
      resolve({
        exitCode,
        timedOut,
        aborted,
        ...(spawnError !== undefined ? { spawnError } : {}),
        durationMs: Date.now() - startedAt,
      });
    };

    const terminate = () => {
      if (options.killOnTimeout === 'kill') {
        killProcessGroup(child, 'SIGKILL');
        if (options.hardFinishMs === undefined) {
          settle(null);
          return;
        }
      } else {
        killTimer = escalateKill(child);
      }
      if (options.hardFinishMs !== undefined) {
        hardTimer = setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
          settle(null);
        }, options.hardFinishMs);
        hardTimer.unref();
      }
    };
    const onAbort = () => {
      aborted = true;
      terminate();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (options.signal?.aborted) onAbort();

    child.stdout?.on('data', (buffer: Buffer) => {
      const text = stdoutDecoder.write(buffer);
      if (text) options.onStdout?.(text);
    });
    child.stderr?.on('data', (buffer: Buffer) => {
      const text = stderrDecoder.write(buffer);
      if (text) options.onStderr?.(text);
    });
    child.on('error', (error) => {
      spawnError = error.message;
      settle(null);
    });
    child.on('close', (code) => settle(code));
  });
}
