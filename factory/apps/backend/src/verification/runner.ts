import type { Suite, VerificationStatus, VerificationSummary } from '@factory/shared';
import { childEnv } from '../executions/adapter';
import { runCaptured } from '../system/process';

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

async function runSuite(
  repoPath: string,
  suite: Suite,
  env: Record<string, string>,
  signal?: AbortSignal,
): Promise<SuiteResult> {
  // Suites run agent-authored code (the agent can edit package.json
  // scripts): use the adapter's allowlisted env, never the factory's own
  // process env (FACTORY_TOKEN and friends stay out of test processes).
  // Per-project config.env is the sanctioned extra channel. Spawn/
  // timeout/kill mechanics live in the shared `runCaptured` core
  // (`.7` P1-8); the escalate + hard-finish policy preserves the
  // daemonized-grandchild guard (SIGTERM now, SIGKILL at +5s,
  // hard-finish at +6.5s if `close` never fires and the lane would
  // wedge in `verifying` forever).
  let output = '';
  const append = (text: string) => {
    output = `${output}${text}`.slice(-OUTPUT_LIMIT);
  };
  const outcome = await runCaptured({
    command: suite.command,
    args: suite.args,
    cwd: repoPath,
    env: childEnv(env),
    timeoutMs: suite.timeoutMs,
    signal,
    killOnTimeout: 'escalate',
    hardFinishMs: 6_500,
    onStdout: append,
    onStderr: append,
  });
  const { durationMs } = outcome;
  const parsed = counts(output);
  const observed = parsed.passed + parsed.failed + parsed.skipped;
  if (outcome.spawnError) {
    return { suite, status: 'error', ...parsed, durationMs, error: outcome.spawnError };
  }
  if (outcome.aborted) {
    return { suite, status: 'error', ...parsed, durationMs, error: 'aborted' };
  }
  if (outcome.timedOut) {
    return {
      suite, status: 'error', ...parsed, durationMs,
      error: `timeout after ${suite.timeoutMs}ms`,
    };
  }
  if (outcome.exitCode !== 0) {
    return {
      suite,
      status: 'failed',
      passed: parsed.passed,
      failed: parsed.failed || 1,
      skipped: parsed.skipped,
      durationMs,
    };
  }
  if (observed === 0) {
    return { suite, status: 'passed', passed: 1, failed: 0, skipped: 0, durationMs };
  }
  return {
    suite,
    status: parsed.failed > 0 ? 'failed' : 'passed',
    ...parsed,
    durationMs,
  };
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
