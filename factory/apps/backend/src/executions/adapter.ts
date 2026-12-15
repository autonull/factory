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
  cwd: string;
  env?: Record<string, string>;
  timeoutMs: number;
  signal: AbortSignal;
  onEvent: (event: AdapterEvent) => void;
  onSpawn?: (pid: number) => void;
}

export interface AdapterRunResult {
  status: 'completed' | 'failed' | 'stopped' | 'timeout';
  exitCode: number | null;
  durationMs: number;
  error?: string;
}

export interface IOpenCodeAdapter {
  run(options: AdapterRunOptions): Promise<AdapterRunResult>;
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

export function createCliAdapter(bin = env.OPENCODE_BIN): IOpenCodeAdapter {
  return {
    run(options) {
      const startedAt = Date.now();
      const initialMode = env.PROMPT_MODE === 'stdin' ? 'stdin' : 'argv';
      const attempt = (
        mode: 'argv' | 'stdin',
        retried: boolean,
      ): Promise<AdapterRunResult> => new Promise((resolve) => {
        let settled = false;
        let stderrTail = '';
        const args = ['run', '--model', options.model];
        if (options.agent) args.push('--agent', options.agent);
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
            else finish('timeout', null, 'timeout');
          }, 6_500);
          hardTimer.unref();
        };
        const timer = setTimeout(() => {
          killed = true;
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
          if (text) options.onEvent({ kind, data: text, ts: Date.now() });
        };
        const flushDecoders = () => {
          emitDecoded('stdout', stdoutDecoder.end());
          emitDecoded('stderr', stderrDecoder.end());
        };
        child.stdout?.on('data', (buffer: Buffer) => {
          emitDecoded('stdout', stdoutDecoder.write(buffer));
        });
        child.stderr?.on('data', (buffer: Buffer) => {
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
          options.signal.removeEventListener('abort', abort);
          // The prompt exceeded the OS single-argument limit (E2BIG):
          // respawn once with the prompt on stdin instead of failing.
          if (spawnCode === 'E2BIG' && mode === 'argv' && !retried
            && !options.signal.aborted) {
            resolve(attempt('stdin', true));
            return;
          }
          options.onEvent({ kind: 'finished', data: { status, exitCode }, ts: Date.now() });
          resolve({ status, exitCode, durationMs: Date.now() - startedAt, error });
        };

        child.on('error', (error) => {
          flushDecoders();
          finish('failed', null, error.message, (error as NodeJS.ErrnoException).code);
        });
        child.on('close', (code) => {
          flushDecoders();
          if (options.signal.aborted) return finish('stopped', code, 'stopped');
          if (killed) return finish('timeout', code, 'timeout');
          if (code === 0) return finish('completed', code, undefined);
          const tail = stderrTail.replace(/\s+/g, ' ').trim().slice(-1_000);
          finish('failed', code, tail ? `exit ${code}: ${tail}` : `exit ${code}`);
        });
      });
      return attempt(initialMode, false);
    },
  };
}
