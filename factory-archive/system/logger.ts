import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { env, paths } from '../config';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogFields {
  projectId?: string;
  turnId?: string;
  executionId?: string;
  durationMs?: number;
  [key: string]: unknown;
}

const LEVELS: Record<string, number> = {
  trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60,
};

function replacer(_key: string, value: unknown) {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      ...(value.stack ? { stack: value.stack } : {}),
    };
  }
  return value;
}

/** One JSONL line: `{ ts, level, msg, projectId?, turnId?, executionId?, durationMs?, ... }`. */
export function logLine(level: LogLevel, msg: string, fields: LogFields = {}): string {
  return JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields }, replacer);
}

let dirReady = false;

function write(level: LogLevel, msg: string, fields: LogFields = {}) {
  if ((LEVELS[level] ?? 0) < (LEVELS[env.LOG_LEVEL] ?? 0)) return;
  const line = logLine(level, msg, fields);
  if (paths.logFile) {
    try {
      if (!dirReady) {
        mkdirSync(dirname(paths.logFile), { recursive: true });
        dirReady = true;
      }
      appendFileSync(paths.logFile, `${line}\n`);
      return;
    } catch {
      // Fall back to stdout: a broken log file must never break a run.
    }
  }
  if (level === 'error' || level === 'warn') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

/** Structured JSONL logger for app events. Fastify/pino access logs
 * share the same file; both emit one JSON object per line. */
export const log = {
  debug(msg: string, fields?: LogFields) { write('debug', msg, fields); },
  info(msg: string, fields?: LogFields) { write('info', msg, fields); },
  warn(msg: string, fields?: LogFields) { write('warn', msg, fields); },
  error(msg: string, fields?: LogFields) { write('error', msg, fields); },
};
