import { describe, expect, it } from 'vitest';
import { loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();

describe('output coalescing', () => {
  it('stores small chunks verbatim', async () => {
    const harness = await loadModules();
    const { queueOutput, flushOutput } = await import('../apps/backend/src/events/coalesce');

    queueOutput('proj-c', 'exec-small', 'hello ');
    queueOutput('proj-c', 'exec-small', 'world');
    flushOutput('exec-small');

    const rows = await harness.methods.callMethod('event.list', {
      executionId: 'exec-small', type: 'execution.output',
    }) as Array<{ payload: { chunk: string } }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload.chunk).toBe('hello world');
  }, 15_000);

  it('caps oversized bursts to head + marker + tail', async () => {
    const harness = await loadModules();
    const { queueOutput, flushOutput } = await import('../apps/backend/src/events/coalesce');

    queueOutput('proj-c', 'exec-big', `${'A'.repeat(600_000)}${'B'.repeat(600_000)}`);
    flushOutput('exec-big');

    const rows = await harness.methods.callMethod('event.list', {
      executionId: 'exec-big', type: 'execution.output',
    }) as Array<{ payload: { chunk: string } }>;
    expect(rows).toHaveLength(1);
    const chunk = rows[0]?.payload.chunk ?? '';
    expect(chunk.length).toBeLessThanOrEqual(1_000_100);
    expect(chunk.startsWith('A'.repeat(100))).toBe(true);
    expect(chunk).toContain('\n[output truncated for storage]\n');
    // The tail survives: end-of-stream is what the live view must show.
    expect(chunk.endsWith('B'.repeat(1_000))).toBe(true);
  }, 15_000);
});
