import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { env } from '../config';
import { ensureGitShim } from '../git/shim';
import { clampTimeoutMs, escalateKill } from '../system/process';

interface AdapterEvent {
  kind: 'stdout' | 'stderr' | 'finished';
  data: unknown;
  ts: number;
}

export interface AdapterRunOptions {
  prompt: string;
  model: string;
  /** OpenCode agent id (`--agent`); omitted when null/empty. */
  agent?: string | null;
  /**
   * Session dispatch (TODO.factory.8 S1): `id` continues that session
   * (`-s <id>`); `fork` branches it first (`--fork`, new session id in
   * the result). Omitted = Fresh run. Adapters without the session
   * capability ignore this and run Fresh — degradation is structural,
   * never branch-on-tool-identity above this layer.
   */
  session?: { id?: string | null; fork?: boolean } | null;
  cwd: string;
  env?: Record<string, string>;
  timeoutMs: number;
  signal: AbortSignal;
  onEvent: (event: AdapterEvent) => void;
  onSpawn?: (pid: number) => void;
}

/** Per-step token usage normalized across providers (cache accounting
 * differs by provider; Factory never sums raw fields — `.8` §2.7). */
export interface AdapterUsage {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  cost?: number;
}

export interface AdapterRunResult {
  status: 'completed' | 'failed' | 'stopped' | 'timeout';
  exitCode: number | null;
  durationMs: number;
  error?: string;
  /** Session the run actually executed in (captured from JSON events). */
  sessionID?: string;
  /** Latest completed step's usage, when the tool reported tokens. */
  usage?: AdapterUsage;
  /** Latest-step occupancy: `usage.input + usage.cacheRead`. */
  contextTokens?: number;
}

export interface AdapterCapabilities {
  sessionContinue: boolean;
  fork: boolean;
  contextTokens: boolean;
  structuredEvents: boolean;
  agentProfiles: boolean;
  usage: boolean;
}

export interface IOpenCodeAdapter {
  run(options: AdapterRunOptions): Promise<AdapterRunResult>;
  /** Optional capability probe (`.8` §2.9); absent = no declared support. */
  capabilities?: AdapterCapabilities;
  /**
   * Whether `sessionId` exists in the tool's store for `cwd`
   * (`.8` §2.8.3 session_missing check — `-s <id>` silently CREATES
   * an absent id, S0 finding, so Continue needs this guard).
   * Implementations fail open (true) on any probe error: a false
   * "missing" must never block a good session.
   */
  sessionExists?(cwd: string, sessionId: string): Promise<boolean>;
}

const ALLOWED_ENV = [
  'PATH', 'HOME', 'LANG', 'LC_ALL', 'TERM', 'SHELL', 'TMPDIR',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'OPENCODE_CONFIG',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'no_proxy', 'NODE_USE_ENV_PROXY',
];

export function childEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { CI: '1' };
  for (const key of ALLOWED_ENV) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const shim = ensureGitShim();
  if (shim) {
    env.PATH = `${shim}:${env.PATH ?? ''}`;
  }
  return { ...env, ...(extra ?? {}) };
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

const STOP_EXIT_GRACE_MS = 3_000;

export function createCliAdapter(bin = env.OPENCODE_BIN): IOpenCodeAdapter {
  return {
    capabilities: {
      sessionContinue: true,
      fork: true,
      contextTokens: true,
      structuredEvents: true,
      agentProfiles: true,
      usage: true,
    },
    async sessionExists(cwd, sessionId) {
      return new Promise((resolve) => {
        let stdout = '';
        let done = false;
        const settle = (value: boolean) => {
          if (done) return;
          done = true;
          resolve(value);
        };
        let child: ReturnType<typeof spawn>;
        try {
          child = spawn(bin, ['session', 'list'], {
            cwd,
            env: childEnv(),
            stdio: ['ignore', 'pipe', 'pipe'],
          });
        } catch {
          settle(true);
          return;
        }
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          settle(true);
        }, 8_000);
        timer.unref();
        child.stdout?.on('data', (buffer: Buffer) => {
          stdout += buffer.toString('utf8');
          if (stdout.length > 1_000_000) stdout = stdout.slice(0, 1_000_000);
        });
        child.on('error', () => {
          clearTimeout(timer);
          settle(true);
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          // Fail open: only a clean listing that lacks the id is a miss.
          settle(code !== 0 || stdout.includes(sessionId));
        });
      });
    },
    run(options) {
      const startedAt = Date.now();
      const initialMode = env.PROMPT_MODE === 'stdin' ? 'stdin' : 'argv';
      const attempt = (
        mode: 'argv' | 'stdin',
        retried: boolean,
      ): Promise<AdapterRunResult> => new Promise((resolve) => {
        let settled = false;
        let stderrTail = '';
        // JSON events are the capture path (S0 verdict, `.8` §7):
        // sessionID + per-step tokens ride every event. Plain text
        // lines (older bins, scripted fakes) pass through untouched.
        let capturedSessionID: string | undefined;
        let latestUsage: AdapterUsage | undefined;
        let capturedError: string | undefined;
        let lastActivityAt = Date.now();
        let lastEventType = 'spawn';
        let lastText = '';
        let timeoutMessage = 'timeout';
        const args = ['run', '--format', 'json', '--model', options.model];
        if (options.agent) args.push('--agent', options.agent);
        // Fork only ever with an explicit id — never `-c`/last-session.
        if (options.session?.id) {
          args.push('-s', options.session.id);
          if (options.session.fork) args.push('--fork');
        }
        if (mode === 'argv') args.push(options.prompt);

        const child = spawn(bin, args, {
          cwd: options.cwd,
          env: childEnv(options.env),
          stdio: [mode === 'stdin' ? 'pipe' : 'ignore', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
        });
        if (mode === 'stdin') child.stdin?.end(options.prompt);
        if (child.pid) options.onSpawn?.(child.pid);

        let killed = false;
        let killTimer: NodeJS.Timeout | undefined;
        let hardTimer: NodeJS.Timeout | undefined;
        const escalate = () => {
          killTimer = escalateKill(child);
          // A daemonized grandchild (setsid) can inherit the stdout
          // pipe and keep `close` from ever firing after SIGKILL —
          // the suite runner hard-finishes the same way. Destroy
          // stdio and settle so the slot can never leak forever.
          hardTimer = setTimeout(() => {
            child.stdout?.destroy();
            child.stderr?.destroy();
            if (options.signal.aborted) finish('stopped', null, 'stopped');
            else finish('timeout', null, timeoutMessage);
          }, 6_500);
          hardTimer.unref();
        };
        const timeoutSnapshot = () => {
          const silentMs = Math.max(0, Date.now() - lastActivityAt);
          const tail = lastText.replace(/\s+/g, ' ').trim().slice(-240);
          const seconds = Math.round(clampTimeoutMs(options.timeoutMs) / 1000);
          return `timeout after ${seconds}s — last activity ${Math.round(silentMs / 1000)}s ago`
            + ` (${lastEventType ?? 'unknown'})`
            + (tail ? `; last output: ${tail}` : '; no output');
        };
        let stopTimer: NodeJS.Timeout | undefined;
        const cancelStopExit = () => {
          if (stopTimer) {
            clearTimeout(stopTimer);
            stopTimer = undefined;
          }
        };
        const timer = setTimeout(() => {
          killed = true;
          timeoutMessage = timeoutSnapshot();
          escalate();
        }, clampTimeoutMs(options.timeoutMs));
        const abort = () => {
          killed = true;
          escalate();
        };
        options.signal.addEventListener('abort', abort, { once: true });

        // Decode through StringDecoder: a multibyte sequence split
        // across pipe chunks must not become permanent mojibake in
        // the log file / stream (per-chunk toString() replaces each
        // partial sequence with U+FFFD).
        const stdoutDecoder = new StringDecoder('utf8');
        const stderrDecoder = new StringDecoder('utf8');
        const emitDecoded = (kind: 'stdout' | 'stderr', text: string) => {
          if (!text) return;
          lastActivityAt = Date.now();
          lastEventType = kind === 'stdout' ? 'text' : 'stderr';
          if (kind === 'stdout') lastText = `${lastText}${text}`.slice(-500);
          options.onEvent({ kind, data: text, ts: lastActivityAt });
        };
        // Stdout arrives as JSONL in `--format json` mode, split at
        // arbitrary byte boundaries: buffer to whole lines, capture
        // sessionID/tokens/error from events, and forward only text
        // parts downstream (log/UI contract unchanged). A line that
        // is not a JSON event is plain output — pass it through.
        let stdoutBuffer = '';
        const handleStdoutLine = (line: string) => {
          let event: { type?: unknown; sessionID?: unknown; part?: Record<string, unknown>; error?: { message?: unknown } };
          try {
            event = JSON.parse(line) as typeof event;
          } catch {
            emitDecoded('stdout', `${line}\n`);
            return;
          }
          if (!event || typeof event.type !== 'string') {
            emitDecoded('stdout', `${line}\n`);
            return;
          }
          if (event.type === 'step_start') cancelStopExit();
          lastActivityAt = Date.now();
          lastEventType = event.type;
          if (typeof event.sessionID === 'string' && event.sessionID) {
            capturedSessionID = event.sessionID;
          }
          const part = event.part;
          if (event.type === 'text' && part?.type === 'text' && typeof part.text === 'string') {
            emitDecoded('stdout', part.text);
          } else if (event.type === 'step_finish' && part?.type === 'step-finish') {
            if (part.reason === 'stop') scheduleStopExit();
            const tokens = part.tokens as { input?: unknown; output?: unknown; reasoning?: unknown; cache?: { read?: unknown; write?: unknown } } | undefined;
            if (tokens) {
              latestUsage = {
                input: num(tokens.input),
                output: num(tokens.output),
                reasoning: num(tokens.reasoning),
                cacheRead: num(tokens.cache?.read),
                cacheWrite: num(tokens.cache?.write),
                ...(typeof part.cost === 'number' ? { cost: part.cost } : {}),
              };
            }
          } else if (event.type === 'error' && typeof event.error?.message === 'string') {
            capturedError = event.error.message;
          }
        };
        const drainStdoutLines = (final: boolean) => {
          let newline = stdoutBuffer.indexOf('\n');
          while (newline >= 0) {
            handleStdoutLine(stdoutBuffer.slice(0, newline).replace(/\r$/, ''));
            stdoutBuffer = stdoutBuffer.slice(newline + 1);
            newline = stdoutBuffer.indexOf('\n');
          }
          if (final && stdoutBuffer) {
            handleStdoutLine(stdoutBuffer.replace(/\r$/, ''));
            stdoutBuffer = '';
          }
        };
        const flushDecoders = () => {
          stdoutBuffer += stdoutDecoder.end();
          drainStdoutLines(true);
          emitDecoded('stderr', stderrDecoder.end());
        };
        child.stdout?.on('data', (buffer: Buffer) => {
          lastActivityAt = Date.now();
          stdoutBuffer += stdoutDecoder.write(buffer);
          drainStdoutLines(false);
        });
        child.stderr?.on('data', (buffer: Buffer) => {
          lastActivityAt = Date.now();
          const text = stderrDecoder.write(buffer);
          stderrTail = `${stderrTail}${text}`.slice(-4_000);
          emitDecoded('stderr', text);
        });

        const finish = (
          status: AdapterRunResult['status'],
          exitCode: number | null,
          error?: string,
          spawnCode?: string,
        ) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (killTimer) clearTimeout(killTimer);
          if (hardTimer) clearTimeout(hardTimer);
          cancelStopExit();
          options.signal.removeEventListener('abort', abort);
          // The prompt exceeded the OS single-argument limit (E2BIG):
          // respawn once with the prompt on stdin instead of failing.
          if (spawnCode === 'E2BIG' && mode === 'argv' && !retried
            && !options.signal.aborted) {
            resolve(attempt('stdin', true));
            return;
          }
          const contextTokens = latestUsage
            ? latestUsage.input + latestUsage.cacheRead
            : undefined;
          options.onEvent({
            kind: 'finished',
            data: { status, exitCode, sessionID: capturedSessionID, contextTokens },
            ts: Date.now(),
          });
          resolve({
            status,
            exitCode,
            durationMs: Date.now() - startedAt,
            error,
            ...(capturedSessionID ? { sessionID: capturedSessionID } : {}),
            ...(latestUsage ? { usage: latestUsage } : {}),
            ...(contextTokens !== undefined ? { contextTokens } : {}),
          });
        };

        const scheduleStopExit = () => {
          if (stopTimer || settled || killed) return;
          // The final step signalled `stop`: the CLI should exit on its
          // own. Give it a moment, then freeze the result and kill the
          // lingering process instead of burning the timeout.
          stopTimer = setTimeout(() => {
            stopTimer = undefined;
            if (settled || killed || options.signal.aborted) return;
            escalateKill(child);
            child.stdout?.destroy();
            child.stderr?.destroy();
            finish('completed', null, undefined);
          }, STOP_EXIT_GRACE_MS);
          stopTimer.unref();
        };

        child.on('error', (error) => {
          flushDecoders();
          finish('failed', null, error.message, (error as NodeJS.ErrnoException).code);
        });
        child.on('close', (code) => {
          flushDecoders();
          if (options.signal.aborted) return finish('stopped', code, 'stopped');
          if (killed) return finish('timeout', code, timeoutMessage);
          if (code === 0) return finish('completed', code, undefined);
          // In JSON mode failures arrive as error events on stdout
          // (S0 verdict): the structured message wins; the stderr
          // tail is fallback-only for pre-JSON failures (S6).
          const detail = capturedError
            || stderrTail.replace(/\s+/g, ' ').trim().slice(-1_000);
          finish('failed', code, detail ? `exit ${code}: ${detail}` : `exit ${code}`);
        });
      });
      return attempt(initialMode, false);
    },
  };
}
