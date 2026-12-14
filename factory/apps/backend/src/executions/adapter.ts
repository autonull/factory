import { spawn } from 'node:child_process';
import { ensureGitShim } from '../git/shim';

export interface AdapterEvent {
  kind: 'stdout' | 'stderr' | 'json' | 'started' | 'finished';
  data: unknown;
  ts: number;
}

export interface AdapterRunOptions {
  prompt: string;
  model: string;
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

export function createCliAdapter(bin = process.env.OPENCODE_BIN ?? 'opencode'): IOpenCodeAdapter {
  return {
    run(options) {
      return new Promise((resolve) => {
        const startedAt = Date.now();
        const mode = process.env.PROMPT_MODE ?? 'argv';
        const args = ['run', '--model', options.model];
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
        const killTree = (signal: NodeJS.Signals) => {
          try {
            if (child.pid) process.kill(-child.pid, signal);
            else child.kill(signal);
          } catch {
            child.kill(signal);
          }
        };
        const timer = setTimeout(() => {
          killed = true;
          killTree('SIGTERM');
          setTimeout(() => killTree('SIGKILL'), 5_000).unref();
        }, options.timeoutMs);
        const abort = () => {
          killed = true;
          killTree('SIGTERM');
        };
        options.signal.addEventListener('abort', abort, { once: true });

        child.stdout?.on('data', (buffer: Buffer) => {
          options.onEvent({ kind: 'stdout', data: buffer.toString(), ts: Date.now() });
        });
        child.stderr?.on('data', (buffer: Buffer) => {
          options.onEvent({ kind: 'stderr', data: buffer.toString(), ts: Date.now() });
        });

        const finish = (
          status: AdapterRunResult['status'],
          exitCode: number | null,
          error?: string,
        ) => {
          clearTimeout(timer);
          options.signal.removeEventListener('abort', abort);
          options.onEvent({ kind: 'finished', data: { status, exitCode }, ts: Date.now() });
          resolve({ status, exitCode, durationMs: Date.now() - startedAt, error });
        };

        child.on('error', (error) => finish('failed', null, error.message));
        child.on('close', (code) => {
          if (options.signal.aborted) return finish('stopped', code, 'stopped');
          if (killed) return finish('timeout', code, 'timeout');
          finish(code === 0 ? 'completed' : 'failed', code, code === 0 ? undefined : `exit ${code}`);
        });
      });
    },
  };
}
