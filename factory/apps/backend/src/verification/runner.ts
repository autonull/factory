import { spawn } from 'node:child_process';
import type { Suite, VerificationStatus, VerificationSummary } from '@factory/shared';
import { childEnv } from '../executions/adapter';

const OUTPUT_LIMIT = 200_000;
const CONCURRENCY = 2;
const MAX_COUNT = 1_000_000;

interface SuiteResult {
  suite: Suite;
  status: 'passed' | 'failed' | 'skipped' | 'error';
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  error?: string;
}

function counts(output: string): { passed: number; failed: number; skipped: number } {
  const passed = [...output.matchAll(/(\d+)\s+passed/g)]
    .reduce((sum, match) => sum + Number(match[1]), 0);
  const failed = [...output.matchAll(/(\d+)\s+failed/g)]
    .reduce((sum, match) => sum + Number(match[1]), 0);
  const skipped = [...output.matchAll(/(\d+)\s+(?:skipped|pending|todo)/g)]
    .reduce((sum, match) => sum + Number(match[1]), 0);
  return {
    passed: Math.min(passed, MAX_COUNT),
    failed: Math.min(failed, MAX_COUNT),
    skipped: Math.min(skipped, MAX_COUNT),
  };
}

function runSuite(
  repoPath: string,
  suite: Suite,
  env: Record<string, string>,
  signal?: AbortSignal,
): Promise<SuiteResult> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let output = '';
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let spawnError: string | undefined;
    let hardTimer: NodeJS.Timeout | undefined;

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (hardTimer) clearTimeout(hardTimer);
      signal?.removeEventListener('abort', onAbort);
      const durationMs = Date.now() - startedAt;
      const parsed = counts(output);
      const observed = parsed.passed + parsed.failed + parsed.skipped;
      if (spawnError) {
        resolve({ suite, status: 'error', ...parsed, durationMs, error: spawnError });
        return;
      }
      if (aborted) {
        resolve({ suite, status: 'error', ...parsed, durationMs, error: 'aborted' });
        return;
      }
      if (timedOut) {
        resolve({
          suite, status: 'error', ...parsed, durationMs,
          error: `timeout after ${suite.timeoutMs}ms`,
        });
        return;
      }
      if (exitCode !== 0) {
        resolve({
          suite,
          status: 'failed',
          passed: parsed.passed,
          failed: parsed.failed || 1,
          skipped: parsed.skipped,
          durationMs,
        });
        return;
      }
      if (observed === 0) {
        resolve({ suite, status: 'passed', passed: 1, failed: 0, skipped: 0, durationMs });
        return;
      }
      resolve({
        suite,
        status: parsed.failed > 0 ? 'failed' : 'passed',
        ...parsed,
        durationMs,
      });
    };

    // Suites run agent-authored code (the agent can edit package.json
    // scripts): use the adapter's allowlisted env, never the factory's own
    // process env (FACTORY_TOKEN and friends stay out of test processes).
    // Per-project config.env is the sanctioned extra channel.
    const child = spawn(suite.command, suite.args, {
      cwd: repoPath,
      env: childEnv(env),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });

    const killGroup = (sig: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch {
        child.kill(sig);
      }
    };
    // A daemonized grandchild (setsid) can inherit the stdout pipe and
    // keep `close` from ever firing after the suite itself is dead.
    // Hard-finish shortly after SIGKILL so the lane can never wedge in
    // `verifying` forever.
    const armHardFinish = () => {
      // Armed at SIGTERM time: SIGKILL follows at +5s, and this fires at
      // +6.5s if `close` still has not arrived (surviving grandchild
      // holding the pipe). A normal close clears it via finish().
      hardTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(null);
      }, 6_500);
      hardTimer.unref();
    };
    const onAbort = () => {
      aborted = true;
      killGroup('SIGTERM');
      armHardFinish();
      setTimeout(() => { killGroup('SIGKILL'); }, 5_000).unref();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();

    const timer = setTimeout(() => {
      timedOut = true;
      killGroup('SIGTERM');
      armHardFinish();
      setTimeout(() => { killGroup('SIGKILL'); }, 5_000).unref();
    }, Math.min(Math.max(suite.timeoutMs, 1), 2_147_483_647));

    child.stdout?.on('data', (buffer: Buffer) => {
      output = `${output}${buffer.toString()}`.slice(-OUTPUT_LIMIT);
    });
    child.stderr?.on('data', (buffer: Buffer) => {
      output = `${output}${buffer.toString()}`.slice(-OUTPUT_LIMIT);
    });
    child.on('error', (error) => {
      spawnError = error.message;
      finish(null);
    });
    child.on('close', (code) => finish(code));
  });
}

async function pool<T, R>(
  items: T[],
  size: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = new Array(Math.min(size, items.length)).fill(0).map(async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function runSuites(
  repoPath: string,
  suites: Suite[],
  env: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ status: VerificationStatus; summary: VerificationSummary }> {
  if (suites.length === 0) {
    return {
      status: 'skipped',
      summary: { v: 1, suites: [], note: 'no suites detected' },
    };
  }

  const results = await pool(suites, CONCURRENCY, (suite) => runSuite(repoPath, suite, env, signal));
  const errors = results.filter((result) => result.status === 'error').length;
  const failed = results.some((result) => result.status === 'failed') ? 1 : 0;
  let status: VerificationStatus;
  if (errors === results.length) status = 'error';
  else if (failed > 0) status = 'failed';
  else if (errors > 0) status = 'partial';
  else status = 'passed';

  return {
    status,
    summary: {
      v: 1,
      suites: results.map((result) => ({
        name: result.suite.name,
        tool: result.suite.tool,
        type: result.suite.type,
        status: result.status,
        passed: result.passed,
        failed: result.failed,
        skipped: result.skipped,
        durationMs: result.durationMs,
        ...(result.error ? { note: result.error } : {}),
      })),
      ...(errors > 0 ? { note: `${errors} suite(s) could not run` } : {}),
    },
  };
}
