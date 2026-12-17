import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { MAX_OUTPUT, MODEL, OPENCODE_BIN, TIMEOUT_MS } from './config';
import { db, event, newId, snapshot, type ProjectRow, type TaskRow } from './db';
import { emit } from './bus';

const outputs = new Map<string, string>();
let current: { taskId: string; runId: string; child: ChildProcess } | null = null;

export function runOutput(runId: string): string {
  if (outputs.has(runId)) return outputs.get(runId)!;
  const row = db.prepare('SELECT output FROM runs WHERE id = ?').get(runId) as { output?: string } | undefined;
  return row?.output ?? '';
}

function appendOutput(runId: string, text: string) {
  const next = (outputs.get(runId) ?? '') + text;
  outputs.set(runId, next.length > MAX_OUTPUT ? next.slice(-MAX_OUTPUT) : next);
  emit({ type: 'output', runId, text });
}

function broadcastSnapshot() {
  emit({ type: 'snapshot', snapshot: snapshot(MODEL) });
}

function record(type: string, fields: Parameters<typeof event>[1]) {
  const entry = event(type, fields);
  emit({ type: 'event', event: entry });
  return entry;
}

export function promptFor(task: TaskRow): string {
  if (task.kind === 'prompt') return task.prompt ?? '';
  return [
    `Complete the plan file ${task.path} in this repository.`,
    'Read it first, then implement the next incomplete item as the smallest complete, verified slice.',
    "Follow the repository's AGENTS.md. Commit logical changes when the slice is complete.",
    'Update the plan file as you go; mark it complete when nothing remains.',
  ].join(' ');
}

function killGroup(pid: number, signal: NodeJS.Signals) {
  try {
    process.kill(-pid, signal);
  } catch {
    try { process.kill(pid, signal); } catch { /* already gone */ }
  }
}

function looksLikeOpencode(pid: number): boolean {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').includes('opencode');
  } catch {
    return false;
  }
}

async function runTask(task: TaskRow & { repo_path: string }) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(task.project_id) as unknown as ProjectRow;
  const runId = newId();
  const startedAt = Date.now();
  db.prepare("INSERT INTO runs (id, task_id, project_id, status, started_at) VALUES (?, ?, ?, 'running', ?)")
    .run(runId, task.id, task.project_id, startedAt);
  db.prepare("UPDATE tasks SET status = 'running', error = NULL, updated_at = ? WHERE id = ?").run(startedAt, task.id);
  record('run.started', {
    projectId: task.project_id,
    taskId: task.id,
    runId,
    payload: {
      kind: task.kind,
      plan: task.path,
      dispatch: task.dispatch,
      sessionId: project.session_id,
    },
  });

  const args = ['run', '--format', 'json', '--model', MODEL];
  const continueSession = task.dispatch !== 'fresh' && project.session_id;
  if (continueSession && project.session_id) {
    args.push('-s', project.session_id);
    if (task.dispatch === 'fork') args.push('--fork');
  }
  args.push(promptFor(task));

  const child = spawn(OPENCODE_BIN, args, {
    cwd: task.repo_path,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  current = { taskId: task.id, runId, child };
  if (child.pid) db.prepare('UPDATE runs SET pid = ? WHERE id = ?').run(child.pid, runId);
  broadcastSnapshot();

  let sessionId: string | null = project.session_id;
  let capturedError: string | null = null;
  let stderrTail = '';
  let stdoutBuffer = '';
  let timedOut = false;
  let lastActivityAt = Date.now();
  let lastText = '';
  let timeoutMessage = 'timeout';
  let stopTimer: NodeJS.Timeout | undefined;
  let finishRun: (code: number | null) => void = () => {};

  const timeoutSnapshot = () => {
    const silentSec = Math.max(0, Math.round((Date.now() - lastActivityAt) / 1000));
    const tail = lastText.replace(/\s+/g, ' ').trim().slice(-240);
    return `timeout after ${Math.round(TIMEOUT_MS / 1000)}s — last activity ${silentSec}s ago`
      + (tail ? `; last output: ${tail}` : '; no output');
  };

  const timer = setTimeout(() => {
    timedOut = true;
    timeoutMessage = timeoutSnapshot();
    if (child.pid) killGroup(child.pid, 'SIGTERM');
    setTimeout(() => { if (child.pid) killGroup(child.pid, 'SIGKILL'); }, 5_000).unref();
    setTimeout(() => finishRun(143), 6_500).unref();
  }, TIMEOUT_MS);
  timer.unref();

  const handleLine = (line: string) => {
    if (!line.trim()) return;
    lastActivityAt = Date.now();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      appendOutput(runId, `${line}\n`);
      lastText = `${lastText}${line}\n`.slice(-500);
      return;
    }
    if (typeof parsed.sessionID === 'string' && parsed.sessionID) sessionId = parsed.sessionID;
    const part = parsed.part as Record<string, unknown> | undefined;
    if (parsed.type === 'text' && part?.type === 'text' && typeof part.text === 'string') {
      appendOutput(runId, part.text);
      lastText = `${lastText}${part.text}`.slice(-500);
    } else if (parsed.type === 'error') {
      const message = (parsed.error as { message?: unknown } | undefined)?.message;
      if (typeof message === 'string') capturedError = message;
    } else if (parsed.type === 'step_finish' && part?.type === 'step-finish' && part.reason === 'stop') {
      // The final step is done. Give the CLI a moment to exit; if it
      // lingers, kill it and settle instead of burning the timeout.
      if (!stopTimer) {
        stopTimer = setTimeout(() => {
          stopTimer = undefined;
          if (child.pid) killGroup(child.pid, 'SIGTERM');
          setTimeout(() => { if (child.pid) killGroup(child.pid, 'SIGKILL'); }, 2_000).unref();
          finishRun(0);
        }, 3_000);
        stopTimer.unref();
      }
    }
  };

  child.stdout?.on('data', (chunk: Buffer) => {
    lastActivityAt = Date.now();
    stdoutBuffer += chunk.toString('utf8');
    let newline = stdoutBuffer.indexOf('\n');
    while (newline >= 0) {
      handleLine(stdoutBuffer.slice(0, newline).replace(/\r$/, ''));
      stdoutBuffer = stdoutBuffer.slice(newline + 1);
      newline = stdoutBuffer.indexOf('\n');
    }
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    lastActivityAt = Date.now();
    const text = chunk.toString('utf8');
    stderrTail = `${stderrTail}${text}`.slice(-4_000);
    lastText = `${lastText}${text}`.slice(-500);
    appendOutput(runId, text);
  });

  const result = await new Promise<{ code: number | null }>((resolveResult) => {
    let done = false;
    finishRun = (code) => {
      if (done) return;
      done = true;
      if (stopTimer) clearTimeout(stopTimer);
      resolveResult({ code });
    };
    child.on('error', (error) => {
      capturedError = error.message;
      finishRun(1);
    });
    child.on('close', (code) => finishRun(code));
  });
  clearTimeout(timer);
  if (stopTimer) clearTimeout(stopTimer);
  if (stdoutBuffer) handleLine(stdoutBuffer.replace(/\r$/, ''));
  child.stdout?.destroy();
  child.stderr?.destroy();

  const failed = timedOut || result.code !== 0;
  const stderrText = stderrTail.trim();
  const error = failed
    ? (timedOut ? timeoutMessage
      : capturedError ?? (stderrText ? stderrText.slice(-500) : `exit ${result.code}`))
    : null;
  const endedAt = Date.now();
  db.prepare(`UPDATE runs SET status = ?, session_id = ?, error = ?, output = ?, ended_at = ? WHERE id = ?`)
    .run(failed ? 'failed' : 'done', sessionId, error, runOutput(runId), endedAt, runId);
  db.prepare('UPDATE tasks SET status = ?, error = ?, updated_at = ? WHERE id = ?')
    .run(failed ? 'failed' : 'done', error, endedAt, task.id);
  if (sessionId && sessionId !== project.session_id) {
    db.prepare('UPDATE projects SET session_id = ? WHERE id = ?').run(sessionId, project.id);
  }
  record(failed ? 'run.failed' : 'run.done', {
    projectId: task.project_id,
    taskId: task.id,
    runId,
    level: failed ? 'error' : 'info',
    payload: { error, sessionId, durationMs: endedAt - startedAt },
  });
  outputs.delete(runId);
  current = null;
  broadcastSnapshot();
  setImmediate(tick);
}

let ticking = false;
export function tick() {
  if (current || ticking) return;
  ticking = true;
  try {
    const task = db.prepare(`
      SELECT t.*, p.repo_path FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.status = 'pending' ORDER BY t.created_at LIMIT 1
    `).get() as unknown as (TaskRow & { repo_path: string }) | undefined;
    if (task) void runTask(task);
  } finally {
    ticking = false;
  }
}

export function healOnStartup() {
  const stale = db.prepare("SELECT id, pid FROM runs WHERE status = 'running'").all() as unknown as
    Array<{ id: string; pid: number | null }>;
  for (const run of stale) {
    if (run.pid && looksLikeOpencode(run.pid)) {
      killGroup(run.pid, 'SIGTERM');
      killGroup(run.pid, 'SIGKILL');
    }
    db.prepare("UPDATE runs SET status = 'failed', error = 'interrupted by restart', ended_at = ? WHERE id = ?")
      .run(Date.now(), run.id);
  }
  db.prepare("UPDATE tasks SET status = 'pending', updated_at = ? WHERE status = 'running'").run(Date.now());
}

export function shutdown(done: () => void) {
  const pid = current?.child.pid;
  if (!pid) return done();
  killGroup(pid, 'SIGTERM');
  // Give the child a moment to die; SIGKILL if it ignores SIGTERM.
  setTimeout(() => {
    killGroup(pid, 'SIGKILL');
    done();
  }, 1_000);
}
