import { spawn } from 'node:child_process';
import type { Suite, VerificationStatus, VerificationSummary } from '@factory/shared';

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

function runSuite(repoPath: string, suite: Suite, env: Record<string, string>): Promise<SuiteResult> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let output = '';
    let settled = false;
    let timedOut = false;
    let spawnError: string | undefined;

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      const parsed = counts(output);
      const observed = parsed.passed + parsed.failed + parsed.skipped;
      if (spawnError) {
        resolve({ suite, status: 'error', ...parsed, durationMs, error: spawnError });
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

    const child = spawn(suite.command, suite.args, {
      cwd: repoPath,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid) process.kill(-child.pid, 'SIGTERM');
        else child.kill('SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
      setTimeout(() => {
        try {
          if (child.pid) process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      }, 5_000).unref();
    }, suite.timeoutMs);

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
): Promise<{ status: VerificationStatus; summary: VerificationSummary }> {
  if (suites.length === 0) {
    return {
      status: 'skipped',
      summary: { v: 1, suites: [], note: 'no suites detected' },
    };
  }

  const results = await pool(suites, CONCURRENCY, (suite) => runSuite(repoPath, suite, env));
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
