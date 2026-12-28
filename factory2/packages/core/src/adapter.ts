import { execa } from 'execa';
import { StringDecoder } from 'node:string_decoder';
import type { FactoryConfig } from './config.js';
import { createLogger } from './logger.js';

const log = createLogger('adapter');

const GAP_LOG_THRESHOLD_MS = 10_000;

function logGap(sinceEvent: string, gapMs: number, _bytes: number) {
  if (gapMs > GAP_LOG_THRESHOLD_MS) {
    log.warn({ gapMs: gapMs / 1000, sinceEvent }, '[runOpencode] gap');
  }
}

/** Emits only newline-terminated lines; a write may split a line or a code point. */
export function createLineSplitter(onLine: (line: string) => void) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  const emitLine = (line: string) => {
    const trimmed = line.replace(/\r$/, '');
    if (trimmed.trim()) onLine(trimmed);
  };
  const drain = () => {
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      emitLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  };
  return {
    write(chunk: Buffer | string) {
      buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk);
      drain();
    },
    end() {
      buffer += decoder.end();
      drain();
      if (buffer.trim()) emitLine(buffer);
      buffer = '';
    },
  };
}

interface OpencodeOutput {
  type: string;
  sessionID?: string;
  part?: Record<string, unknown>;
  error?: { message?: unknown };
}

export interface AdapterResult {
  sessionId: string | null;
  contextTokens: number | null;
  error: string | null;
  exitCode: number | null;
  timedOut: boolean;
}

export interface AdapterChild {
  pid: number;
  kill: (signal?: NodeJS.Signals) => void;
  promise: Promise<AdapterResult>;
}

function toolOutput(output: unknown): string {
  let raw = '';
  if (typeof output === 'string') raw = output;
  else if (output && typeof output === 'object') {
    const rec = output as Record<string, unknown>;
    if (typeof rec.text === 'string') raw = rec.text;
    else if (Array.isArray(rec.content)) {
      raw = rec.content.map((item) => {
        if (typeof item === 'string') return item;
        const text = (item as { text?: unknown } | null)?.text;
        return typeof text === 'string' ? text : '';
      }).filter(Boolean).join('\n');
    } else raw = JSON.stringify(output);
  }
  raw = raw.replace(/\r\n/g, '\n').trim();
  if (!raw) return '';
  const max = 2000;
  const clipped = raw.length > max ? `${raw.slice(0, max)}\n… (+${raw.length - max} chars)` : raw;
  return clipped.split('\n').map((line) => `  ${line}`).join('\n');
}

export interface AdapterCallbacks {
  onOutput: (text: string) => void;
  onSpawn: (pid: number) => void;
  onContext?: (tokens: number) => void;
}

function errorFromStdout(text: string): string | null {
  for (const line of text.split('\n')) {
    try {
      const parsed = JSON.parse(line);
      if (parsed.type === 'error' && parsed.error?.message) return parsed.error.message;
    } catch {
      // Non-JSON line (e.g. plain text); ignore for error extraction.
    }
  }
  return null;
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
  if (dispatch !== 'fresh' && sessionId) {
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
  let contextTokens: number | null = null;
  let lastText = '';
  const startedAt = Date.now();
  let lastActivityAt = startedAt;
  let firstByteAt = 0;
  let watchdogError: string | null = null;
  let closed = false;
  let lastEventAt = startedAt;
  let lastEventType = 'spawn';

  const touch = (eventType?: string) => {
    const now = Date.now();
    if (firstByteAt && eventType) {
      logGap(lastEventType, now - lastEventAt, 0);
    }
    lastActivityAt = now;
    lastEventAt = now;
    if (eventType) lastEventType = eventType;
    if (!firstByteAt) firstByteAt = lastActivityAt;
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
    }
    const part = parsed.part as Record<string, unknown> | undefined;
    const emitLine = (text: string) => {
      callbacks.onOutput(text);
      lastText = `${lastText}${text}`.slice(-500);
    };
    if (parsed.type === 'text' && part?.type === 'text' && typeof part.text === 'string') {
      touch('text');
      emitLine(part.text);
    } else if (parsed.type === 'tool_use' || parsed.type === 'tool') {
      touch('tool');
      const tool = typeof part?.tool === 'string' ? part.tool : 'tool';
      const state = (part?.state ?? {}) as { status?: unknown; input?: unknown; output?: unknown };
      const input = (state.input ?? {}) as Record<string, unknown>;
      const pick = (key: string) => typeof input[key] === 'string' ? (input[key] as string) : '';
      const detail = pick('command') || pick('path') || pick('filePath') || pick('pattern')
        || pick('query') || pick('url') || pick('description')
        || (Object.keys(input).length ? JSON.stringify(input) : '');
      const failed = state.status === 'error' || state.status === 'failed';
      let text = `\n[${tool}${failed ? ' failed' : ''}] ${detail.replace(/\s+/g, ' ').slice(0, 300)}\n`;
      const result = toolOutput(state.output);
      if (result) text += `${result}\n`;
      emitLine(text);
    } else if (parsed.type === 'error') {
      touch('error');
      const message = (parsed.error as { message?: unknown } | undefined)?.message;
      if (typeof message === 'string') {
        capturedError = message;
        emitLine(`\n[error] ${message}\n`);
      }
    } else if (parsed.type === 'step_start' || part?.type === 'step-start') {
      touch('step_start');
      emitLine('\n[step] started\n');
    } else if (
      (parsed.type === 'reasoning' || parsed.type === 'thinking' || part?.type === 'reasoning')
      && typeof part?.text === 'string' && part.text.trim()
    ) {
      touch('thinking');
      emitLine(`\n[thinking] ${part.text.trim().slice(0, 2000)}\n`);
    } else if (parsed.type === 'step_finish' && part?.type === 'step-finish') {
      touch('step_finish');
      const tokens = (part.tokens ?? {}) as {
        input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number };
      };
      if (typeof tokens.input === 'number') {
        const total = (tokens.input ?? 0) + (tokens.output ?? 0) + (tokens.reasoning ?? 0)
          + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0);
        contextTokens = Math.max(contextTokens ?? 0, total);
        callbacks.onContext?.(contextTokens);
      }
      if (part.reason === 'stop') {
        setTimeout(() => {
          if (!closed) child.kill('SIGTERM');
          setTimeout(() => { if (!closed) child.kill('SIGKILL'); }, 2_000);
        }, config.stopGraceMs).unref();
      }
    }
  };

  const stdoutLines = createLineSplitter(handleLine);
  child.stdout?.on('data', (chunk: Buffer) => {
    touch('stdout');
    stdoutLines.write(chunk);
  });
  child.stdout?.on('end', () => stdoutLines.end());

  const stderrDecoder = new StringDecoder('utf8');
  child.stderr?.on('data', (chunk: Buffer) => {
    touch('stderr');
    const text = stderrDecoder.write(chunk);
    lastText = `${lastText}${text}`.slice(-500);
    callbacks.onOutput(text);
  });

  const promise = (async (): Promise<AdapterResult> => {
    let result: { exitCode: number | null; timedOut: boolean; signal: string | null };
    try {
      const { exitCode, timedOut, signal } = await child;
      result = { exitCode: exitCode ?? null, timedOut, signal: signal ?? null };
    } catch (error: unknown) {
      const err = error as { exitCode?: number; timedOut?: boolean; signal?: string; message?: string; stdout?: string; stderr?: string };
      capturedError = errorFromStdout((err.stdout ?? '') + (err.stderr ?? '')) ?? err.message ?? String(error);
      log.error('[runOpencode] execa threw: %s', capturedError);
      result = { exitCode: err.exitCode ?? 1, timedOut: err.timedOut ?? false, signal: err.signal ?? null };
    }

    closed = true;
    clearInterval(watchdog);
    log.info('[runOpencode] result: exitCode=%s timedOut=%s signal=%s', result.exitCode, result.timedOut, result.signal);

    const failed = result.timedOut || (result.exitCode !== 0 && result.exitCode !== null);
    const error = failed
      ? watchdogError ?? (result.timedOut
        ? `timeout after ${Math.round(config.timeoutMs / 1000)}s`
        : capturedError ?? `exit ${result.exitCode ?? `signal ${result.signal ?? 'unknown'}`}`)
      : null;

    return {
      sessionId: capturedSessionId,
      contextTokens,
      error,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
    };
  })();

  return {
    pid: child.pid ?? 0,
    kill: (signal) => { child.kill(signal); },
    promise,
  };
}