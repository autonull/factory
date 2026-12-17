import { execa } from 'execa';
import type { FactoryConfig } from './config.js';
import { createLogger } from './logger.js';

const log = createLogger('adapter');

export interface OpencodeOutput {
  type: string;
  sessionID?: string;
  part?: Record<string, unknown>;
  error?: { message?: unknown };
}

export interface AdapterResult {
  sessionId: string | null;
  output: string;
  error: string | null;
  exitCode: number | null;
  timedOut: boolean;
  pid: number | null;
}

export interface AdapterChild {
  pid: number;
  kill: (signal?: string) => void;
  promise: Promise<AdapterResult>;
}

export interface AdapterCallbacks {
  onOutput: (text: string) => void;
  onActivity: () => void;
  onSessionId: (id: string) => void;
  onSpawn: (pid: number) => void;
}

export function runOpencode(
  config: FactoryConfig,
  model: string,
  repoPath: string,
  prompt: string,
  sessionId: string | null,
  dispatch: 'continue' | 'fresh' | 'fork',
  callbacks: AdapterCallbacks,
): AdapterChild {
  const args = ['run', '--format', 'json', '--model', model];
  const continueSession = dispatch !== 'fresh' && sessionId;
  if (continueSession && sessionId) {
    args.push('-s', sessionId);
    if (dispatch === 'fork') args.push('--fork');
  }
  args.push(prompt);
  log.info('[runOpencode] spawning %s %s', config.opencodeBin, args.slice(0, -1).join(' '));

  const child = execa(config.opencodeBin, args, {
    cwd: repoPath,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: config.timeoutMs,
    forceKillAfterDelay: 2_000,
  });

  if (child.pid) {
    log.info('[runOpencode] spawned pid=%d', child.pid);
    callbacks.onSpawn(child.pid);
  }

  let capturedSessionId: string | null = sessionId;
  let capturedError: string | null = null;
  let lastText = '';
  const startedAt = Date.now();
  let lastActivityAt = startedAt;
  let firstByteAt = 0;
  let watchdogError: string | null = null;
  let closed = false;

  const touch = () => {
    lastActivityAt = Date.now();
    if (!firstByteAt) firstByteAt = lastActivityAt;
    callbacks.onActivity();
  };

  const watchdog = setInterval(() => {
    if (watchdogError || closed) return;
    const now = Date.now();
    const elapsed = Math.round((now - startedAt) / 1000);
    if (!firstByteAt && now - startedAt > config.firstOutputTimeoutMs) {
      watchdogError = `first-output timeout after ${elapsed}s; no output`;
    } else if (firstByteAt && now - lastActivityAt > config.stallTimeoutMs) {
      const age = Math.round((now - lastActivityAt) / 1000);
      watchdogError = `stall timeout after ${elapsed}s — last activity ${age}s ago; last output: ${lastText.slice(-300) || '(none)'}`;
    }
    if (watchdogError) {
      log.warn('[runOpencode] %s', watchdogError);
      child.kill('SIGTERM');
    }
  }, 1000);
  watchdog.unref();

  const handleLine = (line: string) => {
    if (!line.trim()) return;
    touch();
    let parsed: OpencodeOutput;
    try {
      parsed = JSON.parse(line) as OpencodeOutput;
    } catch {
      callbacks.onOutput(`${line}\n`);
      lastText = `${lastText}${line}\n`.slice(-500);
      return;
    }
    if (typeof parsed.sessionID === 'string' && parsed.sessionID) {
      capturedSessionId = parsed.sessionID;
      callbacks.onSessionId(parsed.sessionID);
    }
    const part = parsed.part as Record<string, unknown> | undefined;
    if (parsed.type === 'text' && part?.type === 'text' && typeof part.text === 'string') {
      callbacks.onOutput(part.text);
      lastText = `${lastText}${part.text}`.slice(-500);
    } else if (parsed.type === 'tool_use' || parsed.type === 'tool') {
      const tool = typeof part?.tool === 'string' ? part.tool : 'tool';
      const state = (part?.state ?? {}) as { status?: unknown; input?: unknown };
      const input = (state.input ?? {}) as Record<string, unknown>;
      const pick = (key: string) => typeof input[key] === 'string' ? (input[key] as string) : '';
      const detail = pick('command') || pick('path') || pick('filePath') || pick('pattern')
        || pick('query') || pick('url') || (Object.keys(input).length ? JSON.stringify(input) : '');
      const failed = state.status === 'error' || state.status === 'failed';
      const text = `\n[${tool}${failed ? ' failed' : ''}] ${detail.replace(/\s+/g, ' ').slice(0, 220)}\n`;
      callbacks.onOutput(text);
      lastText = `${lastText}${text}`.slice(-500);
    } else if (parsed.type === 'error') {
      const message = (parsed.error as { message?: unknown } | undefined)?.message;
      if (typeof message === 'string') capturedError = message;
    } else if (
      parsed.type === 'step_finish' &&
      part?.type === 'step-finish' &&
      part.reason === 'stop'
    ) {
      setTimeout(() => {
        if (!child.killed) child.kill('SIGTERM');
        setTimeout(() => { if (!child.killed) child.kill('SIGKILL'); }, 2_000);
      }, config.stopGraceMs).unref();
    }
  };

  child.stdout?.on('data', (chunk: Buffer) => {
    touch();
    let data = chunk.toString('utf8');
    let newline = data.indexOf('\n');
    while (newline >= 0) {
      handleLine(data.slice(0, newline).replace(/\r$/, ''));
      data = data.slice(newline + 1);
      newline = data.indexOf('\n');
    }
    if (data) handleLine(data.replace(/\r$/, ''));
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    touch();
    const text = chunk.toString('utf8');
    lastText = `${lastText}${text}`.slice(-500);
    callbacks.onOutput(text);
  });

  const promise = (async (): Promise<AdapterResult> => {
    let result: { exitCode: number | null; timedOut: boolean; killed: boolean; signal: string | null; stdout?: string; stderr?: string };
    try {
      const { exitCode, timedOut, killed, signal, stdout, stderr } = await child;
      result = { exitCode, timedOut, killed, signal, stdout, stderr };
    } catch (error: unknown) {
      const err = error as { exitCode?: number; timedOut?: boolean; killed?: boolean; signal?: string; message?: string; stdout?: string; stderr?: string };
      capturedError = err.message ?? String(error);
      const output = (err.stdout ?? '') + (err.stderr ?? '');
      const lines = output.split('\n');
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (parsed.type === 'error' && parsed.error?.message) {
            capturedError = parsed.error.message;
            break;
          }
        } catch {}
      }
      log.error('[runOpencode] execa threw: %s', capturedError);
      result = {
        exitCode: err.exitCode ?? 1,
        timedOut: err.timedOut ?? false,
        killed: err.killed ?? false,
        signal: err.signal ?? null,
        stdout: err.stdout,
        stderr: err.stderr,
      };
    }

    closed = true;
    clearInterval(watchdog);
    log.info('[runOpencode] result: exitCode=%s timedOut=%s killed=%s signal=%s', result.exitCode, result.timedOut, result.killed, result.signal);

    const failed = result.timedOut || result.killed || (result.exitCode !== 0 && result.exitCode !== null);
    const error = failed
      ? watchdogError ?? (result.timedOut
        ? `timeout after ${Math.round(config.timeoutMs / 1000)}s`
        : capturedError ?? `exit ${result.exitCode ?? 'signal ' + result.signal}`)
      : null;

    return {
      sessionId: capturedSessionId,
      output: '',
      error,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      pid: child.pid ?? null,
    };
  })();

  return {
    pid: child.pid ?? 0,
    kill: (signal?: string) => child.kill(signal),
    promise,
  };
}