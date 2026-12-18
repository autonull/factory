import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { capOutput, headBytes, readHead, tailBytes } from '../packages/core/src/bytes.js';

describe('bytes', () => {
  it('takes head and tail byte budgets without splitting code points', () => {
    expect(headBytes('a😀b', 1)).toBe('a');
    expect(headBytes('a😀b', 4)).toBe('a');
    expect(headBytes('a😀b', 5)).toBe('a😀');
    expect(tailBytes('a😀b', 1)).toBe('b');
    expect(tailBytes('a😀b', 4)).toBe('b');
    expect(tailBytes('a😀b', 5)).toBe('😀b');
  });

  it('reads a bounded head and leaves incomplete trailing code points out', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-bytes-'));
    try {
      const file = join(dir, 'data.txt');
      writeFileSync(file, 'a😀b');
      expect(readHead(file, 4)).toBe('a');
      expect(readHead(file, 5)).toBe('a😀');
      expect(readHead(join(dir, 'missing.txt'), 5)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('caps output to a head, marker, and tail within the byte budget', () => {
    expect(capOutput('short', 10)).toBe('short');
    const text = `HEAD${'x'.repeat(1000)}TAIL`;
    const capped = capOutput(text, 100);
    expect(capped).toContain('\n[output truncated]\n');
    expect(capped.startsWith('HEAD')).toBe(true);
    expect(capped.endsWith('TAIL')).toBe(true);
    expect(Buffer.byteLength(capped)).toBeLessThanOrEqual(100);
    expect(capOutput(text, Buffer.byteLength(text))).toBe(text);

    const emoji = '😀'.repeat(20);
    const clipped = capOutput(emoji, 50);
    expect(clipped).not.toContain('\uFFFD');
    expect(Buffer.byteLength(clipped)).toBeLessThanOrEqual(50);

    expect(capOutput('abcdef', 3, '...')).toBe('abc');
  });
});
