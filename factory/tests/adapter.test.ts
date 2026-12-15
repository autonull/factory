import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AdapterRunResult } from '../apps/backend/src/executions/adapter';
import { testDbPath } from './harness';

process.env.DB_PATH = testDbPath();

function fakeBin(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'factory-fakebin-'));
  const bin = join(dir, 'fake-opencode');
  writeFileSync(bin, `#!/bin/sh\n${script}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

async function runFake(script: string, timeoutMs: number) {
  const { createCliAdapter } = await import('../apps/backend/src/executions/adapter');
  const events: Array<{ kind: string; data: unknown }> = [];
  const result: AdapterRunResult = await createCliAdapter(fakeBin(script)).run({
    prompt: 'probe',
    model: 'fake/model',
    cwd: mkdtempSync(join(tmpdir(), 'factory-adapter-cwd-')),
    timeoutMs,
    signal: new AbortController().signal,
    onEvent: (event) => events.push(event),
  });
  return {
    result,
    stdout: events.filter((e) => e.kind === 'stdout').map((e) => String(e.data)).join(''),
  };
}

describe('CLI adapter output decoding', () => {
  it('keeps a multibyte character split across pipe chunks intact', async () => {
    // \342\202\254 is '€' in UTF-8, split between the two printfs.
    const { result, stdout } = await runFake(
      "printf 'A\\342\\202'\nsleep 0.3\nprintf '\\254\\n'",
      5_000,
    );
    expect(result.status).toBe('completed');
    expect(result.exitCode).toBe(0);
    expect(stdout).toBe('A€\n');
  });

  it('settles via hard-finish when a daemonized grandchild holds stdout open', async () => {
    // The setsid grandchild escapes the process group SIGKILL and
    // inherits the pipe, so `close` never fires on its own; the
    // adapter must still resolve (timeout) instead of wedging.
    const started = Date.now();
    const { result, stdout } = await runFake(
      'setsid sleep 12 &\necho started\nsleep 12',
      500,
    );
    expect(stdout).toContain('started');
    expect(result.status).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 20_000);
});
