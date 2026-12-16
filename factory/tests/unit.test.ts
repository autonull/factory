import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { detectCompletion } from '../apps/backend/src/orchestration/completion';
import { classifyError, displayNameOf, isContextOverflowError, providerNameOf } from '../apps/backend/src/models/classify';
import { createRepo as harnessCreateRepo, nodeSuite } from './harness';
/** Scratch dirs only (no git): the completion/file unit tests below. */
const createRepo = (files: Record<string, string>) => harnessCreateRepo(files, { git: false });
import { promptTemplate } from '../apps/backend/src/prompts/build';
import { render } from '../apps/backend/src/prompts/render';
import { mergeProjectConfig, resolveConfigAgent, type Turn } from '@factory/shared';
import { headBytes, isFile, readHead, readHeadBytes, readTail, tailBytes } from '../apps/backend/src/files';
import { pidAlive, processGroupAlive, runCaptured } from '../apps/backend/src/system/process';
import { startTimer } from '../apps/backend/src/system/timer';
import { porcelainFiles, runGit } from '../apps/backend/src/git/ops';
import { runSuites } from '../apps/backend/src/verification/runner';

const task = (path: string): Turn => ({
  id: 't',
  projectId: 'p',
  kind: 'todo',
  path,
  maintenanceJobId: null,
  queuePosition: 0,
  status: 'pending',
  continuationCount: 0,
  reviewCount: 0,
  failureCount: 0,
  executionCount: 0,
  currentExecutionId: null,
  meta: {},
  createdAt: null,
  updatedAt: null,
});

describe('completion detection', () => {
  it('prefers the explicit marker over unchecked boxes', () => {
    const repo = createRepo({
      'TODO.md': '# Turn\n- [ ] still open\n<!-- factory:status: complete -->\n',
    });
    expect(detectCompletion(repo, task('TODO.md'))).toMatchObject({
      complete: true,
      signal: 'marker',
    });
  });

  it('accepts DONE markers and all-checked boxes', () => {
    expect(detectCompletion(createRepo({ 'TODO.md': '**DONE**\n' }), task('TODO.md')).complete)
      .toBe(true);
    expect(detectCompletion(createRepo({ 'TODO.md': '- [x] one\n- [X] two\n' }), task('TODO.md')))
      .toMatchObject({ complete: true, signal: 'checkbox' });
  });

  it('ignores markers quoted in code fences or blockquotes', () => {
    const fenced = '# Turn\n- [ ] open\n```\n<!-- factory:status: complete -->\n```\n';
    expect(detectCompletion(createRepo({ 'TODO.md': fenced }), task('TODO.md')).complete)
      .toBe(false);
    const quoted = '# Turn\n- [ ] open\n> <!-- factory:status: complete -->\n';
    expect(detectCompletion(createRepo({ 'TODO.md': quoted }), task('TODO.md')).complete)
      .toBe(false);
  });

  it('progress marker 100% completes via progress signal; 50% does not', () => {
    expect(detectCompletion(createRepo({ 'TODO.md': '<!-- factory:progress: 100% -->\n- [ ] still open\n' }), task('TODO.md')))
      .toMatchObject({ complete: true, signal: 'progress' });
    expect(detectCompletion(createRepo({ 'TODO.md': '<!-- factory:progress: 50% -->\n- [x] one\n' }), task('TODO.md')))
      .toMatchObject({ complete: false, signal: 'none' });
  });

  it('does not complete partial checklists or missing files', () => {
    expect(detectCompletion(createRepo({ 'TODO.md': '- [x] one\n- [ ] two\n' }), task('TODO.md')))
      .toMatchObject({ complete: false, signal: 'none' });
    expect(detectCompletion(createRepo({}), task('missing.md')))
      .toMatchObject({ complete: false });
  });
});

describe('prompt rendering', () => {
  it('replaces known variables and clears unknown ones', () => {
    expect(render('a={{a}} b={{ b }} c={{missing}}', { a: '1', b: '2' }))
      .toBe('a=1 b=2 c=');
  });

  it('uses project prompt overrides and falls back to built-ins', () => {
    const project = (config = {}) => ({ config: mergeProjectConfig(config) });
    expect(promptTemplate(project({ continuationPrompt: 'custom {{task.path}}' }), 'continue'))
      .toBe('custom {{task.path}}');
    expect(promptTemplate(project({ reviewPrompt: 'review it' }), 'review'))
      .toBe('review it');
    expect(promptTemplate(project({ reviewPrompt: '   ' }), 'review'))
      .toContain('Review the work');
    expect(promptTemplate(project({ maintenancePrompt: 'clean up' }), 'maintenance'))
      .toBe('clean up');
    expect(promptTemplate(project(), 'continue'))
      .toContain('autonomous software factory');
  });
});

describe('bounded file reads', () => {
  it('reads only the requested head/tail and never throws on odd paths', () => {
    const repo = createRepo({ 'big.txt': `${'a'.repeat(5_000)}TAIL` });
    const path = join(repo, 'big.txt');
    expect(readHead(path, 100)).toHaveLength(100);
    expect(readHead(path, 100)).toMatch(/^a+$/);
    expect(readTail(path, 4)).toBe('TAIL');
    expect(readHeadBytes(path, 3)?.toString('utf8')).toBe('aaa');
    expect(readHead(join(repo, 'missing.txt'), 100)).toBeNull();
    // readTail used to throw here while readHead returned null; callers
    // rely on the null (review verdicts, execution output fallback).
    expect(readTail(join(repo, 'missing.txt'), 100)).toBeNull();
    expect(readTail(repo, 100)).toBeNull();
    expect(isFile(repo)).toBe(false);
    expect(readHead(repo, 100)).toBeNull();
  });

  it('treats a directory where a TODO should be as missing, not an error', () => {
    const repo = createRepo({ 'TODO.md': '# t\n' });
    mkdirSync(join(repo, 'adir'));
    expect(detectCompletion(repo, task('adir'))).toMatchObject({ complete: false });
  });
});

describe('byte-bounded text slicing', () => {
  it('never splits a multibyte code point', () => {
    expect(headBytes('\u{1F600}\u{1F600}', 5)).toBe('\u{1F600}');
    expect(headBytes('\u00e9\u00e9\u00e9', 5)).toBe('\u00e9\u00e9');
    expect(tailBytes('\u{1F600}\u{1F600}', 5)).toBe('\u{1F600}');
    expect(tailBytes('abcdef', 3)).toBe('def');
    expect(headBytes('abc', 0)).toBe('');
    expect(tailBytes('abc', 0)).toBe('');
  });
});

describe('daily timer', () => {
  it('routes sync throws and rejections to onError and stops cleanly', async () => {
    vi.useFakeTimers();
    try {
      const errors: unknown[] = [];
      let runs = 0;
      const timer = startTimer(1000, () => {
        runs += 1;
        throw new Error('boom');
      }, (error) => errors.push(error));
      await vi.advanceTimersByTimeAsync(2500);
      expect(runs).toBe(2);
      expect(errors).toHaveLength(2);
      timer.stop();
      await vi.advanceTimersByTimeAsync(2000);
      expect(runs).toBe(2);

      const rejected = startTimer(1000, () => Promise.reject(new Error('async boom')), (error) => errors.push(error));
      await vi.advanceTimersByTimeAsync(1500);
      expect(errors.some((error) => error instanceof Error && error.message === 'async boom')).toBe(true);
      rejected.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('process liveness', () => {
  it('reports self alive and invalid pids dead', () => {
    expect(pidAlive(process.pid)).toBe(true);
    expect(processGroupAlive(process.pid)).toBe(false);
    expect(pidAlive(0)).toBe(false);
    expect(pidAlive(-1)).toBe(false);
  });
});

describe('agent resolution', () => {
  it('prefers the per-stage agent, then the project default, else null', () => {
    const config = mergeProjectConfig({ agent: 'crunch', stageAgents: { review: 'plan' } });
    expect(resolveConfigAgent(config, 'continue')).toBe('crunch');
    expect(resolveConfigAgent(config, 'review')).toBe('plan');
    expect(resolveConfigAgent(config, 'maintenance')).toBe('crunch');
    expect(resolveConfigAgent(mergeProjectConfig({}), 'continue')).toBeNull();
    const blankStage = mergeProjectConfig({ agent: 'crunch', stageAgents: { continue: '  ' } });
    expect(resolveConfigAgent(blankStage, 'continue')).toBe('crunch');
  });
});

describe('git timeouts', () => {
  it('fails loudly instead of hanging when git hangs', () => {
    // A sleeper `git` first on PATH simulates a hung git (stale lock, slow
    // filesystem). Synchronous git without a timeout would freeze the
    // whole control plane; integrity-critical readers must throw.
    const bin = mkdtempSync(join(tmpdir(), 'factory-fakebin-'));
    const sleeper = join(bin, 'git');
    writeFileSync(sleeper, '#!/bin/sh\nsleep 30\n');
    chmodSync(sleeper, 0o755);
    const repo = createRepo({ 'TODO.md': '# t\n' });
    const previousPath = process.env.PATH;
    process.env.PATH = `${bin}:${previousPath ?? ''}`;
    try {
      const started = Date.now();
      expect(() => runGit(repo, ['status'], 250)).toThrow(/timed out/);
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      process.env.PATH = previousPath;
    }
  });
});

describe('porcelain file parsing', () => {
  it('reports rename destinations and space-containing paths verbatim', () => {
    const repo = harnessCreateRepo({ 'old name.txt': 'x\n', 'plain.txt': 'y\n' });
    execFileSync('git', ['-C', repo, 'mv', 'old name.txt', 'new name.txt']);
    writeFileSync(join(repo, 'with space.txt'), 'untracked\n');
    const files = porcelainFiles(repo);
    expect(files).toContain('new name.txt');
    expect(files).toContain('with space.txt');
    expect(files).not.toContain('old name.txt');
    expect(files).not.toContain('old name.txt -> new name.txt');
  });
});

describe('suite runner', () => {
  it('hard-finishes when a daemonized grandchild holds stdout open', async () => {
    // The suite spawns a detached `sleep` inheriting stdout, so killing
    // the suite's process group cannot close the pipe. The runner must
    // still resolve (error) instead of wedging the lane in verifying.
    const repo = createRepo({ 'package.json': '{}' });
    const started = Date.now();
    const result = await runSuites(repo, [nodeSuite(
      "const { spawn } = require('node:child_process');"
        + " spawn('sleep', ['30'], { detached: true, stdio: 'inherit' }).unref();"
        + ' setTimeout(() => {}, 30000);',
      'unit', { timeoutMs: 800, filePatterns: [] },
    )], {});
    expect(result.status).toBe('error');
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 20_000);
});

describe('runCaptured core (P1-8)', () => {
  const node = (script: string) => ({ command: process.execPath, args: ['-e', script] });

  it('captures stdout/stderr and the exit code', async () => {
    let stdout = '';
    let stderr = '';
    const outcome = await runCaptured({
      ...node("process.stdout.write('out'); process.stderr.write('err'); process.exit(3);"),
      timeoutMs: 5_000,
      onStdout: (text) => { stdout += text; },
      onStderr: (text) => { stderr += text; },
    });
    expect(outcome.exitCode).toBe(3);
    expect(outcome.timedOut).toBe(false);
    expect(outcome.aborted).toBe(false);
    expect(outcome.spawnError).toBeUndefined();
    expect(stdout).toContain('out');
    expect(stderr).toContain('err');
  });

  it('kill-on-timeout settles promptly with timedOut set', async () => {
    const started = Date.now();
    const outcome = await runCaptured({
      ...node('setTimeout(() => {}, 30000);'),
      timeoutMs: 300,
      killOnTimeout: 'kill',
    });
    expect(outcome.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('abort settles with aborted set (escalate policy)', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const pending = runCaptured({
      ...node('setTimeout(() => {}, 30000);'),
      timeoutMs: 30_000,
      signal: controller.signal,
      killOnTimeout: 'escalate',
      hardFinishMs: 6_500,
    });
    setTimeout(() => controller.abort(), 150);
    const outcome = await pending;
    expect(outcome.aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('pre-aborted signal in kill mode settles immediately (no TDZ on timer/listener)', async () => {
    const controller = new AbortController();
    controller.abort();
    const started = Date.now();
    const outcome = await runCaptured({
      ...node('setTimeout(() => {}, 30000);'),
      timeoutMs: 30_000,
      signal: controller.signal,
      killOnTimeout: 'kill',
    });
    expect(outcome.aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('spawn failure reports spawnError instead of hanging', async () => {
    const outcome = await runCaptured({
      command: '/nonexistent/factory-no-such-bin',
      timeoutMs: 5_000,
    });
    expect(outcome.spawnError).toBeTruthy();
    expect(outcome.exitCode).toBeNull();
  });
});

describe('model identifier helpers', () => {
  it('splits provider and display segments (slash-less falls back to opencode)', () => {
    expect(providerNameOf('openrouter/anthropic/claude-sonnet-4')).toBe('openrouter');
    expect(displayNameOf('openrouter/anthropic/claude-sonnet-4')).toBe('claude-sonnet-4');
    expect(providerNameOf('local-model')).toBe('opencode');
    expect(displayNameOf('local-model')).toBe('local-model');
  });
});
describe('failure classification', () => {
  it('distinguishes provider, network, and coding failures', () => {
    expect(classifyError('429 too many requests')).toBe('rate_limit');
    expect(classifyError('ECONNREFUSED')).toBe('network');
    expect(classifyError('model not found')).toBe('model_unavailable');
    expect(classifyError('TypeError: x is undefined')).toBe('coding');
    // Overflow guard (§2.3/S5): provider context refusals classify apart from coding.
    expect(isContextOverflowError('context_length_exceeded: maximum context length is 200000 tokens')).toBe(true);
    expect(isContextOverflowError('Prompt is too long')).toBe(true);
    expect(isContextOverflowError('429 too many tokens per minute')).toBe(false);
    expect(isContextOverflowError('TypeError: x is undefined')).toBe(false);
  });
});

// The dashboard-freshness input list exists twice (run.sh `find` line
// and ensureDashboardBuilt in scripts/harness.ts) and must stay in
// sync by hand; this guard fails the suite when one side drifts.
describe('dashboard freshness path list', () => {
  it('run.sh and scripts/harness.ts list the same dashboard inputs', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const harness = readFileSync(join(root, 'scripts/harness.ts'), 'utf8');
    const runSh = readFileSync(join(root, 'run.sh'), 'utf8');
    const expected = [
      'apps/dashboard/src', 'packages/shared/src', 'apps/dashboard/index.html',
      'apps/dashboard/vite.config.ts', 'apps/dashboard/package.json', 'apps/dashboard/tsconfig.json',
    ];
    const harnessList = harness.match(/stale = !existsSync\(dist\) \|\| \[([\s\S]*?)\]\.some/);
    const harnessPaths = [...(harnessList?.[1]?.matchAll(/'([^']+)'/g) ?? [])]
      .map((m) => m[1]!);
    expect(harnessPaths.toSorted()).toEqual(expected.toSorted());
    const runLine = runSh.split('\n').find((line) => line.includes('find apps/dashboard/src'));
    const runPaths = (runLine?.trim().split(/\s+/) ?? [])
      .filter((tok) => tok.startsWith('apps/') || tok.startsWith('packages/'));
    expect(runPaths.toSorted()).toEqual(expected.toSorted());
  });
});

