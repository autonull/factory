import { existsSync, mkdtempSync, readFileSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadModules, testDbPath, waitFor } from './harness';

const logDir = mkdtempSync(join(tmpdir(), 'factory-log-'));
const logFile = join(logDir, 'factory.log');
process.env.DB_PATH = testDbPath();

// Failure-path teardown (egress.test.ts pattern): don't leak the app.
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length > 0) await closers.pop()!();
});
process.env.FACTORY_LOG_FILE = logFile;

describe('FACTORY_LOG_FILE', () => {
  it('writes Fastify logs to the configured file and rotates oversized logs at startup', async () => {
    // Oversized sparse file: startup must rotate it to .1 before appending.
    writeFileSync(logFile, 'x');
    truncateSync(logFile, 51 * 1024 * 1024);

    const harness = await loadModules();
    const app = await harness.buildServer();
    closers.push(() => app.close());
    await app.ready();
    expect(existsSync(`${logFile}.1`)).toBe(true);

    await app.inject({ method: 'GET', url: '/' });
    const text = await waitFor(() => {
      const content = readFileSync(logFile, 'utf8');
      return content.includes('request completed') ? content : null;
    });
    expect(text).toContain('incoming request');
    expect(statSync(logFile).size).toBeLessThan(51 * 1024 * 1024);
  }, 15_000);

  it('appends structured JSONL entries with ts, level, msg and run context', async () => {
    await loadModules();
    const { log, logLine } = await import('../apps/backend/src/system/logger');
    expect(JSON.parse(logLine('info', 'unit', { projectId: 'p' }))).toMatchObject({
      level: 'info', msg: 'unit', projectId: 'p',
    });
    log.info('test structured event', {
      projectId: 'proj-1',
      turnId: 'turn-1',
      executionId: 'exec-1',
      durationMs: 42,
    });
    const line = readFileSync(logFile, 'utf8').trim().split('\n')
      .find((candidate) => candidate.includes('test structured event'));
    expect(line).toBeTruthy();
    const entry = JSON.parse(line!) as Record<string, unknown>;
    expect(entry).toMatchObject({
      level: 'info',
      msg: 'test structured event',
      projectId: 'proj-1',
      turnId: 'turn-1',
      executionId: 'exec-1',
      durationMs: 42,
    });
    expect(new Date(String(entry.ts)).toString()).not.toBe('Invalid Date');
  });
});
