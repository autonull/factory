import { describe, expect, it } from 'vitest';
import { loadModules, testDbPath } from './harness';

process.env.DB_PATH = testDbPath();

/** Queue+flush chunks for one execution; return its single stored chunk. */
async function flushedChunk(
  harness: Awaited<ReturnType<typeof loadModules>>,
  execId: string,
  ...chunks: string[]
) {
  const { queueOutput, flushOutput } = await import('../apps/backend/src/events/coalesce');
  for (const chunk of chunks) queueOutput('proj-c', execId, chunk);
  flushOutput(execId);
  const rows = await harness.methods.callMethod('event.list', {
    executionId: execId, type: 'execution.output',
  }) as Array<{ payload: { chunk: string } }>;
  expect(rows).toHaveLength(1);
  return rows[0]!.payload.chunk;
}

describe('output coalescing', () => {
  it('stores small chunks verbatim', async () => {
    const harness = await loadModules();
    expect(await flushedChunk(harness, 'exec-small', 'hello ', 'world')).toBe('hello world');
  }, 15_000);

  it('caps oversized bursts to head + marker + tail', async () => {
    const harness = await loadModules();
    const chunk = await flushedChunk(harness, 'exec-big', `${'A'.repeat(600_000)}${'B'.repeat(600_000)}`);
    expect(chunk.length).toBeLessThanOrEqual(1_000_100);
    expect(chunk.startsWith('A'.repeat(100))).toBe(true);
    expect(chunk).toContain('\n[output truncated for storage]\n');
    // The tail survives: end-of-stream is what the live view must show.
    expect(chunk.endsWith('B'.repeat(1_000))).toBe(true);
  }, 15_000);

  it('caps multibyte bursts by bytes, not characters', async () => {
    const harness = await loadModules();
    // 600k two-byte chars = 1.2MB: under the old char-count cap this
    // was stored whole, blowing the per-row byte budget.
    const chunk = await flushedChunk(harness, 'exec-mb', '\u00e9'.repeat(600_000));
    expect(Buffer.byteLength(chunk)).toBeLessThanOrEqual(1_000_000);
    expect(chunk.startsWith('\u00e9')).toBe(true);
    expect(chunk).toContain('\n[output truncated for storage]\n');
    expect(chunk.endsWith('\u00e9')).toBe(true);
  }, 15_000);
});
