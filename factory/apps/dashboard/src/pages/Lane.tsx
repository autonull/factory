import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Execution, MaintenanceJob, Project, Task } from '@factory/shared';
import { useAction, useRequest } from '../hooks';
import { call, realtime } from '../realtime';
import { useFactoryStore } from '../store';
import { Badge, formatDurationMs, formatTime, statusTone, taskLabel, type QuickPrompt } from '../lib';
import { hasCapacityWait } from '../capacity';
import { Interventions } from '../components/Interventions';
import { Settings } from './Settings';

function OutputPanel({
  executionId,
  title = 'Live output',
  modelLabel,
  picker,
  startedAt,
  running = false,
  durationMs,
}: {
  executionId?: string;
  title?: string;
  modelLabel?: string;
  picker?: ReactNode;
  startedAt?: Date | string | null;
  running?: boolean;
  durationMs?: number | null;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const [wrap, setWrap] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  const elapsedLabel = running && startedAt
    ? `⏱ ${formatDurationMs(now - new Date(startedAt).getTime())}`
    : durationMs != null
      ? `⏱ ${formatDurationMs(durationMs)}`
      : '';
  const output = useFactoryStore((state) => (
    executionId ? state.outputs[executionId] ?? '' : ''
  ));
  const clear = useFactoryStore((state) => state.clearOutput);
  const append = useFactoryStore((state) => state.appendOutput);
  const connection = useFactoryStore((state) => state.connection);
  const [pinned, setPinned] = useState(true);
  const [hydrateError, setHydrateError] = useState<string>();
  const [hydrateRetry, setHydrateRetry] = useState(0);

  // Switching executions starts pinned to the tail (terminal-like).
  useEffect(() => {
    setPinned(true);
    setHydrateError(undefined);
  }, [executionId]);

  // Hydrate by fetching first, subscribing after: live chunks then append
  // after the fetched text instead of interleaving/duplicating. Re-running
  // on reconnect backfills output emitted while disconnected (replayed
  // events at/below the snapshot seq are dropped by the realtime client).
  useEffect(() => {
    if (!executionId) {
      realtime.subscribeExecution(undefined);
      return;
    }
    if (connection !== 'connected') return;
    let cancelled = false;
    void call<{ output: string; truncated?: boolean }>('execution.output', { id: executionId })
      .then((result) => {
        if (cancelled) return;
        setHydrateError(undefined);
        clear(executionId);
        append(executionId, (result.truncated ? '… earlier output omitted …\n' : '') + result.output);
        realtime.subscribeExecution(executionId);
      })
      .catch((failure: Error) => {
        if (!cancelled) setHydrateError(failure.message);
      });
    return () => {
      cancelled = true;
    };
  }, [executionId, connection, clear, append, hydrateRetry]);

  // Follow the tail only while pinned to the bottom; scrolling up to read
  // history unpins instead of being yanked back on every chunk.
  useEffect(() => {
    if (pinned && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [output, pinned]);

  const onScrollOutput = () => {
    const pre = preRef.current;
    if (!pre) return;
    setPinned(pre.scrollHeight - pre.scrollTop - pre.clientHeight < 48);
  };
  const jumpToLive = () => {
    setPinned(true);
    requestAnimationFrame(() => {
      if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
    });
  };

  return (
    <section className="panel output-panel">
      <div className="spread terminal-head">
        <div className="row">
          <h2 style={{ margin: 0, textTransform: 'none' }}>{title}</h2>
          {modelLabel ? <span className="muted small">{modelLabel}</span> : null}
          {elapsedLabel ? <span className="muted small elapsed">{elapsedLabel}</span> : null}
        </div>
        <div className="row terminal-tools">
          {hydrateError ? (
            <span className="row" role="alert">
              <span className="error small">Output failed to load: {hydrateError}</span>
              <button type="button" className="small-btn" onClick={() => setHydrateRetry((value) => value + 1)}>
                Retry
              </button>
            </span>
          ) : null}
          <button
            type="button"
            className="small-btn"
            aria-pressed={wrap}
            title={wrap ? 'Wrapped lines — click for horizontal scroll' : 'Horizontal scroll — click to wrap'}
            onClick={() => setWrap((value) => !value)}
          >
            {wrap ? '↩ wrap' : '↔ scroll'}
          </button>
          {picker ?? <span className="muted small">{executionId ?? 'no execution'}</span>}
        </div>
      </div>
      <pre
        ref={preRef}
        onScroll={onScrollOutput}
        tabIndex={0}
        aria-label="Execution output"
        className={`output${wrap ? '' : ' nowrap'}`}
      >
        {output || (!executionId
          ? 'No execution yet — queue work in the composer; live output streams here.'
          : running ? 'Waiting for output…' : 'No output yet.')}
      </pre>
      {!pinned ? (
        <button type="button" className="small-btn jump-live" onClick={jumpToLive}>
          ↓ live
        </button>
      ) : null}
    </section>
  );
}


type GitStatus = {
  branch: string | null;
  dirty: boolean;
  dirtyFiles: string[];
  head: { shortSha: string | null; subject: string | null; committedAt: string | null };
};

function Composer({
  project,
  jobs,
  planCandidates,
  modelsAvailable,
  quickPrompts,
  quickBlocked,
  quickBusy,
  quickNotice,
  quickError,
  onQuickPrompt,
}: {
  project: Project;
  jobs: MaintenanceJob[];
  planCandidates: string[];
  modelsAvailable: boolean;
  quickPrompts: QuickPrompt[];
  quickBlocked: boolean;
  quickBusy: boolean;
  quickNotice?: { text: string; tone: 'error' | 'info' };
  quickError?: string;
  onQuickPrompt: (quick: QuickPrompt) => void;
}) {
  const action = useAction();
  const systemPaused = useFactoryStore((state) => state.snapshot?.system.paused);
  // Drafts are keyed by project (the composer must never leak across
  // lanes) and persisted locally so a lane switch — including the
  // Alt+1-9 peek — cannot destroy a long pasted prompt.
  const draftKey = `composer:${project.id}`;
  const [draft] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(draftKey) ?? 'null') as {
        mode?: 'plan' | 'job' | 'custom';
        planPath?: string;
        jobId?: string;
        promptText?: string;
        runPlan?: string;
        repeat?: number;
        requireCommit?: boolean;
      } | null;
    } catch {
      return null;
    }
  });
  const [mode, setMode] = useState<'plan' | 'job' | 'custom'>(draft?.mode ?? 'plan');
  const [planPath, setPlanPath] = useState(draft?.planPath ?? (planCandidates[0] ?? 'TODO.md'));
  const [jobId, setJobId] = useState(draft?.jobId ?? '');
  const [promptText, setPromptText] = useState(draft?.promptText ?? '');
  const [runPlan, setRunPlan] = useState(draft?.runPlan ?? '');
  const [repeat, setRepeat] = useState(draft?.repeat ?? 1);
  const [requireCommit, setRequireCommit] = useState(draft?.requireCommit ?? true);
  const [notice, setNotice] = useState('');
  const planTouched = useRef(Boolean(draft?.planPath));
  const promptTouched = useRef(Boolean(draft?.promptText));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({
          mode, planPath, jobId, promptText, runPlan, repeat, requireCommit,
        }));
      } catch { /* storage unavailable: draft just does not persist */ }
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, planPath, jobId, promptText, runPlan, repeat, requireCommit]);

  // planCandidates arrive async (project.inspect); adopt the first real
  // candidate until the operator edits the field themselves.
  useEffect(() => {
    if (!planTouched.current && planCandidates.length > 0
      && !planCandidates.includes(planPath)) {
      setPlanPath(planCandidates[0]!);
    }
  }, [planCandidates, planPath]);

  const selectedJob = jobs.find((job) => job.id === jobId) ?? jobs[0];

  // Entering Prompt-job mode (or jobs arriving) loads the selected job's
  // prompt when the textarea is untouched — the select alone did nothing.
  useEffect(() => {
    if (mode === 'job' && selectedJob && !promptTouched.current) {
      setPromptText(selectedJob.prompt);
    }
  }, [mode, selectedJob]);

  // Global '/' shortcut: switch to Custom and focus the textarea.
  useEffect(() => {
    const onFocus = () => {
      setMode('custom');
      window.setTimeout(() => document.getElementById('composer-prompt')?.focus(), 50);
    };
    window.addEventListener('factory:focus-composer', onFocus);
    return () => window.removeEventListener('factory:focus-composer', onFocus);
  }, []);

  const pickJob = (id: string) => {
    setJobId(id);
    promptTouched.current = false;
    const job = jobs.find((candidate) => candidate.id === id);
    if (job) setPromptText(job.prompt);
  };

  const run = () => {
    // Queueing alone does not start anything on a paused/blocked lane or
    // a paused system: say so in the confirmation instead of letting the
    // queued prompt sit silently. (A finished lane needs no hint:
    // creating a task un-finishes it and the reconciler picks the work
    // up on its own — verified live in pass #6.)
    const startHint = !project.enabled
      ? ' Turn the lane on (⏻) first — a disabled lane cannot run queued work.'
      : project.state === 'blocked'
        ? ' Resolve the open intervention first — a blocked lane cannot run it.'
        : systemPaused && project.state === 'paused'
          ? ' Resume the system and Resume this lane to run it.'
          : systemPaused
            ? ' Resume the system to run it.'
            : project.state === 'paused'
              ? ' Press Resume to run it now.'
              : '';
    if (mode === 'plan') {
      const path = planPath.trim();
      if (!path) return;
      void action.run(() => call('task.create', { projectId: project.id, path }))
        .then((ok) => {
          if (ok) setNotice(`Queued plan ${path} — it runs in queue order.${startHint}`);
        });
      return;
    }
    const prompt = promptText.trim();
    if (!prompt) return;
    const label = mode === 'job' && selectedJob && prompt === selectedJob.prompt
      ? selectedJob.name
      : 'your prompt';
    void action.run(() => call('task.createPrompt', {
      projectId: project.id,
      prompt,
      ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      repeat,
      requireCommit,
      name: label === 'your prompt' ? 'One-off prompt' : label,
    })).then((ok) => {
      if (!ok) return;
      setNotice(`Queued ${label}${repeat > 1 ? ` ×${repeat}` : ''} — runs after whatever is already queued.${startHint}`);
      setPromptText('');
      promptTouched.current = false;
      try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
    });
  };

  return (
    <section
      className="panel form composer composer-bar"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          run();
        }
      }}
    >
      {quickPrompts.length > 0 ? (
        <div className="row quick-prompts">
          <span className="muted small">Quick:</span>
          {quickPrompts.map((quick) => (
            <button
              key={quick.name}
              type="button"
              disabled={quickBusy || !quick.prompt}
              title={quickBlocked
                ? 'Queues at the front; runs after you resolve the open intervention.'
                : `Run “${quick.name}” now — no mode picking, no resume steps.`}
              onClick={() => onQuickPrompt(quick)}
            >
              ▶ {quick.name}
            </button>
          ))}
        </div>
      ) : null}
      {quickError ? <p className="error small">Quick prompts failed to load: {quickError}</p> : null}
      {quickNotice ? (
        quickNotice.tone === 'error'
          ? <p className="error small" role="alert">{quickNotice.text}</p>
          : <p className="small" role="status">{quickNotice.text}</p>
      ) : null}
      <div className="segmented" role="group" aria-label="Prompt source">
        <button type="button" aria-pressed={mode === 'plan'} className={mode === 'plan' ? 'active' : ''} onClick={() => setMode('plan')}>
          ▸ Continue plan
        </button>
        <button type="button" aria-pressed={mode === 'job'} className={mode === 'job' ? 'active' : ''} onClick={() => setMode('job')}>
          ⌘ Prompt job
        </button>
        <button type="button" aria-pressed={mode === 'custom'} className={mode === 'custom' ? 'active' : ''} onClick={() => setMode('custom')}>
          ✎ Custom
        </button>
      </div>

      {mode === 'plan' ? (
        <label>
          Plan file
          <input
            list="composer-plans"
            value={planPath}
            onChange={(event) => {
              planTouched.current = true;
              setPlanPath(event.target.value);
            }}
            id="composer-plan"
            placeholder="TODO.md"
          />
          <datalist id="composer-plans">
            {planCandidates.map((file) => <option key={file} value={file} />)}
          </datalist>
        </label>
      ) : (
        <>
          {mode === 'job' ? (
            <label>
              Saved job (loads its prompt — edit freely before running)
              <select
                value={selectedJob?.id ?? ''}
                onChange={(event) => pickJob(event.target.value)}
              >
                {jobs.length === 0 ? <option value="">No saved jobs for this lane — built-in jobs seed from backend config at registration; use Custom for a one-off</option> : null}
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>{job.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <textarea
            id="composer-prompt"
            aria-label="Prompt"
            rows={3}
            value={promptText}
            onChange={(event) => {
              promptTouched.current = true;
              setPromptText(event.target.value);
            }}
            placeholder={'Paste a prompt, like into a terminal tab.\nUse {{task.plan}} for the plan file in Options.'}
          />
          <details className="composer-options">
            <summary className="small muted">Options — plan file, repeat, require commit</summary>
            <div className="field-grid">
              <label>
                Plan file (optional)
                <input
                  value={runPlan}
                  onChange={(event) => setRunPlan(event.target.value)}
                  placeholder="None"
                />
              </label>
              <label>
                Repeat
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={Number.isNaN(repeat) ? '' : repeat}
                  onChange={(event) => setRepeat(Number(event.target.value))}
                  onBlur={(event) => {
                    const value = Number(event.target.value);
                    if (!Number.isInteger(value) || value < 1) setRepeat(1);
                    else setRepeat(Math.min(20, value));
                  }}
                />
              </label>
              <label className="row" style={{ alignSelf: 'end' }}>
                <input
                  type="checkbox"
                  checked={requireCommit}
                  onChange={(event) => setRequireCommit(event.target.checked)}
                />
                Require commit if files change
              </label>
            </div>
          </details>
        </>
      )}

      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
      {notice && !action.error ? <div className="small" role="status">{notice}</div> : null}
      {!modelsAvailable ? (
        <div className="error small" role="alert">
          No enabled, available model — queued runs will block until one is enabled on the Models page.
        </div>
      ) : null}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={action.busy || (mode === 'plan'
            ? !planPath.trim()
            : !promptText.trim() || Number.isNaN(repeat))}
          onClick={run}
        >
          Queue run{mode !== 'plan' && repeat > 1 ? ` ×${repeat}` : ''} ↓
        </button>
        <span className="muted small">
          {mode === 'plan'
            ? 'Uses the project Work prompt; loops until the plan is complete. ⌘↵ queues.'
            : 'Runs after whatever is already queued in this tab. ⌘↵ queues.'}
        </span>
      </div>
    </section>
  );
}


function QueuePanel({
  project,
  tasks,
  candidates,
  candidatesError,
}: {
  project: Project;
  tasks: Task[];
  candidates: string[];
  candidatesError?: string;
}) {
  const action = useAction();
  const [path, setPath] = useState('');
  const [dragTaskId, setDragTaskId] = useState<string>();
  const [overTaskId, setOverTaskId] = useState<string>();
  const pending = tasks.filter((task) => task.status === 'pending')
    .toSorted((a, b) => a.queuePosition - b.queuePosition);
  const active = tasks.filter((task) => !['pending', 'completed', 'skipped'].includes(task.status));
  const history = tasks.filter((task) => task.status === 'completed')
    .toSorted((a, b) => b.queuePosition - a.queuePosition).slice(0, 5);
  // Backend contracts differ per method: task.reorder wants
  // { projectId, taskId, position }; task.retry/skip/delete read the task
  // id from `id` (see ws/methods.ts). Passing { id: project.id, taskId }
  // here silently broke ↑↓/Retry/Skip/Remove before.
  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, params));
  };
  // Two-step confirm for Skip/Remove (one-click misclicks on mobile used
  // to destroy queued work irreversibly), plus focus restore to the queue
  // container after a row disappears under the keyboard user.
  const [armedId, setArmedId] = useState<string>();
  const queueRef = useRef<HTMLDivElement>(null);
  const confirmed = (kind: 'skip' | 'delete', task: Task) => {
    const key = `${kind}:${task.id}`;
    if (armedId !== key) {
      setArmedId(key);
      return;
    }
    setArmedId(undefined);
    void action.run(() => call(
      kind === 'skip' ? 'task.skip' : 'task.delete',
      { id: task.id },
    )).then((ok) => {
      if (ok) queueRef.current?.focus({ preventScroll: true });
    });
  };
  const reorder = (taskId: string, position: number) => {
    control('task.reorder', { projectId: project.id, taskId, position });
  };
  const add = (value: string) => {
    void action.run(() => call('task.create', { projectId: project.id, path: value }))
      .then((ok) => {
        if (ok) setPath('');
      });
  };
  const addAll = () => {
    void action.run(() => call('task.createMany', { projectId: project.id, paths: candidates }));
  };

  const dropTask = (target: Task, index: number) => {
    if (!dragTaskId || dragTaskId === target.id || index < 0) return;
    // Backend position is the index in the pending list without the dragged
    // task; dropping onto a row takes that row's position (see reorderTasks).
    reorder(dragTaskId, index);
  };
  const clearDrag = () => { setDragTaskId(undefined); setOverTaskId(undefined); };

  const row = (task: Task, index: number) => (
    <tr
      key={task.id}
      className={[
        task.status === 'pending' && dragTaskId === task.id ? 'queue-dragging' : '',
        task.status === 'pending' && overTaskId === task.id && dragTaskId !== task.id ? 'queue-drag-over' : '',
      ].filter(Boolean).join(' ') || undefined}
      onDragOver={task.status === 'pending' && dragTaskId && dragTaskId !== task.id ? (event) => {
        event.preventDefault();
        setOverTaskId(task.id);
      } : undefined}
      onDrop={task.status === 'pending' ? (event) => {
        event.preventDefault();
        dropTask(task, index);
        clearDrag();
      } : undefined}
    >
      <td className="small muted">
        {task.status === 'pending' ? (
          <span
            className="queue-grip"
            draggable={!action.busy}
            title="Drag to reorder"
            aria-hidden="true"
            onDragStart={(event) => {
              setDragTaskId(task.id);
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', task.id);
            }}
            onDragEnd={clearDrag}
          >
            ⋮⋮
          </span>
        ) : null}
        {index >= 0 ? index + 1 : '—'}
      </td>
      <td>
        {taskLabel(task)}
        {task.kind === 'maintenance' && task.path !== taskLabel(task) ? (
          <span className="small muted"> · {task.path}</span>
        ) : null}
        <span className="small muted"> · {task.kind === 'todo' ? 'plan' : 'prompt'}</span>
      </td>
      <td><Badge value={task.status} /></td>
      <td className="small muted">{task.continuationCount + task.failureCount} tries</td>
      <td className="small muted">{task.meta.lastProgress ?? '—'}</td>
      <td>
        <div className="row queue-actions">
          {task.status === 'pending' ? (
            <>
              <button disabled={action.busy || index <= 0} title="Move up" aria-label={`Move ${taskLabel(task)} up`} onClick={() => reorder(task.id, index - 1)}>↑</button>
              <button disabled={action.busy || index < 0 || index >= pending.length - 1} title="Move down" aria-label={`Move ${taskLabel(task)} down`} onClick={() => reorder(task.id, index + 1)}>↓</button>
            </>
          ) : null}
          {['blocked', 'failed', 'skipped'].includes(task.status) ? (
            <button disabled={action.busy} onClick={() => control('task.retry', { id: task.id })}>Retry</button>
          ) : null}
          {/* Skip/Remove are refused while an execution is in flight (the
              backend 409s); offering them on the running row only misled. */}
          {['pending', 'blocked', 'failed', 'paused'].includes(task.status) ? (
            <button
              disabled={action.busy}
              className={armedId === `skip:${task.id}` ? 'danger' : undefined}
              title="Skip this task (does not stop a running execution)"
              onClick={() => confirmed('skip', task)}
            >
              {armedId === `skip:${task.id}` ? 'Confirm skip' : 'Skip'}
            </button>
          ) : null}
          {!['active', 'checking', 'reviewing', 'verifying'].includes(task.status) && !task.currentExecutionId ? (
            <button
              disabled={action.busy}
              className={armedId === `delete:${task.id}` ? 'danger' : undefined}
              onClick={() => confirmed('delete', task)}
            >
              {armedId === `delete:${task.id}` ? 'Confirm remove' : 'Remove'}
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );

  return (
    <div ref={queueRef} tabIndex={-1}>
      {candidatesError ? (
        <p className="error small" role="alert">
          Plan detection failed ({candidatesError}) — type a plan path manually below.
        </p>
      ) : null}
      <form
        className="queue-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) add(path.trim());
        }}
      >
        <input
          list="queue-plans"
          aria-label="Plan file to add"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          placeholder="Add a plan file, e.g. TODO.md"
        />
        <datalist id="queue-plans">
          {candidates.map((file) => <option key={file} value={file} />)}
        </datalist>
        <button disabled={action.busy || !path.trim()}>Add plan</button>
        {candidates.length > 0 ? (
          <button
            type="button"
            disabled={action.busy}
            title={`Queue every detected plan not already queued: ${candidates.join(', ')}`}
            onClick={addAll}
          >
            Add all {candidates.length}
          </button>
        ) : null}
      </form>
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
      {pending.length > 1 ? (
        <div className="muted small queue-hint">Drag ⋮⋮ to reorder, or use ↑ ↓.</div>
      ) : null}
      {pending.length === 0 && active.length === 0 ? (
        <div className="empty">Queue is empty — paste a prompt in the composer above, add a plan file, or press ▶ Summarize status.</div>
      ) : (
        <table>
          <thead><tr><th>#</th><th>Work</th><th>Status</th><th>Attempts</th><th>Progress</th><th /></tr></thead>
          <tbody>
            {active.map((task) => row(task, -1))}
            {pending.map((task, index) => row(task, index))}
          </tbody>
        </table>
      )}
      {history.length > 0 ? (
        <details>
          <summary className="small muted">Recently completed</summary>
          <table>
            <tbody>{history.map((task) => row(task, -1))}</tbody>
          </table>
        </details>
      ) : null}
    </div>
  );
}


type LanePanelId = 'terminal' | 'composer' | 'queue' | 'secondary' | 'tabdetails' | 'settings';

const LANE_PANEL_IDS: LanePanelId[] = ['terminal', 'composer', 'queue', 'secondary', 'tabdetails', 'settings'];

const LANE_PANEL_LABELS: Record<LanePanelId, string> = {
  terminal: 'Terminal',
  composer: 'Composer',
  queue: 'Queue',
  secondary: 'Commits & Verification',
  tabdetails: 'Tab details',
  settings: 'Workflow settings',
};

function loadLaneOrder(): LanePanelId[] {
  try {
    const raw = localStorage.getItem('factory-lane-order');
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter((id): id is LanePanelId => LANE_PANEL_IDS.includes(id as LanePanelId));
        return [...valid, ...LANE_PANEL_IDS.filter((id) => !valid.includes(id))];
      }
    }
  } catch { /* storage unavailable (private mode) — use default order */ }
  return [...LANE_PANEL_IDS];
}

export function ProjectPage({ projectId, initialExecutionId }: { projectId: string; initialExecutionId?: string }) {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const action = useAction();
  // Stop gets its own busy flag: a slow quick-prompt/queue action must
  // never disable the one button that halts a runaway agent.
  const stopAction = useAction();
  const [quickNotice, setQuickNotice] = useState<{ text: string; tone: 'error' | 'info' }>();
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | undefined>(initialExecutionId);
  const [panelOrder, setPanelOrder] = useState<LanePanelId[]>(loadLaneOrder);
  const [layoutMode, setLayoutMode] = useState(false);
  const [dragPanel, setDragPanel] = useState<LanePanelId>();
  useEffect(() => {
    try { localStorage.setItem('factory-lane-order', JSON.stringify(panelOrder)); } catch { /* ignore */ }
  }, [panelOrder]);
  const movePanel = (id: LanePanelId, dir: -1 | 1) => {
    setPanelOrder((current) => {
      const next = [...current];
      const from = next.indexOf(id);
      const to = from + dir;
      if (from < 0 || to < 0 || to >= next.length) return current;
      [next[from], next[to]] = [next[to]!, next[from]!];
      return next;
    });
  };
  const dropPanel = (target: LanePanelId) => {
    if (!dragPanel || dragPanel === target) return;
    setPanelOrder((current) => {
      const next = current.filter((id) => id !== dragPanel);
      next.splice(next.indexOf(target), 0, dragPanel);
      return next;
    });
    setDragPanel(undefined);
  };
  const project = snapshot?.projects.find((candidate) => candidate.id === projectId);
  const tasks = useMemo(
    () => (snapshot?.tasksByProject[projectId] ?? [])
      .toSorted((left, right) => left.queuePosition - right.queuePosition),
    [snapshot, projectId],
  );
  const snapshotExecutions = (snapshot?.executions ?? [])
    .filter((execution) => execution.projectId === projectId);
  // The snapshot carries only the newest 100 executions across ALL lanes;
  // on a busy night another lane's runs push this lane's history out of
  // the picker. Fetch this project's own history (bounded server-side)
  // and merge, snapshot rows winning on freshness.
  const history = useRequest<Execution[]>('execution.list', {
    projectId,
    limit: 100,
    refreshKey: snapshotExecutions.length,
  });
  const executions = useMemo(() => {
    const byId = new Map<string, Execution>();
    for (const execution of history.data ?? []) byId.set(execution.id, execution);
    for (const execution of snapshotExecutions) byId.set(execution.id, execution);
    return [...byId.values()]
      // startedAt arrives as a JSON string over the socket, not a Date:
      // normalize through `new Date` (crashes the lane on the 2nd run).
      .sort((a, b) => (new Date(b.startedAt ?? 0).getTime() || 0) - (new Date(a.startedAt ?? 0).getTime() || 0));
  }, [history.data, snapshotExecutions]);
  const runningExecution = executions.find((execution) => (
    execution.status === 'running' || execution.status === 'starting'
  ));
  const waitingForSlot = project?.state === 'preparing'
    && !runningExecution
    && snapshot !== undefined
    && hasCapacityWait(snapshot);
  const runningExecutionId = runningExecution?.id;
  // A newly running execution beats a previously viewed one; a manual
  // pick made while it runs still sticks until the next run starts. The
  // execution running at mount does not count as "newly" — otherwise an
  // Activity deep link (?execution=) to an older execution would be
  // overridden by whatever happens to be running when the lane opens.
  const prevRunningRef = useRef(runningExecutionId);
  useEffect(() => {
    const previous = prevRunningRef.current;
    prevRunningRef.current = runningExecutionId;
    if (runningExecutionId && runningExecutionId !== previous) {
      setSelectedExecutionId(runningExecutionId);
    }
  }, [runningExecutionId]);
  // In-place navigation (already on the lane when a deep link changes).
  useEffect(() => {
    if (initialExecutionId) setSelectedExecutionId(initialExecutionId);
  }, [initialExecutionId]);
  const currentExecution = runningExecution
    ?? executions.find((execution) => execution.id === project?.currentExecutionId)
    ?? executions[0];
  // Deep links can name an execution older than the snapshot's recent-100:
  // fetch it directly instead of silently landing on a different run.
  const linkedExecution = useRequest<Execution>(
    'execution.get',
    { id: initialExecutionId ?? '' },
    Boolean(initialExecutionId)
      && !executions.some((execution) => execution.id === initialExecutionId),
  );
  const fetchedLinked = linkedExecution.data?.id === initialExecutionId
    ? linkedExecution.data
    : undefined;
  const pickerExecutions = fetchedLinked && !executions.some((candidate) => candidate.id === fetchedLinked.id)
    ? [fetchedLinked, ...executions]
    : executions;
  const selectedExecution = executions.find((execution) => execution.id === selectedExecutionId)
    ?? fetchedLinked
    ?? currentExecution;
  const jobs = (snapshot?.maintenanceJobs ?? []).filter((job) => job.projectId === projectId);
  const verification = snapshot?.latestVerificationByProject[projectId];
  const git = useRequest<GitStatus>('project.git', {
    id: projectId,
    refreshKey: `${project?.state ?? ''}:${executions.length}`,
  });
  const commits = useRequest<string[]>('project.commits', {
    id: projectId,
    head: git.data?.head.shortSha ?? '',
  }, Boolean(git.data?.head.shortSha));
  const inspect = useRequest<{ todoFiles: string[] }>('project.inspect', { id: projectId });
  const quickPrompts = useRequest<QuickPrompt[]>('prompt.quickList', {});
  const control = (method: string, params: Record<string, unknown> = {}) => {
    void action.run(() => call(method, { id: project!.id, ...params }));
  };

  if (!snapshot) return <div className="empty">Connecting…</div>;
  if (!project) return <div className="empty">Project not found.</div>;

  const done = tasks.filter((task) => task.status === 'completed').length;
  const currentTask = tasks.find((task) => task.id === project.currentTaskId);
  const selectedTask = tasks.find((task) => task.id === selectedExecution?.taskId);
  const currentModel = snapshot.models.find(
    (model) => model.id === selectedExecution?.modelId,
  );
  const projectInterventions = snapshot.interventions.filter(
    (intervention) => intervention.projectId === projectId,
  );
  const blocked = project.state === 'blocked' || projectInterventions.length > 0;
  const planCandidates = (inspect.data?.todoFiles ?? []).filter(
    (file) => !tasks.some((task) => task.path === file && task.status === 'pending'),
  );
  const pendingTasks = tasks.filter((task) => task.status === 'pending')
    .toSorted((a, b) => a.queuePosition - b.queuePosition);
  const nextTask = pendingTasks[0];
  const quickList = quickPrompts.data ?? [{ name: 'Summarize status', prompt: '', requireCommit: false }];
  const runQuickPrompt = (quick: QuickPrompt) => {
    if (!quick.prompt) return;
    setSelectedExecutionId(undefined);
    setQuickNotice(undefined);
    // Run-now semantics (P1-1 decision): a quick prompt deliberately
    // resumes a paused system and starts the lane — unlike the composer
    // queue path, which only hints. The notice must say so when it
    // resumed the system, and name the real remedy per failure branch.
    const wasSystemPaused = snapshot.system.paused;
    void action.run(async () => {
      await call('task.createPrompt', {
        projectId: project.id,
        prompt: quick.prompt,
        name: quick.name,
        requireCommit: quick.requireCommit,
        front: true,
      });
      let resumedSystem = false;
      try {
        await call('system.resume');
        resumedSystem = wasSystemPaused;
        await call('project.start', { id: project.id });
        if (!project.enabled) {
          setQuickNotice({
            tone: 'error',
            text: `“${quick.name}” is queued at the front — but this lane is off (⏻), `
              + 'so it will not run until you turn the lane on and press Start.'
              + (resumedSystem ? ' System resumed.' : ''),
          });
        } else if (resumedSystem) {
          setQuickNotice({
            tone: 'info',
            text: `“${quick.name}” is queued at the front — system resumed to run it now.`,
          });
        }
      } catch (failure) {
        // The prompt IS queued (front of queue); only the start failed.
        // Say so instead of inviting a duplicate re-click.
        const message = failure instanceof Error ? failure.message : String(failure);
        const resumedNote = resumedSystem ? ' The system was resumed.' : '';
        setQuickNotice({
          tone: 'error',
          text: blocked
            ? `“${quick.name}” is queued at the front, but this lane is blocked: ${message} `
              + `Resolve the open intervention and it will run — do not click the quick prompt again.${resumedNote}`
            : `“${quick.name}” is queued at the front, but starting it failed: ${message} `
              + `Fix the cause, then press Start — do not click the quick prompt again.${resumedNote}`,
        });
      }
    });
  };
  const executionPicker = pickerExecutions.length > 0 ? (
    <>
    <select
      className="execution-picker"
      aria-label="Viewing execution"
      title="Viewing execution"
      value={selectedExecution?.id ?? ''}
      onChange={(event) => {
        setSelectedExecutionId(event.target.value);
        // Keep the viewed execution in the URL (refresh/share/deep-link
        // safe) without firing hashchange — replaceState is silent.
        const next = event.target.value
          ? `#/projects/${projectId}?execution=${encodeURIComponent(event.target.value)}`
          : `#/projects/${projectId}`;
        window.history.replaceState({}, '', next);
      }}
    >
      {pickerExecutions.map((execution) => {
        const task = tasks.find((candidate) => candidate.id === execution.taskId);
        return (
          <option key={execution.id} value={execution.id}>
            {formatTime(execution.startedAt)} · {task ? taskLabel(task) : execution.template} · {execution.status === 'completed' ? 'done' : execution.status}
          </option>
        );
      })}
    </select>
    {history.error ? (
      <span className="error small" role="alert">Execution history failed to load: {history.error}</span>
    ) : null}
    {linkedExecution.error && initialExecutionId ? (
      <span className="error small" role="alert">
        Linked execution could not be loaded ({linkedExecution.error}) — showing the current run instead.
      </span>
    ) : null}
    </>
  ) : undefined;

  const lanePanels: Record<LanePanelId, ReactNode> = {
    terminal: (
      <OutputPanel
        running={selectedExecution?.status === 'running' || selectedExecution?.status === 'starting'}
        startedAt={selectedExecution?.startedAt}
        durationMs={selectedExecution?.durationMs}
        executionId={selectedExecution?.id}
        title={selectedTask ? taskLabel(selectedTask) : 'Terminal'}
        modelLabel={currentModel?.identifier}
        picker={executionPicker}
      />
    ),
    composer: (
      <Composer
        key={project.id}
        project={project}
        jobs={jobs}
        planCandidates={planCandidates}
        modelsAvailable={snapshot.models.some((model) => (
          model.enabled && !['unavailable', 'cooldown'].includes(model.availability)
        ))}
        quickPrompts={quickList}
        quickBlocked={blocked}
        quickBusy={action.busy}
        quickNotice={quickNotice}
        quickError={quickPrompts.error}
        onQuickPrompt={runQuickPrompt}
      />
    ),
    queue: (
      <details className="panel lane-details">
        <summary>
          <span>
            {nextTask
              ? <>Up next: <strong>{taskLabel(nextTask)}</strong> · {pendingTasks.length} queued · {done} done</>
              : <>Up next: nothing queued · {done} done</>}
          </span>
          <span className="muted small">expand</span>
        </summary>
        <QueuePanel key={project.id} project={project} tasks={tasks} candidates={planCandidates} candidatesError={inspect.error} />
      </details>
    ),
    secondary: (
      <div className="split">
        <details className="panel lane-details">
          <summary>
            <span>
              ⎇ Commits{git.data?.head.subject ? `: ${git.data.head.subject}` : ''}
            </span>
          </summary>
          {commits.error ? <div className="error small" role="alert">{commits.error}</div> : null}
          {(() => {
            const runCommits = selectedExecution?.meta.commits ?? selectedTask?.meta.commits;
            if (runCommits?.length) {
              return (
                <div className="row small">
                  <span className="muted">From this run:</span>
                  {runCommits.map((sha) => <code key={sha}>{sha.slice(0, 7)}</code>)}
                </div>
              );
            }
            return selectedExecution && selectedExecution.status === 'completed'
              ? <div className="muted small">This run made no commit (clean/no-change, or recorded before per-run tracking).</div>
              : null;
          })()}
          {commits.loading && !commits.data?.length
            ? <div className="empty">Loading commits…</div>
            : commits.data?.length ? (
            <table>
              <thead><tr><th>Commit</th><th>Subject</th></tr></thead>
              <tbody>
                {commits.data.map((line, index) => {
                  const split = line.indexOf(' ');
                  return (
                    <tr key={`${line}-${index}`}>
                      <td><code>{split > 0 ? line.slice(0, split) : '—'}</code></td>
                      <td>{split > 0 ? line.slice(split + 1) : line}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : <div className="empty">No commits.</div>}
        </details>
        <details className="panel lane-details">
          <summary>
            <span className="row">
              ✓ Verification
              {verification ? (
                <>
                  <span className={`badge ${statusTone(verification.status)}`}>{verification.status}</span>
                  <span className="muted small">{formatTime(verification.endedAt ?? verification.startedAt)}</span>
                </>
              ) : <span className="muted small">no run yet</span>}
            </span>
            <button
              disabled={action.busy || verification?.status === 'running'}
              title={verification?.status === 'running'
                ? 'Verification is already running'
                : 'Force a fresh verification run now'}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                control('project.verification.run', { force: true });
              }}
            >
              Run now
            </button>
          </summary>
          {verification ? (
            <div className="stack">
              <div className="row">
                <Badge value={verification.status} />
                <span className="muted small">
                  {verification.trigger} · {formatTime(verification.endedAt ?? verification.startedAt)}
                </span>
                {selectedExecution && verification.taskId === selectedExecution.taskId
                  ? <span className="muted small">for the viewed task</span>
                  : <span className="muted small">latest for this project (may not match the viewed run)</span>}
              </div>
              {verification.summary?.suites.length ? (
                <table>
                  <thead><tr><th>Suite</th><th>Status</th><th>Passed</th><th>Failed</th><th>Skipped</th><th>Time</th></tr></thead>
                  <tbody>
                    {verification.summary.suites.map((suite) => (
                      <tr key={suite.name}>
                        <td>{suite.name}</td>
                        <td><Badge value={suite.status ?? (suite.failed > 0 ? 'failed' : 'passed')} /></td>
                        <td>{suite.passed}</td>
                        <td>{suite.failed}</td>
                        <td>{suite.skipped}</td>
                        <td>{Math.round(suite.durationMs / 1000)}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="muted small">{verification.summary?.note ?? 'No suites detected.'}</div>
              )}
            </div>
          ) : <div className="empty">No verification has run.</div>}
        </details>
      </div>
    ),
    tabdetails: (
      <details className="panel lane-details">
        <summary>▤ Tab details</summary>
        <div className="kv"><span>Progress</span><span>{done}/{tasks.length} tasks done</span></div>
        <div className="kv"><span>Now</span><span>{currentTask ? taskLabel(currentTask) : '—'}</span></div>
        <div className="kv"><span>Model</span><span>{currentModel?.identifier ?? '—'}</span></div>
        {selectedExecution?.opencodeSessionId ? (
          <div className="kv"><span>OpenCode session</span><span title="Continue this exact session in a terminal tab">{selectedExecution.opencodeSessionId}</span></div>
        ) : null}
        <div className="kv">
          <span>Branch</span>
          <span title={git.data?.dirtyFiles.join('\n') || undefined}>{git.data ? `${git.data.branch ?? '(detached)'} · ${git.data.dirty ? `${git.data.dirtyFiles.length} dirty files` : 'clean'}` : '—'}</span>
        </div>
        {git.error ? <div className="kv"><span>Git status error</span><span className="error">{git.error}</span></div> : null}
        <div className="kv">
          <span>Last commit</span>
          <span>{git.data?.head.shortSha ? `${git.data.head.shortSha} ${git.data.head.subject ?? ''}` : '—'}</span>
        </div>
        <div className="kv">
          <span>Tests</span>
          <span>{verification ? `${verification.status} · ${formatTime(verification.endedAt ?? verification.startedAt)}` : 'no run yet'}</span>
        </div>
        {project.lastError ? <div className="kv"><span>Last error</span><span className="error">{project.lastError}</span></div> : null}
        <div className="kv"><span>Language</span><span>{project.language ?? 'unknown'} · {project.packageManager ?? 'no pkg mgr'}</span></div>
        <div className="kv"><span>Repository</span><span title={project.repoPath}>{project.repoPath}</span></div>
        <div className="kv"><span>Created</span><span>{formatTime(project.createdAt)}</span></div>
        <div className="kv"><span>Updated</span><span>{formatTime(project.updatedAt)}</span></div>
      </details>
    ),
    settings: (
      <details className="settings-details">
        <summary>⚙ Workflow settings — prompts, stages, limits</summary>
        <Settings project={project} />
      </details>
    ),
  };

  const renderPanel = (id: LanePanelId, node: ReactNode) => (
    <div
      key={id}
      className={`dock-panel${layoutMode ? ' dock-editing' : ''}`}
      data-panel={id}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); dropPanel(id); }}
    >
      {layoutMode ? (
        <div className="dock-bar">
          <span
            className="dock-grip"
            draggable
            title="Drag to reorder"
            aria-label={`Drag ${LANE_PANEL_LABELS[id]}`}
            onDragStart={(event) => { setDragPanel(id); event.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => setDragPanel(undefined)}
          >
            ⤢
          </span>
          <span>{LANE_PANEL_LABELS[id]}</span>
          <button type="button" aria-label={`Move ${LANE_PANEL_LABELS[id]} up`} disabled={panelOrder[0] === id} onClick={() => movePanel(id, -1)}>↑</button>
          <button type="button" aria-label={`Move ${LANE_PANEL_LABELS[id]} down`} disabled={panelOrder[panelOrder.length - 1] === id} onClick={() => movePanel(id, 1)}>↓</button>
        </div>
      ) : null}
      {node}
    </div>
  );

  return (
    <div className="stack lane">
      <header className="lane-head">
        <div className="row lane-head-main">
          <span className="crumbs"><a href="#/">Overview</a> /</span>
          <h1>{project.name}</h1>
          <Badge value={project.state} />
          {git.data?.branch ? <span className="badge">{git.data.branch}</span> : null}
          {git.data ? (
            <span className={`badge ${statusTone(git.data.dirty ? 'error' : 'passed')}`}>
              {git.data.dirty ? `${git.data.dirtyFiles.length} dirty` : 'clean'}
            </span>
          ) : null}
          {verification ? (
            <span className={`badge ${statusTone(verification.status)}`}>
              tests {verification.status}
            </span>
          ) : null}
        </div>
        <div className="row lane-controls">
          <button
            type="button"
            aria-pressed={layoutMode}
            title="Customize panel layout on this device"
            onClick={() => setLayoutMode((value) => !value)}
          >
            ⛶ Layout
          </button>
          {['idle', 'finished', 'error'].includes(project.state) ? (
            <button disabled={action.busy} title="Start the lane (also resumes a paused or finished lane)" onClick={() => control('project.start')}>▷ Start</button>
          ) : null}
          <button
            aria-pressed={project.enabled}
            title={project.enabled
              ? 'Disable this lane (master switch): stops its current run and parks it until re-enabled'
              : 'Enable this lane (master switch): allows runs again once the lane is resumed/started'}
            onClick={() => control('project.setEnabled', { enabled: !project.enabled })}
          >
            {project.enabled ? '⏻ Lane on' : '⏻ Lane off'}
          </button>
          {project.state === 'paused' ? (
            <button disabled={action.busy} title="Resume this lane" onClick={() => control('project.resume')}>▶ Resume</button>
          ) : ['idle', 'finished', 'blocked', 'error'].includes(project.state) ? null : (
            /* One halting button: Pause and Stop were the same backend
               call (stopProjectExecution delegates to pauseProject).
               It keeps the independent stopAction busy flag so a slow
               queue action can never disable the halt button. */
            <button disabled={stopAction.busy} title="Pause this lane (stops the current execution; Resume continues the same task)" onClick={() => void stopAction.run(() => call('project.pause', { id: project.id }))}>⏸ Pause</button>
          )}
        </div>
        {blocked ? (
          <p className="muted small lane-blocked-note">
            Lane is blocked — quick prompts queue at the front and run once the intervention above is resolved.
          </p>
        ) : null}
        {waitingForSlot ? (
          <p className="muted small lane-slot-note">
            Waiting for a provider slot — retries automatically when one frees. Raise Slots in Models to run same-provider lanes in parallel.
          </p>
        ) : null}
        {stopAction.error ? <p className="error small" role="alert">Pause failed: {stopAction.error}</p> : null}
      </header>
      {snapshot.system.paused ? (
        <div className="panel row paused-banner" role="status">
          <span>System paused — queued work will not run until resumed.</span>
          <button
            type="button"
            disabled={action.busy}
            onClick={() => void action.run(() => call('system.resume'))}
          >
            Resume system
          </button>
        </div>
      ) : null}
      {selectedExecution && ['failed', 'crashed'].includes(selectedExecution.status) ? (
        <div className="panel row execution-failed-banner" role="alert">
          <span className="error small">
            Execution {selectedExecution.status}{selectedExecution.error ? `: ${selectedExecution.error}` : ''}
          </span>
          {selectedTask && !['active', 'checking', 'reviewing', 'verifying'].includes(selectedTask.status) ? (
            <button
              type="button"
              disabled={action.busy}
              onClick={() => control('task.retry', { id: selectedTask.id })}
            >
              Retry task
            </button>
          ) : null}
        </div>
      ) : null}
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
      <Interventions items={projectInterventions} />

      {layoutMode ? (
        <div className="panel dock-hint row">
          <span className="muted small">⤢ Drag panels by their grip, or use ↑ ↓ — order is saved on this device.</span>
          <button type="button" onClick={() => setPanelOrder([...LANE_PANEL_IDS])}>Reset layout</button>
          <button type="button" className="primary" onClick={() => setLayoutMode(false)}>Done</button>
        </div>
      ) : null}
      {panelOrder.map((id) => renderPanel(id, lanePanels[id]))}
    </div>
  );
}
