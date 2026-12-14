import { describe, expect, it } from 'vitest';
import { writeLogChunk } from '../apps/backend/src/executions/log';

function sink() {
  const chunks: string[] = [];
  return {
    chunks,
    write(chunk: string) {
      chunks.push(chunk);
      return true;
    },
  };
}

describe('execution log cap', () => {
  it('writes until the limit, appends a marker, then stops', () => {
    const output = sink();
    let state = { bytes: 0, truncated: false };

    state = writeLogChunk(output, 'hello', state, 10);
    expect(state).toEqual({ bytes: 5, truncated: false });

    state = writeLogChunk(output, '  world', state, 10);
    expect(state).toEqual({ bytes: 10, truncated: true });

    state = writeLogChunk(output, 'ignored', state, 10);
    expect(state).toEqual({ bytes: 10, truncated: true });

    expect(output.chunks).toEqual([
      'hello',
      '  wor',
      '\n[factory: log truncated]\n',
    ]);
  });
});
