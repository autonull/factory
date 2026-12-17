import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { AdapterRunResult } from '../apps/backend/src/executions/adapter';
import {
  completionAdapter, createRepo, driveToState, enqueue, loadModules, testDbPath,
} from './harness';

process.env.DB_PATH = testDbPath();

function fakeBin(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'factory-fakebin-'));
  const bin = join(dir, 'fake-opencode');
  writeFileSync(bin, `#!/bin/sh\n${script}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

function fakeNodeBin(body: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'factory-fakebin-'));
  const bin = join(dir, 'fake-opencode');
  writeFileSync(bin, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

async function runFake(script: string, timeoutMs: number, session?: { id?: string; fork?: boolean }) {
  const { createCliAdapter } = await import('../apps/backend/src/executions/adapter');
  const events: Array<{ kind: string; data: unknown }> = [];
  const result: AdapterRunResult = await createCliAdapter(fakeBin(script)).run({
    prompt: 'probe',
    model: 'fake/model',
    session,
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

  it('explains a timeout with last activity and output tail', async () => {
    const { result } = await runFake('echo working...; sleep 5', 1_200);
    expect(result.status).toBe('timeout');
    expect(result.error).toContain('timeout after 1s');
    expect(result.error).toContain('last activity');
    expect(result.error).toContain('working...');
  }, 10_000);
});

/** Fake bin emitting the S0-verified `--format json` shape (`.8` §7):
 * argv echoed as a plain line, then step_start/text/step_finish —
 * or a single error event when `fail` is set in the script body. */
async function runJsonFake(sessionID: string, extraBody = '', session?: { id?: string; fork?: boolean }) {
  const { createCliAdapter } = await import('../apps/backend/src/executions/adapter');
  const body = `
console.log('argv:' + process.argv.slice(2).join(' '));
const sid = ${JSON.stringify(sessionID)};
const ev = (type, part) => console.log(JSON.stringify({ type, timestamp: 1, sessionID: sid, part }));
${extraBody}
`;
  const events: Array<{ kind: string; data: unknown }> = [];
  const result: AdapterRunResult = await createCliAdapter(fakeNodeBin(body)).run({
    prompt: 'probe',
    model: 'fake/model',
    session,
    cwd: mkdtempSync(join(tmpdir(), 'factory-adapter-cwd-')),
    timeoutMs: 5_000,
    signal: new AbortController().signal,
    onEvent: (event) => events.push(event),
  });
  return {
    result,
    stdout: events.filter((e) => e.kind === 'stdout').map((e) => String(e.data)).join(''),
  };
}

const okEvents = `
ev('step_start', { id: 'prt_1', sessionID: sid, messageID: 'msg_1', type: 'step-start' });
ev('text', { id: 'prt_2', sessionID: sid, messageID: 'msg_1', type: 'text', text: 'hello from agent\\n' });
ev('step_finish', { id: 'prt_3', sessionID: sid, messageID: 'msg_1', type: 'step-finish', reason: 'stop', cost: 0.5, tokens: { input: 300, output: 12, reasoning: 4, cache: { read: 7000, write: 9 } } });
`;

describe('CLI adapter session capture (S1, TODO.factory.8)', () => {
  it('declares the full session capability set', async () => {
    const { createCliAdapter } = await import('../apps/backend/src/executions/adapter');
    expect(createCliAdapter('opencode').capabilities).toEqual({
      sessionContinue: true,
      fork: true,
      contextTokens: true,
      structuredEvents: true,
      agentProfiles: true,
      usage: true,
    });
  });

  it('fresh run: --format json, no -s/--fork; sessionID + usage captured, text forwarded', async () => {
    const { result, stdout } = await runJsonFake('ses_fresh1', okEvents);
    expect(result.status).toBe('completed');
    expect(stdout).toContain('--format json');
    expect(stdout).not.toContain('-s ses_');
    expect(stdout).not.toContain('--fork');
    expect(stdout).toContain('hello from agent\n');
    expect(stdout).not.toContain('step_finish');
    expect(result.sessionID).toBe('ses_fresh1');
    expect(result.usage).toEqual({
      input: 300, output: 12, reasoning: 4, cacheRead: 7000, cacheWrite: 9, cost: 0.5,
    });
    expect(result.contextTokens).toBe(7300);
  });

  it('settles completed when the final stop event arrives but the CLI lingers', async () => {
    const started = Date.now();
    const { result } = await runJsonFake('ses_stop_hang', `${okEvents}\nsetTimeout(() => {}, 10000);`);
    expect(result.status).toBe('completed');
    expect(Date.now() - started).toBeLessThan(8_000);
  }, 15_000);

  it('continue run: passes -s <id> without --fork and echoes the same session', async () => {
    const { result, stdout } = await runJsonFake('ses_lane1', okEvents, { id: 'ses_lane1' });
    expect(result.status).toBe('completed');
    expect(stdout).toContain('-s ses_lane1');
    expect(stdout).not.toContain('--fork');
    expect(result.sessionID).toBe('ses_lane1');
    expect(result.contextTokens).toBe(7300);
  });

  it('fork run: passes -s <id> --fork and records the NEW session id from events', async () => {
    const { result, stdout } = await runJsonFake('ses_forked1', okEvents, { id: 'ses_lane1', fork: true });
    expect(result.status).toBe('completed');
    expect(stdout).toContain('-s ses_lane1 --fork');
    expect(result.sessionID).toBe('ses_forked1');
  });

  it('error event: sessionID captured, message surfaced in the failure error', async () => {
    const failEvents = `
console.log(JSON.stringify({ type: 'error', timestamp: 1, sessionID: sid, error: { type: 'provider.no-route', message: 'Model unavailable: fake/model' } }));
process.exit(1);
`;
    const { result } = await runJsonFake('ses_err1', failEvents);
    expect(result.status).toBe('failed');
    expect(result.error).toContain('Model unavailable: fake/model');
    expect(result.sessionID).toBe('ses_err1');
    expect(result.usage).toBeUndefined();
  });

  it('structured error event wins over stderr noise; stderr-only failure still surfaces its tail (S6)', async () => {
    const bothEvents = `
console.error('progress noise on stderr');
console.log(JSON.stringify({ type: 'error', timestamp: 1, sessionID: sid, error: { type: 'provider.auth', message: 'structured failure' } }));
process.exit(1);
`;
    const both = await runJsonFake('ses_both1', bothEvents);
    expect(both.result.status).toBe('failed');
    expect(both.result.error).toContain('structured failure');
    expect(both.result.error).not.toContain('progress noise');

    const stderrOnly = await runJsonFake('ses_tail1', `
console.error('plain stderr boom');
process.exit(2);
`);
    expect(stderrOnly.result.status).toBe('failed');
    expect(stderrOnly.result.error).toContain('plain stderr boom');
  });

  it('ignores a fork flag with no session id (never forks the implicit last session)', async () => {
    const { stdout } = await runJsonFake('ses_fresh2', okEvents, { fork: true });
    expect(stdout).not.toContain('--fork');
    expect(stdout).not.toContain('-s ses_');
  });
});

describe('CLI adapter sessionExists (S2, `.8` §2.8.3)', () => {
  it('true when listed, false when a clean listing lacks the id, fail-open on errors', async () => {
    const { createCliAdapter } = await import('../apps/backend/src/executions/adapter');
    const cwd = mkdtempSync(join(tmpdir(), 'factory-adapter-cwd-'));
    const listing = fakeNodeBin(`
if (process.argv.includes('list')) { console.log('ses_here123'); process.exit(0); }
`);
    const adapter = createCliAdapter(listing);
    expect(await adapter.sessionExists!(cwd, 'ses_here123')).toBe(true);
    expect(await adapter.sessionExists!(cwd, 'ses_missing')).toBe(false);

    const broken = fakeNodeBin(`process.exit(3);`);
    expect(await createCliAdapter(broken).sessionExists!(cwd, 'ses_here123')).toBe(true);
  });
});

describe('execution session persistence (S1)', () => {
  it('stamps opencodeSessionId + usage/contextTokens on the finished execution row', async () => {
    const harness = await loadModules();
    const inner = completionAdapter();
    harness.setAdapter({
      async run(options) {
        return {
          ...(await inner.run(options)),
          sessionID: 'ses_e2e1',
          usage: { input: 300, output: 12, reasoning: 4, cacheRead: 7000, cacheWrite: 9, cost: 0.5 },
          contextTokens: 7300,
        };
      },
    });
    const project = harness.projects.registerProject({
      repoPath: createRepo({ 'TODO.md': '# Turn\n- [ ] do\n' }),
    });
    enqueue(harness, project.id, ['TODO.md']);
    await driveToState(harness, project.id, 'finished');
    const rows = harness.db.select().from(harness.schema.executions)
      .where(eq(harness.schema.executions.projectId, project.id)).all();
    const done = rows.find((row) => row.status === 'completed');
    expect(done).toBeTruthy();
    expect(done!.opencodeSessionId).toBe('ses_e2e1');
    expect(done!.meta.usage).toEqual({
      input: 300, output: 12, reasoning: 4, cacheRead: 7000, cacheWrite: 9, cost: 0.5,
    });
    expect(done!.meta.contextTokens).toBe(7300);
  });
});
