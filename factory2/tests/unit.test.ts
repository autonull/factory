import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createLineSplitter } from '../packages/core/src/adapter.js';
import { capOutput, headBytes, readHead, tailBytes } from '../packages/core/src/bytes.js';
import {
  changedFiles, headSha, isRepoRoot, logSinceSha, recentLog, statusPorcelain,
} from '../packages/core/src/git.js';
import {
  classifyError, isContextOverflowError, isTransientProviderError,
  shouldAutoRetryTransientProviderError, lookupContextWindowFromCache,
} from '../packages/core/src/models.js';
import { killProcessGroupByPid, pidAlive, processLooksLikeAgent } from '../packages/core/src/process.js';
import {
  COMPLETE_MARKER, contentLines, deriveWork, derivedPercent, extractPlanPath, fileDerivation,
  fileProgress, isPlanSignalLine, parsePlanSignals, parseWorkItems, progressMarkerOf,
} from '../packages/core/src/plan.js';
import { otherQueuedCount } from '../packages/core/src/scheduler.js';
import { autoResumeAfterTimeout, shouldReenqueue } from '../packages/core/src/runner.js';
import { buildContinuePrompt, summarizeDirty } from '../packages/core/src/prompt.js';
import { pruneHistory, selectRunsToPrune } from '../packages/core/src/retention.js';
import { checkRepoRoots, probeWritableDir } from '../packages/core/src/preflight.js';
import {
  createDb, insertTask, addModels, clearAllModels, listModels, addModelRow,
} from '../packages/core/src/store.js';

describe('runner timeout recovery', () => {
  const plan = { kind: 'plan' as const, dispatch: 'continue' as const };
  const planLinkedPrompt = { kind: 'prompt' as const, dispatch: 'continue' as const, plan_path: 'TODO.md' };

  it('auto-resumes a plan once after a hard timeout', () => {
    expect(autoResumeAfterTimeout({ timedOut: true }, plan, 1)).toBe(true);
  });

  it('auto-resumes a plan-linked prompt task (has plan_path)', () => {
    expect(autoResumeAfterTimeout({ timedOut: true }, planLinkedPrompt, 1)).toBe(true);
    expect(autoResumeAfterTimeout({ timedOut: true }, planLinkedPrompt, 2)).toBe(false);
  });

  it('does not auto-resume twice, on a fresh run, on standalone prompt tasks, or when not timed out', () => {
    expect(autoResumeAfterTimeout({ timedOut: true }, plan, 2)).toBe(false);
    expect(autoResumeAfterTimeout({ timedOut: true }, { ...plan, dispatch: 'fresh' }, 1)).toBe(false);
    expect(autoResumeAfterTimeout({ timedOut: true }, { kind: 'prompt', dispatch: 'continue' }, 1)).toBe(false);
    expect(autoResumeAfterTimeout({ timedOut: false }, plan, 1)).toBe(false);
    expect(autoResumeAfterTimeout(null, plan, 1)).toBe(false);
  });
});

describe('delta continuation prompt', () => {
  it('includes known facts and ends with the progress rule', () => {
    const text = buildContinuePrompt({
      planPath: 'TODO.md',
      nextItem: 'Implement the parser',
      remaining: 3,
      branch: 'main',
      dirty: summarizeDirty(' M a.ts\n?? b.ts\n'),
    });
    expect(text).toContain('Plan: TODO.md');
    expect(text).toContain('Next unchecked item: Implement the parser');
    expect(text).toContain('Remaining: 3 items');
    expect(text).toContain('Branch: main');
    expect(text).toContain('Working tree: 2 changed files');
    expect(text).toContain('Plan progress: <N>%');
    expect(text).toContain('update the marker `<!-- factory:progress: N% -->`');
    expect(text.endsWith('Plan progress: <N>%` (estimated percentage of the plan completed so far). Also update the marker `<!-- factory:progress: N% -->` in the plan file so progress persists across sessions.')).toBe(true);
  });

  it('omits unknown facts and renders no unresolved tokens', () => {
    const bare = buildContinuePrompt({});
    expect(bare).not.toMatch(/Plan:|Next unchecked item:|Remaining:|Branch:|Working tree:/);
    expect(bare).not.toMatch(/undefined|null|\$\{/);
    const sparse = buildContinuePrompt({ planPath: 'TODO.md', remaining: 0, dirty: null, branch: null });
    expect(sparse).toContain('Plan: TODO.md');
    expect(sparse).not.toContain('Remaining:');
    expect(sparse).not.toContain('Branch:');
    expect(sparse).not.toContain('Working tree:');
    expect(sparse).not.toMatch(/undefined|null|\$\{/);
    expect(summarizeDirty('')).toBe('clean');
    expect(summarizeDirty(null)).toBeNull();
    expect(summarizeDirty(' M one.ts\n')).toBe('1 changed file');
  });
});

describe('preflight diagnostics', () => {
  it('probes a writable data dir and flags a non-directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-preflight-'));
    try {
      expect(probeWritableDir(dir).ok).toBe(true);
      const file = join(dir, 'not-a-dir');
      writeFileSync(file, 'x');
      expect(probeWritableDir(file).ok).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('flags missing repo paths and passes a git root', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-repos-'));
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
      expect(checkRepoRoots([]).ok).toBe(true);
      expect(checkRepoRoots([dir]).ok).toBe(true);
      const result = checkRepoRoots([dir, join(dir, 'missing')]);
      expect(result.ok).toBe(false);
      expect(result.detail).toContain('missing');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('run retention', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = 1_000 * DAY;
  const runs = [
    { id: 'old', task_id: 't1', status: 'done', started_at: now - 40 * DAY },
    { id: 'latest', task_id: 't1', status: 'done', started_at: now - 35 * DAY },
    { id: 'fresh', task_id: 't2', status: 'done', started_at: now - 1 * DAY },
    { id: 'running', task_id: 't3', status: 'running', started_at: now - 50 * DAY },
    { id: 'only', task_id: 't4', status: 'failed', started_at: now - 50 * DAY },
  ];

  it('prunes only old runs that are not newest for their task or running', () => {
    expect(selectRunsToPrune(runs, now, { runRetentionDays: 30 }).map((r) => r.id)).toEqual(['old']);
    expect(selectRunsToPrune(runs, now, { runRetentionDays: 60 }).map((r) => r.id)).toEqual([]);
    expect(selectRunsToPrune(runs, now, { runRetentionDays: 0 })).toEqual([]);
  });

  it('deletes selected runs and expired events only', () => {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE runs (id TEXT PRIMARY KEY, task_id TEXT, status TEXT, started_at INTEGER)');
    db.exec('CREATE TABLE events (id INTEGER PRIMARY KEY, type TEXT, ts INTEGER)');
    const insertRun = db.prepare('INSERT INTO runs VALUES (?, ?, ?, ?)');
    for (const run of runs) insertRun.run(run.id, run.task_id, run.status, run.started_at);
    db.prepare('INSERT INTO events VALUES (1, ?, ?)').run('old.event', now - 40 * DAY);
    db.prepare('INSERT INTO events VALUES (2, ?, ?)').run('fresh.event', now - 1 * DAY);
    const result = pruneHistory(db, { runRetentionDays: 30 }, now);
    expect(result).toEqual({ runsDeleted: 1, eventsDeleted: 1, kept: 4 });
    const ids = (db.prepare('SELECT id FROM runs ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id);
    expect(ids).not.toContain('old');
    expect(ids).toHaveLength(4);
    const events = (db.prepare('SELECT type FROM events').all() as Array<{ type: string }>).map((e) => e.type);
    expect(events).toEqual(['fresh.event']);
    expect(pruneHistory(db, { runRetentionDays: 0 }, now)).toEqual({ runsDeleted: 0, eventsDeleted: 0, kept: 0 });
  });
});

describe('startup recovery re-enqueue decision', () => {
  it('re-enqueues only when no old agent can still be running', () => {
    expect(shouldReenqueue('dead')).toBe(true);
    expect(shouldReenqueue('killed')).toBe(true);
    expect(shouldReenqueue('no-pid')).toBe(true);
    expect(shouldReenqueue('not-agent')).toBe(false);
    expect(shouldReenqueue('survived')).toBe(false);
  });
});

describe('adapter line splitter', () => {
  it('emits only complete lines across chunk and code-point boundaries', () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line));
    const buffer = Buffer.from('{"text":"héllo ✓"}\nsecond\n');
    const cut = buffer.indexOf(Buffer.from('é')) + 1;
    splitter.write(buffer.subarray(0, cut));
    expect(lines).toEqual([]);
    splitter.write(buffer.subarray(cut));
    expect(lines).toEqual(['{"text":"héllo ✓"}', 'second']);
  });

  it('flushes a final line without a newline and skips blank lines', () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line));
    splitter.write(Buffer.from('one\n\ntwo'));
    expect(lines).toEqual(['one']);
    splitter.end();
    expect(lines).toEqual(['one', 'two']);
  });
});

describe('models.dev context cache', () => {
  const withCache = (content: string | null) => {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-models-'));
    const file = join(dir, 'models.json');
    if (content !== null) writeFileSync(file, content);
    return { dir, file };
  };

  it('reads a provider/model context limit and tolerates missing or bad data', () => {
    const good = withCache(JSON.stringify({
      acme: { models: { big: { limit: { context: 200000 } }, small: { limit: {} } } },
    }));
    try {
      expect(lookupContextWindowFromCache('acme/big', good.file)).toBe(200000);
      expect(lookupContextWindowFromCache('acme/small', good.file)).toBeNull();
      expect(lookupContextWindowFromCache('other/big', good.file)).toBeNull();
      expect(lookupContextWindowFromCache('no-slash', good.file)).toBeNull();
    } finally {
      rmSync(good.dir, { recursive: true, force: true });
    }
    const malformed = withCache('{not json');
    try {
      expect(lookupContextWindowFromCache('acme/big', malformed.file)).toBeNull();
    } finally {
      rmSync(malformed.dir, { recursive: true, force: true });
    }
    const missing = withCache(null);
    try {
      expect(lookupContextWindowFromCache('acme/big', missing.file)).toBeNull();
    } finally {
      rmSync(missing.dir, { recursive: true, force: true });
    }
  });

  it('re-reads the cache when the file mtime changes', () => {
    const first = withCache(JSON.stringify({ acme: { models: { big: { limit: { context: 1000 } } } } }));
    try {
      expect(lookupContextWindowFromCache('acme/big', first.file)).toBe(1000);
      writeFileSync(first.file, JSON.stringify({ acme: { models: { big: { limit: { context: 4000 } } } } }));
      const future = new Date(Date.now() + 10_000);
      utimesSync(first.file, future, future);
      expect(lookupContextWindowFromCache('acme/big', first.file)).toBe(4000);
    } finally {
      rmSync(first.dir, { recursive: true, force: true });
    }
  });
});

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

describe('plan parsing', () => {
  it('derives work items with sections and checkbox progress', () => {
    const content = '# Plan\n## One\n- [ ] alpha\n- [x] beta\n## Two\n* [X] gamma\n';
    const work = deriveWork(content);
    expect(work.total).toBe(3);
    expect(work.done).toBe(2);
    expect(work.remaining).toBe(1);
    expect(work.items.map((item) => item.section)).toEqual(['One', 'One', 'Two']);
    expect(work.next?.text).toBe('alpha');
    expect(work.percent).toBe(67);
  });

  it('ignores checkboxes and markers inside fences and blockquotes', () => {
    const content = [
      '- [ ] real',
      '```md',
      '- [x] fake',
      '<!-- factory:progress: 90% -->',
      '```',
      '> - [x] quoted',
      '> <!-- factory:progress: 80% -->',
    ].join('\n');
    expect(parsePlanSignals(content).percent).toBeUndefined();
    expect(parseWorkItems(content).map((item) => item.text)).toEqual(['real']);
    expect(contentLines(content).some((line) => line.includes('factory:progress'))).toBe(false);
  });

  it('uses the last marker, clamps progress, and parses signals', () => {
    expect(progressMarkerOf('factory:progress: 150%')).toBe(100);
    expect(progressMarkerOf('<!-- factory:progress: 42% -->')).toBe(42);
    expect(progressMarkerOf('factory:progress: 0')).toBe(0);
    const signals = parsePlanSignals([
      '<!-- factory:progress: 40% -->',
      '<!-- factory:progress: 80% -->',
      'factory:feedback: doing well',
      '<!-- factory:schema: 3 -->',
    ].join('\n'));
    expect(signals).toEqual({ percent: 80, feedback: 'doing well', schemaVersion: 3 });
    expect(isPlanSignalLine('factory:progress: 10%')).toBe(true);
    expect(isPlanSignalLine('not a signal')).toBe(false);
  });

  it('handles completion cases and missing items', () => {
    const marker = deriveWork(`${COMPLETE_MARKER}\n`);
    expect(marker.complete).toBe(true);
    expect(marker.percent).toBe(100);
    expect(derivedPercent(marker)).toBe(100);

    const explicit = deriveWork('factory:progress: 100%');
    expect(explicit.complete).toBe(true);
    expect(explicit.percent).toBe(100);

    const allChecked = deriveWork('- [x] a\n- [x] b');
    expect(allChecked.complete).toBe(true);
    expect(allChecked.percent).toBe(100);
    expect(derivedPercent(allChecked)).toBe(100);

    const empty = deriveWork('# Empty plan');
    expect(empty.complete).toBe(false);
    expect(empty.percent).toBeUndefined();
    expect(derivedPercent(empty)).toBeNull();

    expect(derivedPercent(deriveWork('factory:progress: 50%'))).toBeNull();
  });

  it('reads plan files from a bounded head within the repo root', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-plan-'));
    try {
      writeFileSync(join(dir, 'TODO.md'), '# Plan\n<!-- factory:progress: 60% -->\n');
      expect(fileProgress(dir, 'TODO.md')).toBe(60);
      expect(fileDerivation(dir, 'TODO.md')?.total).toBe(0);
      writeFileSync(join(dir, 'big.md'), `${'x'.repeat(100_000)}\nfactory:progress: 90%\n`);
      expect(fileProgress(dir, 'big.md')).toBeNull();
      expect(fileProgress(dir, '../outside.md')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('model failures', () => {
  it('classifies context overflow separately from generic failures', () => {
    for (const message of [
      'context length exceeded',
      'maximum context length',
      'prompt is too long',
      'input is too long',
      'max context tokens',
    ]) {
      expect(isContextOverflowError(message), message).toBe(true);
    }
    for (const message of ['simulated failure', 'primary model unavailable', 'execution failed']) {
      expect(isContextOverflowError(message), message).toBe(false);
    }
  });

  it('classifies provider failures', () => {
    expect(classifyError('401 unauthorized')).toBe('auth');
    expect(classifyError('429 rate limit')).toBe('rate_limit');
    expect(classifyError('model not found')).toBe('model_unavailable');
    expect(classifyError('ECONNREFUSED')).toBe('network');
    expect(classifyError('503 service unavailable')).toBe('provider_outage');
    expect(classifyError('execution failed')).toBe('coding');
  });
});

describe('git context', () => {
  it('reads head, log, status, changed files, and repo root from a temp repo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-git-'));
    const sub = join(dir, 'sub');
    mkdirSync(sub);
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
    try {
      git('init', '-b', 'main');
      git('config', 'user.name', 'test');
      git('config', 'user.email', 'test@test');
      writeFileSync(join(dir, 'a.txt'), 'one\n');
      git('add', '-A');
      git('commit', '-m', 'first commit');
      const first = headSha(dir)!;
      expect(first).toMatch(/^[0-9a-f]{40}$/);
      expect(isRepoRoot(dir)).toBe(true);
      expect(isRepoRoot(sub)).toBe(false);
      expect(statusPorcelain(dir)).toBe('');
      expect(recentLog(dir)).toContain('first commit');
      expect(logSinceSha(dir, first)).toBe('');

      writeFileSync(join(dir, 'a.txt'), 'two\n');
      writeFileSync(join(dir, 'b.txt'), 'new\n');
      expect(statusPorcelain(dir)).not.toBe('');
      expect(changedFiles(dir, first).sort()).toEqual(['a.txt', 'b.txt']);
      git('add', '-A');
      git('commit', '-m', 'second commit');
      const second = headSha(dir)!;
      expect(second).not.toBe(first);
      expect(logSinceSha(dir, first)).toContain('second commit');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const hasProc = existsSync('/proc/self/cmdline');
const procTest = hasProc ? it : it.skip;

describe('process recovery', () => {
  procTest('does not match a non-agent child and matches one whose argv names opencode', async () => {
    const spawned = (child: ReturnType<typeof spawn>) => new Promise<void>((resolve, reject) => {
      child.once('spawn', () => resolve());
      child.once('error', reject);
    });
    const markers = ['opencode', 'fake-opencode.mjs'];
    const nonAgent = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    const nonAgentExit = new Promise<void>((resolve) => nonAgent.once('exit', () => resolve()));
    await spawned(nonAgent);
    const nonAgentPid = nonAgent.pid!;
    expect(processLooksLikeAgent(nonAgentPid, markers)).toBe(false);
    expect(pidAlive(nonAgentPid)).toBe(true);
    nonAgent.kill('SIGKILL');
    await nonAgentExit;

    const agent = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'opencode'], { stdio: 'ignore' });
    const agentExit = new Promise<void>((resolve) => agent.once('exit', () => resolve()));
    await spawned(agent);
    const agentPid = agent.pid!;
    let matched = false;
    for (let attempt = 0; attempt < 50 && !matched; attempt += 1) {
      matched = processLooksLikeAgent(agentPid, markers);
      if (!matched) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(matched).toBe(true);
    killProcessGroupByPid(agentPid, 'SIGKILL');
    await agentExit;
    for (let attempt = 0; attempt < 50 && pidAlive(agentPid); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(pidAlive(agentPid)).toBe(false);
  });
});

describe('model queue bulk operations', () => {
  // createDb resolves relative paths against the repo root, so use a real
  // temp file per test instead of ':memory:' (which becomes a shared file).
  function tempDb() {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-models-'));
    const db = createDb(join(dir, 'test.db'));
    return {
      db,
      dir,
      cleanup: () => { db.close(); rmSync(dir, { recursive: true, force: true }); },
    };
  }

  it('addModels dedupes within input and against the queue, preserving order', () => {
    const { db, cleanup } = tempDb();
    try {
      addModelRow(db, 'openscale/model');
      const result = addModels(db, ['openscale/spare', 'openscale/model', 'openscale/spare', '  openscale/third  ']);
      expect(result.added).toEqual(['openscale/spare', 'openscale/third']);
      expect(result.skipped).toEqual(['openscale/model', 'openscale/spare']);
      expect(listModels(db).map((m) => m.identifier)).toEqual([
        'openscale/model', 'openscale/spare', 'openscale/third',
      ]);
    } finally {
      cleanup();
    }
  });

  it('clearAllModels empties the queue and clears lane preferences', () => {
    const { db, dir, cleanup } = tempDb();
    try {
      addModels(db, ['openscale/model', 'openscale/spare']);
      db.prepare('INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)')
        .run('ptest', 'demo', join(dir, 'repo'), Date.now());
      db.prepare('UPDATE projects SET model = ? WHERE id = ?').run('openscale/spare', 'ptest');
      const seeded = listModels(db).length;
      expect(clearAllModels(db)).toBe(seeded);
      expect(listModels(db)).toEqual([]);
      expect(db.prepare('SELECT model FROM projects WHERE id = ?').get('ptest')).toEqual({ model: null });
      expect(clearAllModels(db)).toBe(0);
    } finally {
      cleanup();
    }
  });
});

describe('transient provider error retry policy', () => {
  const organError = "Function '8c5526a6-7ce6-4d65-b5d6-62c72144cf15': Not found for account 'FipA8j5jawFUlKSqYuL6I14HGN8B04oU4ZMCHTE5XvQ'";
  const zhRateLimit = '您已达到总请求数限制：1分钟内最多请求1次，包括失败次数，请检查您的请求是否正确 (request id: 202612211410294322566808268d9d6AAMALWlA)';

  it('recognizes the organ iteration-8 provider error and other transients', () => {
    expect(isTransientProviderError(organError)).toBe(true);
    expect(isTransientProviderError('429 rate limit exceeded')).toBe(true);
    expect(isTransientProviderError('503 Service Unavailable')).toBe(true);
    expect(isTransientProviderError('socket hang up')).toBe(true);
    expect(isTransientProviderError(zhRateLimit)).toBe(true);
    expect(classifyError(zhRateLimit)).toBe('rate_limit');
  });

  it('does not retry auth, model-not-found, coding, or empty errors', () => {
    expect(isTransientProviderError('401 Unauthorized: invalid api key')).toBe(false);
    expect(isTransientProviderError('model not found: fake/nope')).toBe(false);
    expect(isTransientProviderError('simulated failure')).toBe(false);
    expect(isTransientProviderError('context length exceeded: input is too long')).toBe(false);
    expect(isTransientProviderError('')).toBe(false);
    expect(isTransientProviderError(null)).toBe(false);
    expect(isTransientProviderError(undefined)).toBe(false);
  });

  it('bounds auto-retries to two transient failures including the current one', () => {
    expect(shouldAutoRetryTransientProviderError(organError, 1)).toBe(true);
    expect(shouldAutoRetryTransientProviderError(organError, 2)).toBe(true);
    expect(shouldAutoRetryTransientProviderError(organError, 3)).toBe(false);
    expect(shouldAutoRetryTransientProviderError('simulated failure', 1)).toBe(false);
  });
});

describe('plan path extraction', () => {
  it('extracts plan files from plan prompts and todo paths', () => {
    expect(extractPlanPath('Complete the plan file TODO.md in this repository.')).toBe('TODO.md');
    expect(extractPlanPath('Continue implementing the `TODO30.md` plan')).toBe('TODO30.md');
    expect(extractPlanPath('Follow docs/PLAN.md carefully')).toBe('docs/PLAN.md');
    expect(extractPlanPath('Complete the plan file FOO.md now')).toBe('FOO.md');
  });

  it('ignores unrelated docs such as AGENTS.md or README.md', () => {
    expect(extractPlanPath('Perform refactoring/cleanup throughout the codebase.\n- Apply `AGENTS.md` guidelines/principles')).toBeNull();
    expect(extractPlanPath('Read README.md and CHANGELOG.md before editing')).toBeNull();
    expect(extractPlanPath('no markdown path here')).toBeNull();
    expect(extractPlanPath(null)).toBeNull();
  });
});

describe('fair yield with duplicate plan tasks', () => {
  function task(id: string, projectId: string, planPath: string | null): Parameters<typeof insertTask>[1] {
    const now = Date.now();
    return {
      id, project_id: projectId, kind: 'prompt', path: null, prompt: 'continue',
      dispatch: 'continue', plan_path: planPath, source_prompt: null, iteration: 1,
      created_at: now, updated_at: now,
    };
  }

  it('excludes same-plan queued duplicates from the yield rival count', () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory2-yield-'));
    const db = createDb(join(dir, 'test.db'));
    try {
      const now = Date.now();
      const insertProject = db.prepare(
        'INSERT INTO projects (id, name, repo_path, created_at) VALUES (?, ?, ?, ?)');
      insertProject.run('p1', 'one', join(dir, 'repo1'), now);
      insertProject.run('p2', 'two', join(dir, 'repo2'), now);
      insertTask(db, task('t1', 'p1', 'TODO1.md'));
      insertTask(db, task('t2', 'p1', 'TODO1.md'));
      insertTask(db, task('t3', 'p1', 'TODO2.md'));
      insertTask(db, task('t4', 'p2', 'TODO1.md'));

      expect(otherQueuedCount(db, 't1', { projectId: 'p1', planPath: 'TODO1.md' })).toBe(2);
      expect(otherQueuedCount(db, 't1')).toBe(3);
      expect(otherQueuedCount(db, 't1', { projectId: 'p1', planPath: null })).toBe(3);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
