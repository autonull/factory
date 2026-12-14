import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  BackupInfo, EventRecord, Intervention, MaintenanceJob, Model, Project,
  Provider, Snapshot, Task,
} from '@factory/shared';
import { call, realtime } from './realtime';
import { useFactoryStore } from './store';

function formatTime(value: Date | string | null | undefined) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

function formatDurationMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function statusTone(value: string) {
  if (['completed', 'finished', 'healthy', 'available', 'passed', 'connected'].includes(value)) {
    return 'ok';
  }
  if (['blocked', 'failed', 'crashed', 'error', 'down', 'unavailable', 'disconnected'].includes(value)) {
    return 'bad';
  }
  return 'warn';
}

const BADGE_ICONS: Record<string, string> = {
  completed: '✓', finished: '✓', passed: '✓', healthy: '●', available: '●',
  running: '▶', active: '▶', blocked: '⚠', failed: '✗', error: '✗', crashed: '✗',
  paused: '⏸', idle: '○', pending: '…', disconnected: '✗', unavailable: '⚠', down: '⚠',
};

function Badge({ value }: { value: string }) {
  const icon = BADGE_ICONS[value];
  return <span className={`badge ${statusTone(value)}`}>{icon ? `${icon} ${value}` : value}</span>;
}

const CYCLING_STATES = ['selecting', 'preparing', 'executing', 'checking', 'reviewing', 'verifying', 'committing'];

function stateDot(state: string): string {
  if (CYCLING_STATES.includes(state)) return 'connected';
  if (state === 'blocked' || state === 'error') return 'disconnected';
  if (state === 'paused') return 'connecting';
  return 'idle';
}

function taskLabel(task: Task): string {
  return task.kind === 'maintenance'
    ? (task.meta.promptJobName ?? task.path)
    : task.path;
}

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.replace(/^#/, '') || '/';
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    let ok = false;
    try {
      await action();
      await realtime.refresh();
      ok = true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
    return ok;
  };

  return { run, busy, error };
}

function useRequest<T>(method: string, params: unknown, enabled = true) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void call<T>(method, params)
      .then((value) => {
        if (live) setData(value);
      })
      .catch((failure: Error) => {
        if (live) setError(failure.message);
      });
    return () => {
      live = false;
    };
  }, [method, JSON.stringify(params), enabled]);

  return { data, error };
}

function Shell({
  snapshot,
  connection,
  route,
  children,
}: {
  snapshot?: Snapshot;
  connection: string;
  route: string;
  children: ReactNode;
}) {
  const system = useAction();
  const error = useFactoryStore((state) => state.error);
  const paused = snapshot?.system.paused;
  const projects = snapshot?.projects.length ?? 0;
  const active = snapshot?.executions.filter((execution) => (
    ['starting', 'running'].includes(execution.status)
  )).length ?? 0;

  return (
    <div className="layout">
      <aside className="sidebar">
        <nav className="side-nav">
          <a href="#/" className={route === '/' ? 'active' : ''}>⌂ Overview</a>
          <a href="#/prompts" className={route === '/prompts' ? 'active' : ''}>⌘ Prompts</a>
          <a href="#/activity" className={route === '/activity' ? 'active' : ''}>≋ Activity</a>
          <a href="#/models" className={route === '/models' ? 'active' : ''}>⬢ Models</a>
          {snapshot?.projects.map((project) => {
            const dot = stateDot(project.state);
            return (
              <a
                key={project.id}
                href={`#/projects/${project.id}`}
                className={route === `/projects/${project.id}` ? 'active child' : 'child'}
                title={`${project.name} — ${project.state}`}
              >
                <span className={`dot ${dot}`} /> {project.name}
              </a>
            );
          })}
        </nav>
        <div className="side-foot">
          <div className="side-stat"><span>{projects}</span> {projects === 1 ? 'project' : 'projects'}</div>
          <div className="side-stat"><span>{active}</span> running</div>
          <div className="side-stat legend" aria-label="Lane state legend">
            <span><i className="dot connected" /> run</span>
            <span><i className="dot connecting" /> paused</span>
            <span><i className="dot idle" /> idle</span>
            <span><i className="dot disconnected" /> blocked</span>
          </div>
          <button
            className="wide"
            disabled={system.busy || !snapshot}
            onClick={() => void system.run(() => call(
              paused ? 'system.resume' : 'system.pause',
            ))}
          >
            {paused ? 'Resume system' : 'Pause system'}
          </button>
          <div className="connection">
            <span className={`dot ${connection}`} />
            {connection}
          </div>
          {system.error ? <div className="error small">{system.error}</div> : null}
        </div>
      </aside>
      <main className="content">
        {error ? <div className="banner error">{error}</div> : null}
        {children}
      </main>
    </div>
  );
}

function Stats({ snapshot }: { snapshot: Snapshot }) {
  const tasks = Object.values(snapshot.tasksByProject).flat();
  const pending = tasks.filter((task) => task.status === 'pending').length;
  const active = snapshot.executions.filter((execution) => (
    ['starting', 'running'].includes(execution.status)
  )).length;

  return (
    <div className="stats">
      <div className="stat"><span>{snapshot.projects.length}</span> projects</div>
      <div className="stat"><span>{pending}</span> queued</div>
      <div className="stat"><span>{active}</span> running</div>
      <div className="stat"><span>{snapshot.interventions.length}</span> interventions</div>
    </div>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="progress" title={`${done}/${total}`}>
      <div style={{ width: `${percent}%` }} />
    </div>
  );
}

function ProjectRows({ snapshot }: { snapshot: Snapshot }) {
  if (snapshot.projects.length === 0) {
    return <div className="empty">No projects registered yet.</div>;
  }
  return (
    <div className="lane-cards">
      {snapshot.projects.map((project) => {
        const tasks = snapshot.tasksByProject[project.id] ?? [];
        const done = tasks.filter((task) => task.status === 'completed').length;
        const queued = tasks.filter((task) => task.status === 'pending').length;
        const currentTask = tasks.find((task) => task.id === project.currentTaskId);
        const currentExecution = snapshot.executions.find(
          (execution) => execution.id === project.currentExecutionId,
        );
        const currentModel = snapshot.models.find(
          (model) => model.id === currentExecution?.modelId,
        );
        const nextTask = tasks
          .filter((task) => task.status === 'pending')
          .toSorted((a, b) => a.queuePosition - b.queuePosition)[0];
        const verification = snapshot.latestVerificationByProject[project.id];
        return (
          <a className="panel lane-card" key={project.id} href={`#/projects/${project.id}`}>
            <div className="spread">
              <h3>
                <span className={`dot ${stateDot(project.state)}`} />{' '}
                {project.name}
              </h3>
              <Badge value={project.state} />
            </div>
            <p className="small muted lane-card-line">
              {currentTask
                ? `${taskLabel(currentTask)}${currentModel ? ` · ${currentModel.identifier}` : currentExecution ? ` · ${currentExecution.template}` : ''}`
                : 'nothing running'}
            </p>
            <p className="small muted lane-card-line">
              {nextTask ? `next: ${taskLabel(nextTask)}` : 'queue empty'}
              {verification ? <> · tests <Badge value={verification.status} /></> : null}
            </p>
            <div className="row spread small muted">
              <span>{done}/{tasks.length} done · {queued} queued</span>
              <span>{formatTime(project.updatedAt)}</span>
            </div>
            <Progress done={done} total={tasks.length} />
          </a>
        );
      })}
    </div>
  );
}


function Interventions({
  items,
  title = 'Interventions',
}: {
  items: Intervention[];
  title?: string;
}) {
  const action = useAction();
  if (items.length === 0) return null;
  return (
    <section className="panel">
      <h2>{title}</h2>
      <table>
        <thead><tr><th>Reason</th><th>Task</th><th>Created</th><th /></tr></thead>
        <tbody>
          {items.map((intervention) => (
            <tr key={intervention.id}>
              <td><Badge value={intervention.reason} /></td>
              <td className="small muted">{intervention.taskId ?? '—'}</td>
              <td className="small muted">{formatTime(intervention.createdAt)}</td>
              <td>
                <button
                  disabled={action.busy}
                  onClick={() => void action.run(() => call('intervention.resolve', {
                    id: intervention.id,
                    status: 'resolved',
                  }))}
                >
                  Resolve
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {action.error ? <div className="error small">{action.error}</div> : null}
    </section>
  );
}

function Backups() {
  const action = useAction();
  const [tick, setTick] = useState(0);
  const [last, setLast] = useState<{ name: string; bytes: number }>();
  const backups = useRequest<BackupInfo[]>('system.backups', { v: tick });
  const latest = backups.data?.slice(0, 5) ?? [];

  return (
    <section className="panel">
      <div className="spread">
        <h2>Backups</h2>
        <button
          disabled={action.busy}
          onClick={() => {
            void action.run(async () => {
              const result = await call<{ name: string; bytes: number }>('system.backup');
              setLast(result);
              setTick((value) => value + 1);
            });
          }}
        >
          Back up now
        </button>
      </div>
      {last ? (
        <p className="muted small">
          Created {last.name} ({Math.round(last.bytes / 1024)} KB).
        </p>
      ) : null}
      {latest.length === 0 ? (
        <div className="empty">No backups yet.</div>
      ) : (
        <table>
          <thead><tr><th>File</th><th>Size</th><th>Created</th></tr></thead>
          <tbody>
            {latest.map((backup) => (
              <tr key={backup.name}>
                <td className="small">{backup.name}</td>
                <td>{Math.round(backup.bytes / 1024)} KB</td>
                <td className="small muted">{formatTime(backup.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {action.error ? <div className="error small">{action.error}</div> : null}
    </section>
  );
}

function Overview({ snapshot }: { snapshot: Snapshot }) {
  const register = useAction();
  const [repoPath, setRepoPath] = useState('');
  const preflight = useRequest<{
    ok: boolean;
    checks: Array<{ name: string; ok: boolean; critical: boolean; detail: string }>;
  }>('system.preflight', {});
  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">
            Queue, execution, and intervention state from the live socket.
            {snapshot.system.paused ? ' System is paused.' : ''}
          </p>
        </div>
      </header>
      <Stats snapshot={snapshot} />
      {snapshot.projects.length === 0 ? (
        <div className="hero">
          <div>
            <h2>No projects registered yet</h2>
            <p className="muted">
              Each project is a terminal tab here: open its lane and paste prompts
              just like in opencode — here they queue, run watched, and log for you.
            </p>
          </div>
        </div>
      ) : (
        <section className="panel">
          <h2>Projects</h2>
          <ProjectRows snapshot={snapshot} />
        </section>
      )}
      <details className="panel lane-details register-details">
        <summary>
          <span>＋ Register a repository</span>
          <span className="muted small">path on this machine</span>
        </summary>
        <form
          className="queue-add"
          onSubmit={(event) => {
            event.preventDefault();
            if (!repoPath.trim()) return;
            void register.run(() => call('project.register', { repoPath: repoPath.trim() }))
              .then((ok) => { if (ok) setRepoPath(''); });
          }}
        >
          <input
            value={repoPath}
            onChange={(event) => setRepoPath(event.target.value)}
            placeholder="/home/me/some-repo — the path you open in terminal tabs"
            aria-label="Repository path"
          />
          <button type="submit" className="primary" disabled={register.busy || !repoPath.trim()}>Register</button>
        </form>
        {register.error ? <div className="error small">{register.error}</div> : null}
        <p className="muted small">
          Portfolio projects sync at startup; use this for any other repo.
          Re-registering the same path updates its detected info.
        </p>
      </details>
      <Interventions items={snapshot.interventions} />
      {preflight.data ? (
        <section className="panel">
          <div className="spread">
            <h2>Preflight</h2>
            <Badge value={preflight.data.ok ? 'passed' : 'blocked'} />
          </div>
          <table>
            <thead><tr><th>Check</th><th>Result</th><th>Detail</th></tr></thead>
            <tbody>
              {preflight.data.checks.map((check) => (
                <tr key={check.name}>
                  <td>{check.name}</td>
                  <td><Badge value={check.ok ? 'passed' : check.critical ? 'failed' : 'warn'} /></td>
                  <td className="small muted">{check.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <Backups />
    </div>
  );
}

type BuiltInTemplate = { name: string; description: string; prompt: string };
type QuickPrompt = { name: string; prompt: string; requireCommit: boolean };

function OutputPanel({
  executionId,
  title = 'Live output',
  modelLabel,
  picker,
  follow = false,
  startedAt,
  running = false,
  durationMs,
}: {
  executionId?: string;
  title?: string;
  modelLabel?: string;
  picker?: ReactNode;
  follow?: boolean;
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

  useEffect(() => {
    if (!executionId) {
      realtime.subscribeExecution(undefined);
      return;
    }
    realtime.subscribeExecution(executionId);
    clear(executionId);
    void call<{ output: string }>('execution.output', { id: executionId })
      .then((result) => append(executionId, result.output))
      .catch(() => undefined);
  }, [executionId, clear, append]);

  useEffect(() => {
    if (follow && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [output, follow]);

  return (
    <section className="panel output-panel">
      <div className="spread terminal-head">
        <div className="row">
          <h2 style={{ margin: 0, textTransform: 'none' }}>{title}</h2>
          {modelLabel ? <span className="muted small">{modelLabel}</span> : null}
          {elapsedLabel ? <span className="muted small elapsed">{elapsedLabel}</span> : null}
        </div>
        <div className="row terminal-tools">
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
      <pre ref={preRef} className={`output${wrap ? '' : ' nowrap'}`}>{output || 'No output yet.'}</pre>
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
}: {
  project: Project;
  jobs: MaintenanceJob[];
  planCandidates: string[];
}) {
  const action = useAction();
  const [mode, setMode] = useState<'plan' | 'job' | 'custom'>('plan');
  const [planPath, setPlanPath] = useState(planCandidates[0] ?? 'TODO.md');
  const [jobId, setJobId] = useState('');
  const [promptText, setPromptText] = useState('');
  const [runPlan, setRunPlan] = useState('');
  const [repeat, setRepeat] = useState(1);
  const [requireCommit, setRequireCommit] = useState(true);

  const selectedJob = jobs.find((job) => job.id === jobId) ?? jobs[0];

  const pickJob = (id: string) => {
    setJobId(id);
    const job = jobs.find((candidate) => candidate.id === id);
    if (job) setPromptText(job.prompt);
  };

  const run = () => {
    if (mode === 'plan') {
      const path = planPath.trim();
      if (!path) return;
      void action.run(() => call('task.create', { projectId: project.id, path }));
      return;
    }
    const prompt = promptText.trim();
    if (!prompt) return;
    void action.run(() => call('task.createPrompt', {
      projectId: project.id,
      prompt,
      ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      repeat,
      requireCommit,
      name: mode === 'job' && selectedJob && prompt === selectedJob.prompt
        ? selectedJob.name
        : 'One-off prompt',
    }));
  };

  return (
    <section className="panel form composer composer-bar">
      <div className="segmented" role="tablist" aria-label="Prompt source">
        <button type="button" className={mode === 'plan' ? 'active' : ''} onClick={() => setMode('plan')}>
          ▸ Continue plan
        </button>
        <button type="button" className={mode === 'job' ? 'active' : ''} onClick={() => setMode('job')}>
          ⌘ Prompt job
        </button>
        <button type="button" className={mode === 'custom' ? 'active' : ''} onClick={() => setMode('custom')}>
          ✎ Custom
        </button>
      </div>

      {mode === 'plan' ? (
        <label>
          Plan file
          <input
            list="composer-plans"
            value={planPath}
            onChange={(event) => setPlanPath(event.target.value)}
            id="composer-plan"
            placeholder="TODO.md"
            onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); run(); } }}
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
                {jobs.length === 0 ? <option value="">No jobs — add some on the Prompts page</option> : null}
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
            onChange={(event) => setPromptText(event.target.value)}
            placeholder={'Paste a prompt, like into a terminal tab.\nUse {{task.plan}} for the plan file in Options.'}
            onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); run(); } }}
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
                  value={repeat}
                  onChange={(event) => setRepeat(Math.min(20, Math.max(1, Number(event.target.value) || 1)))}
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

      {action.error ? <div className="error small">{action.error}</div> : null}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={action.busy || (mode === 'plan' ? !planPath.trim() : !promptText.trim())}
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
}: {
  project: Project;
  tasks: Task[];
  candidates: string[];
}) {
  const action = useAction();
  const [path, setPath] = useState('');
  const pending = tasks.filter((task) => task.status === 'pending')
    .toSorted((a, b) => a.queuePosition - b.queuePosition);
  const active = tasks.filter((task) => !['pending', 'completed', 'skipped'].includes(task.status));
  const history = tasks.filter((task) => task.status === 'completed')
    .toSorted((a, b) => b.queuePosition - a.queuePosition).slice(0, 5);
  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, { id: project.id, ...params }));
  };
  const add = (value: string) => {
    void action.run(() => call('task.create', { projectId: project.id, path: value }));
  };

  const row = (task: Task, index: number) => (
    <tr key={task.id}>
      <td className="small muted">{index >= 0 ? index + 1 : '—'}</td>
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
              <button disabled={action.busy || index <= 0} title="Move up" onClick={() => control('task.reorder', { taskId: task.id, position: index - 1 })}>↑</button>
              <button disabled={action.busy || index < 0 || index >= pending.length - 1} title="Move down" onClick={() => control('task.reorder', { taskId: task.id, position: index + 1 })}>↓</button>
            </>
          ) : null}
          {['blocked', 'failed'].includes(task.status) ? (
            <button disabled={action.busy} onClick={() => control('task.retry', { taskId: task.id })}>Retry</button>
          ) : null}
          {!['completed', 'skipped'].includes(task.status) ? (
            <button disabled={action.busy} onClick={() => control('task.skip', { taskId: task.id })}>Skip</button>
          ) : null}
          {task.status !== 'active' ? (
            <button disabled={action.busy} onClick={() => control('task.delete', { taskId: task.id })}>Remove</button>
          ) : null}
        </div>
      </td>
    </tr>
  );

  return (
    <div>
      <form
        className="queue-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) add(path.trim());
        }}
      >
        <input
          list="queue-plans"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          placeholder="Add a plan file, e.g. TODO.md"
        />
        <datalist id="queue-plans">
          {candidates.map((file) => <option key={file} value={file} />)}
        </datalist>
        <button disabled={action.busy || !path.trim()}>Add plan</button>
      </form>
      {action.error ? <div className="error small">{action.error}</div> : null}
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

function ProjectPage({ projectId }: { projectId: string }) {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const action = useAction();
  const [selectedExecutionId, setSelectedExecutionId] = useState<string>();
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
  const executions = (snapshot?.executions ?? [])
    .filter((execution) => execution.projectId === projectId);
  const runningExecution = executions.find((execution) => (
    execution.status === 'running' || execution.status === 'starting'
  ));
  const runningExecutionId = runningExecution?.id;
  // A newly running execution beats a previously viewed one; a manual
  // pick made while it runs still sticks until the next run starts.
  useEffect(() => {
    if (runningExecutionId) setSelectedExecutionId(runningExecutionId);
  }, [runningExecutionId]);
  const currentExecution = runningExecution
    ?? executions.find((execution) => execution.id === project?.currentExecutionId)
    ?? executions[0];
  const selectedExecution = executions.find((execution) => execution.id === selectedExecutionId)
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
  });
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
    void action.run(async () => {
      await call('task.createPrompt', {
        projectId: project.id,
        prompt: quick.prompt,
        name: quick.name,
        requireCommit: quick.requireCommit,
        front: true,
      });
      await call('system.resume');
      await call('project.start', { id: project.id });
    });
  };
  const executionPicker = executions.length > 0 ? (
    <select
      className="execution-picker"
      aria-label="Viewing execution"
      title="Viewing execution"
      value={selectedExecution?.id ?? ''}
      onChange={(event) => setSelectedExecutionId(event.target.value)}
    >
      {executions.map((execution) => {
        const task = tasks.find((candidate) => candidate.id === execution.taskId);
        return (
          <option key={execution.id} value={execution.id}>
            {formatTime(execution.startedAt).slice(11)} · {task ? taskLabel(task) : execution.template} · {execution.status === 'completed' ? 'done' : execution.status}
          </option>
        );
      })}
    </select>
  ) : undefined;

  const lanePanels: Record<LanePanelId, ReactNode> = {
    terminal: (
      <OutputPanel
        follow={selectedExecution?.status === 'running' || selectedExecution?.status === 'starting'}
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
      <Composer project={project} jobs={jobs} planCandidates={planCandidates} />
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
        <QueuePanel project={project} tasks={tasks} candidates={planCandidates} />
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
          {commits.error ? <div className="error small">{commits.error}</div> : null}
          {commits.data?.length ? (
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
              disabled={action.busy}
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
          <span>{git.data ? `${git.data.branch ?? '(detached)'} · ${git.data.dirty ? `${git.data.dirtyFiles.length} dirty files` : 'clean'}` : '—'}</span>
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
        <div className="kv"><span>Repository</span><span>{project.repoPath}</span></div>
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
          {git.data?.head.shortSha ? (
            <span className="badge" title={git.data.head.subject ?? undefined}>
              {git.data.head.shortSha}
            </span>
          ) : null}
        </div>
        <div className="row lane-controls">
          {quickList.map((quick) => (
            <button
              key={quick.name}
              type="button"
              className="primary"
              disabled={action.busy || !quick.prompt}
              title={blocked
                ? 'Queues now; runs after you resolve the open intervention.'
                : `Run “${quick.name}” now — no mode picking, no resume steps.`}
              onClick={() => runQuickPrompt(quick)}
            >
              ▶ {quick.name}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={layoutMode}
            title="Customize panel layout on this device"
            onClick={() => setLayoutMode((value) => !value)}
          >
            ⛶ Layout
          </button>
          {['idle', 'finished'].includes(project.state) ? (
            <button disabled={action.busy} title="Start the lane (also resumes a paused or finished lane)" onClick={() => control('project.start')}>▷ Start</button>
          ) : null}
          {project.state === 'paused' ? (
            <button disabled={action.busy} title="Resume this lane" onClick={() => control('project.resume')}>▶ Resume</button>
          ) : (
            <button disabled={action.busy} title="Pause this lane (stops the current execution)" onClick={() => control('project.pause')}>⏸ Pause</button>
          )}
          {project.currentExecutionId ? (
            <button disabled={action.busy} title="Stop the current execution" onClick={() => control('project.stopExecution')}>
              ⏹ Stop
            </button>
          ) : null}
        </div>
        {blocked ? (
          <p className="muted small lane-blocked-note">
            Lane is blocked — quick prompts queue at the front and run once the intervention above is resolved.
          </p>
        ) : null}
      </header>
      {action.error ? <div className="error small">{action.error}</div> : null}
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


const PROMPT_VARIABLE_LIST = [
  'project.name', 'project.repoPath', 'project.maxContinuations',
  'task.path', 'task.plan', 'task.kind', 'task.content',
  'task.continuationCount', 'task.lastProgress', 'task.commits',
  'task.feedback', 'git.branch', 'git.status', 'git.recent',
  'maintenance.name', 'maintenance.description', 'maintenance.prompt',
];

interface JobFormValues {
  name: string;
  description: string;
  prompt: string;
  schedule: string;
  cooldownMinutes: number;
  requireCommit: boolean;
  modelId: string;
}

const EMPTY_JOB: JobFormValues = {
  name: '',
  description: '',
  prompt: '',
  schedule: 'manual',
  cooldownMinutes: 1440,
  requireCommit: true,
  modelId: '',
};

function JobEditor({
  title,
  initial,
  models,
  submitLabel,
  busy,
  onSave,
  onCancel,
}: {
  title: string;
  initial: JobFormValues;
  models: Model[];
  submitLabel: string;
  busy: boolean;
  onSave: (values: JobFormValues) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const set = (patch: Partial<JobFormValues>) => setValues((current) => ({ ...current, ...patch }));

  return (
    <form
      className="editor form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(values);
      }}
    >
      <h3>{title}</h3>
      <div className="field-grid">
        <label>
          Name
          <input required value={values.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Refactor and clean up" />
        </label>
        <label>
          Schedule
          <select value={values.schedule} onChange={(e) => set({ schedule: e.target.value })}>
            <option value="manual">Manual — runs when you click Run</option>
            <option value="on_idle">When idle — fallback when queue is empty</option>
          </select>
        </label>
        <label>
          Preferred model
          <select value={values.modelId} onChange={(e) => set({ modelId: e.target.value })}>
            <option value="">Auto (queue order)</option>
            {models.map((model) => (
              <option key={model.id} value={model.id}>{model.identifier}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Description (optional)
        <input value={values.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <label>
        Prompt
        <textarea
          required
          rows={9}
          value={values.prompt}
          onChange={(e) => set({ prompt: e.target.value })}
          placeholder={'Use {{task.plan}} for the queued plan file, {{project.name}} {{git.branch}} …'}
        />
      </label>
      <div className="row">
        <label className="row">
          <input
            type="checkbox"
            checked={values.requireCommit}
            onChange={(e) => set({ requireCommit: e.target.checked })}
          />
          Require a commit when files change
        </label>
        {values.schedule === 'on_idle' ? (
          <label className="row">
            Cooldown (minutes)
            <input
              type="number"
              min={1}
              value={values.cooldownMinutes}
              onChange={(e) => set({ cooldownMinutes: Math.max(1, Number(e.target.value) || 1) })}
            />
          </label>
        ) : null}
      </div>
      <div className="row">
        <button type="submit" className="primary" disabled={busy}>{submitLabel}</button>
        <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function PromptJobs({
  project,
  jobs,
  models,
}: {
  project: Project;
  jobs: MaintenanceJob[];
  models: Model[];
}) {
  const action = useAction();
  const [runPlan, setRunPlan] = useState('');
  const [runRepeat, setRunRepeat] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string>();
  const [preview, setPreview] = useState<{ title: string; text: string; unknown: string[] }>();

  const modelName = (job: MaintenanceJob) => {
    const modelId = typeof job.meta.modelId === 'string' ? job.meta.modelId : null;
    return models.find((model) => model.id === modelId)?.identifier ?? 'auto';
  };

  const runJob = (job: MaintenanceJob) => {
    void action.run(() => call('promptJob.run', {
      id: job.id,
      ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      repeat: runRepeat,
    }));
  };

  const showPreview = async (job: MaintenanceJob) => {
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId: project.id,
        template: 'maintenance',
        prompt: job.prompt,
        maintenanceJobId: job.id,
        ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      });
      setPreview({ title: job.name, text: result.prompt, unknown: result.unknown });
    } catch (failure) {
      setPreview({
        title: job.name,
        text: `Preview failed: ${failure instanceof Error ? failure.message : String(failure)}`,
        unknown: [],
      });
    }
  };

  const toValues = (job: MaintenanceJob): JobFormValues => ({
    name: job.name,
    description: job.description ?? '',
    prompt: job.prompt,
    schedule: job.schedule,
    cooldownMinutes: job.cooldownMinutes,
    requireCommit: job.meta.requireCommit !== false,
    modelId: typeof job.meta.modelId === 'string' ? job.meta.modelId : '',
  });

  return (
    <div className="stack">
      <section className="panel">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Prompt jobs</h2>
          <div className="row">
            <button className="primary" onClick={() => { setCreating((value) => !value); setEditingId(undefined); }}>
              {creating ? 'Close new job' : 'New prompt job'}
            </button>
          </div>
        </div>
        <p className="muted small">
          A prompt job is a terminal tab, saved: name it once, then Run it any time.
          Runs join this project’s queue in order.
        </p>
        <div className="run-bar">
          <label>
            Plan file for runs (optional)
            <input
              value={runPlan}
              onChange={(e) => setRunPlan(e.target.value)}
              placeholder="TODO.md"
            />
          </label>
          <label>
            Repeat
            <input
              type="number"
              min={1}
              max={20}
              value={runRepeat}
              onChange={(e) => setRunRepeat(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
            />
          </label>
        </div>
        {action.error ? <div className="error small">{action.error}</div> : null}
      </section>

      {creating ? (
        <JobEditor
          key="new"
          title="New prompt job"
          initial={EMPTY_JOB}
          models={models}
          submitLabel="Create job"
          busy={action.busy}
          onCancel={() => setCreating(false)}
          onSave={(values) => {
            void action.run(() => call('promptJob.create', {
              projectId: project.id,
              ...values,
              description: values.description || undefined,
              modelId: values.modelId || null,
            })).then((ok) => { if (ok) setCreating(false); });
          }}
        />
      ) : null}

      {jobs.length === 0 && !creating ? (
        <div className="empty panel">No prompt jobs yet for this project. Add a built-in above or create your own.</div>
      ) : (
        jobs.map((job) => (
          <article className="panel job-card" key={job.id}>
            <div className="spread">
              <div className="row">
                <h3>{job.name}</h3>
                <Badge value={job.enabled ? (job.schedule === 'on_idle' ? 'when idle' : 'manual') : 'paused'} />
                {!job.enabled ? <Badge value="error" /> : null}
              </div>
              <span className="small muted">{modelName(job)}</span>
            </div>
            {job.description ? <p className="muted small">{job.description}</p> : null}
            <p className="small muted">
              {job.executionCount} run{job.executionCount === 1 ? '' : 's'}
              {job.lastRunAt ? ` · last ${formatTime(job.lastRunAt)}` : ' · never run'}
              {' · '}{job.meta.requireCommit === false ? 'commit optional' : 'commit required if files change'}
            </p>
            {editingId === job.id ? (
              <JobEditor
                key={job.id}
                title={`Edit ${job.name}`}
                initial={toValues(job)}
                models={models}
                submitLabel="Save job"
                busy={action.busy}
                onCancel={() => setEditingId(undefined)}
                onSave={(values) => {
                  void action.run(() => call('promptJob.update', {
                    id: job.id, ...values, modelId: values.modelId || null,
                  })).then((ok) => { if (ok) setEditingId(undefined); });
                }}
              />
            ) : (
              <div className="row">
                <button className="primary" disabled={action.busy || !job.enabled} onClick={() => runJob(job)}>
                  ▶ Run{runRepeat > 1 ? ` ×${runRepeat}` : ''}
                </button>
                <button disabled={action.busy} onClick={() => void showPreview(job)}>Preview</button>
                <button disabled={action.busy} onClick={() => { setEditingId(job.id); setCreating(false); }}>Edit</button>
                <button
                  disabled={action.busy}
                  onClick={() => void action.run(() => call('promptJob.update', { id: job.id, enabled: !job.enabled }))}
                >
                  {job.enabled ? 'Pause' : 'Enable'}
                </button>
                <button
                  className="danger"
                  disabled={action.busy}
                  onClick={() => {
                    if (!confirm(`Delete prompt job ${job.name}?`)) return;
                    void action.run(() => call('promptJob.delete', { id: job.id }));
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          </article>
        ))
      )}

      {preview ? (
        <section className="panel">
          <div className="spread">
            <h2 style={{ margin: 0 }}>Preview — {preview.title}</h2>
            <button onClick={() => setPreview(undefined)}>Close</button>
          </div>
          {preview.unknown.length > 0 ? (
            <p className="error small">
              Unknown variables render blank: {preview.unknown.map((name) => `{{${name}}}`).join(', ')}
            </p>
          ) : null}
          <pre className="output">{preview.text}</pre>
        </section>
      ) : null}
    </div>
  );
}


function PromptsPage({ snapshot }: { snapshot: Snapshot }) {
  const [projectId, setProjectId] = useState('');
  const action = useAction();
  const [preview, setPreview] = useState<{ title: string; text: string; unknown: string[] }>();
  const builtins = useRequest<BuiltInTemplate[]>('promptJobs.builtins', {});
  const project = snapshot.projects.find((candidate) => candidate.id === projectId)
    ?? snapshot.projects[0];

  if (snapshot.projects.length === 0) {
    return <div className="empty">No projects yet. Register one from the Overview flow first.</div>;
  }
  if (!project) return <div className="empty">No project selected.</div>;

  const jobs = snapshot.maintenanceJobs.filter((job) => job.projectId === project.id);
  const jobNames = new Set(jobs.map((job) => job.name));
  const addTemplate = (template: BuiltInTemplate) => {
    void action.run(() => call('promptJob.create', {
      projectId: project.id,
      name: template.name,
      description: template.description,
      prompt: template.prompt,
      schedule: 'manual',
      cooldownMinutes: 1440,
      requireCommit: true,
      enabled: true,
    }));
  };
  const showPreview = async (template: BuiltInTemplate) => {
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId: project.id,
        template: 'maintenance',
        prompt: template.prompt,
      });
      setPreview({ title: template.name, text: result.prompt, unknown: result.unknown });
    } catch (failure) {
      setPreview({
        title: template.name,
        text: `Preview failed: ${failure instanceof Error ? failure.message : String(failure)}`,
        unknown: [],
      });
    }
  };

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Prompt library</h1>
          <p className="muted small">
            Your saved terminal prompts, ready to add to a project and run from its lane.
          </p>
        </div>
        <div className="row head-controls">
          <label>
            Project
            <select value={project.id} onChange={(event) => setProjectId(event.target.value)}>
              {snapshot.projects.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
              ))}
            </select>
          </label>
          <button
            disabled={action.busy}
            onClick={() => void action.run(() => call('promptJob.seed', { id: project.id }))}
          >
            Add all built-ins to {project.name}
          </button>
        </div>
      </header>
      {action.error ? <div className="error small">{action.error}</div> : null}

      <section className="panel">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Built-in templates</h2>
          <span className="muted small">From your terminal prompts — add one, then run it from the lane composer.</span>
        </div>
        {builtins.error ? <div className="error small">{builtins.error}</div> : null}
        {builtins.data ? (
          <div className="template-grid">
            {builtins.data.map((template) => {
              const added = jobNames.has(template.name);
              return (
                <article className="template-card" key={template.name}>
                  <h3>{template.name}</h3>
                  <p className="muted small">{template.description}</p>
                  <div className="row">
                    <button disabled={action.busy || added} onClick={() => addTemplate(template)}>
                      {added ? '✓ Added' : '＋ Add to project'}
                    </button>
                    <button disabled={action.busy} onClick={() => void showPreview(template)}>Preview</button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : <div className="empty">Loading templates…</div>}
        {preview ? (
          <div className="stack" style={{ marginTop: 12 }}>
            <div className="spread">
              <h3 style={{ margin: 0 }}>Preview — {preview.title}</h3>
              <button onClick={() => setPreview(undefined)}>Close</button>
            </div>
            {preview.unknown.length > 0 ? (
              <p className="error small">
                Unknown variables render blank: {preview.unknown.map((name) => `{{${name}}}`).join(', ')}
              </p>
            ) : null}
            <pre className="output template-preview">{preview.text}</pre>
          </div>
        ) : null}
      </section>

      <PromptJobs project={project} jobs={jobs} models={snapshot.models} />
    </div>
  );
}


function Settings({ project }: { project: Project }) {
  const action = useAction();
  const defaults = useRequest<Record<string, string>>('prompt.defaults', {});
  const [preview, setPreview] = useState<string>();
  const [previewUnknown, setPreviewUnknown] = useState<string[]>([]);
  const [activeField, setActiveField] = useState<'continuationPrompt' | 'reviewPrompt' | 'maintenancePrompt'>('continuationPrompt');
  const [form, setForm] = useState({
    reviewPolicy: project.config.reviewPolicy,
    verificationPolicy: project.config.verificationPolicy,
    gitPolicy: project.config.gitPolicy,
    maxContinuations: project.config.maxContinuations,
    maxReviews: project.config.maxReviews,
    maxExecutionFailures: project.config.maxExecutionFailures,
    continuationPrompt: project.config.continuationPrompt ?? '',
    reviewPrompt: project.config.reviewPrompt ?? '',
    maintenancePrompt: project.config.maintenancePrompt ?? '',
  });

  useEffect(() => {
    setForm({
      reviewPolicy: project.config.reviewPolicy,
      verificationPolicy: project.config.verificationPolicy,
      gitPolicy: project.config.gitPolicy,
      maxContinuations: project.config.maxContinuations,
      maxReviews: project.config.maxReviews,
      maxExecutionFailures: project.config.maxExecutionFailures,
      continuationPrompt: project.config.continuationPrompt ?? '',
      reviewPrompt: project.config.reviewPrompt ?? '',
      maintenancePrompt: project.config.maintenancePrompt ?? '',
    });
  }, [project.id]);

  const promptFields = [
    {
      key: 'continuationPrompt', template: 'continue',
      label: 'Work prompt — plan files',
      hint: 'Runs against the queued plan file. Empty = built-in.',
    },
    {
      key: 'reviewPrompt', template: 'review',
      label: 'Review prompt',
      hint: 'Runs only when Review is enabled below. Empty = built-in.',
    },
    {
      key: 'maintenancePrompt', template: 'maintenance',
      label: 'Prompt-job wrapper',
      hint: 'Wraps every Prompt job. Most people leave this built-in. Empty = built-in.',
    },
  ] as const;

  const showPreview = async (template: string, prompt: string) => {
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId: project.id,
        template,
        ...(prompt.trim() ? { prompt } : {}),
      });
      setPreview(result.prompt);
      setPreviewUnknown(result.unknown);
    } catch (failure) {
      setPreview(`Preview failed: ${failure instanceof Error ? failure.message : String(failure)}`);
      setPreviewUnknown([]);
    }
  };

  return (
    <div className="stack">
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(() => call('project.update', {
            id: project.id,
            config: form,
          }));
        }}
      >
        <section className="panel form">
          <h2>Prompts</h2>
          <p className="muted small">
            Stage order: Work → Review → Verification → Commit check → Next in queue.
          </p>
          {promptFields.map((field) => (
            <div className="stack" key={field.key} style={{ gap: 6 }}>
              <label>
                {field.label}
                <textarea
                  rows={field.key === 'continuationPrompt' ? 8 : 5}
                  value={form[field.key]}
                  placeholder="Empty = built-in prompt."
                  onFocus={() => setActiveField(field.key)}
                  onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
                />
              </label>
              <div className="row spread">
                <span className="muted small">{field.hint}</span>
                <span className="row">
                  <button
                    type="button"
                    disabled={!defaults.data}
                    onClick={() => setForm({
                      ...form, [field.key]: defaults.data?.[field.template] ?? form[field.key],
                    })}
                  >
                    Load built-in
                  </button>
                  <button type="button" onClick={() => setForm({ ...form, [field.key]: '' })}>
                    Clear
                  </button>
                  <button type="button" onClick={() => void showPreview(field.template, form[field.key])}>
                    Preview
                  </button>
                </span>
              </div>
            </div>
          ))}
          <details>
            <summary className="small muted">Insert a variable into the focused prompt</summary>
            <div className="row" style={{ marginTop: 8 }}>
              {PROMPT_VARIABLE_LIST.map((variable) => (
                <button
                  key={variable}
                  type="button"
                  className="small"
                  onClick={() => setForm({
                    ...form,
                    [activeField]: `${form[activeField]} {{{{${variable}}}}}`,
                  })}
                >
                  {`{{${variable}}}`}
                </button>
              ))}
            </div>
          </details>
          {preview ? (
            <div>
              <div className="muted small">
                Preview (example task){previewUnknown.length > 0
                  ? ` — unknown variables render blank: ${previewUnknown.map((name) => `{{${name}}}`).join(', ')}`
                  : ''}
              </div>
              <pre className="output">{preview}</pre>
            </div>
          ) : null}
        </section>

        <section className="panel form">
          <h2>Stages</h2>
          <div className="field-grid">
            <label>
              Review
              <select
                value={form.reviewPolicy}
                onChange={(event) => setForm({
                  ...form,
                  reviewPolicy: event.target.value as typeof form.reviewPolicy,
                })}
              >
                <option value="disabled">Off</option>
                <option value="always">On — after every completed task</option>
              </select>
            </label>
            <label>
              Verification
              <select
                value={form.verificationPolicy}
                onChange={(event) => setForm({
                  ...form,
                  verificationPolicy: event.target.value as typeof form.verificationPolicy,
                })}
              >
                <option value="none">Off</option>
                <option value="advisory">Advisory — warn, still commit</option>
                <option value="required">Required — block on failure</option>
              </select>
            </label>
            <label>
              Commit policy
              <select
                value={form.gitPolicy}
                onChange={(event) => setForm({
                  ...form,
                  gitPolicy: event.target.value as typeof form.gitPolicy,
                })}
              >
                <option value="opencode_managed">Agent commits (checked for you)</option>
                <option value="factory_managed">Auto-commit leftovers</option>
                <option value="human_approval">Ask me before completing</option>
              </select>
            </label>
          </div>
        </section>

        <section className="panel form">
          <h2>Limits</h2>
          <div className="field-grid">
            <label>
              Max continuations per task
              <input
                type="number"
                min={1}
                value={form.maxContinuations}
                onChange={(event) => setForm({
                  ...form,
                  maxContinuations: Number(event.target.value),
                })}
              />
            </label>
            <label>
              Max reviews per task
              <input
                type="number"
                min={0}
                value={form.maxReviews}
                onChange={(event) => setForm({
                  ...form,
                  maxReviews: Number(event.target.value),
                })}
              />
            </label>
            <label>
              Max execution failures
              <input
                type="number"
                min={1}
                value={form.maxExecutionFailures}
                onChange={(event) => setForm({
                  ...form,
                  maxExecutionFailures: Number(event.target.value),
                })}
              />
            </label>
          </div>
          <p className="muted small">Retry on a blocked task resets these counters.</p>
        </section>

        <div className="save-bar">
          {action.error ? <span className="error small">{action.error}</span> : null}
          <button type="submit" className="primary" disabled={action.busy}>Save workflow</button>
        </div>
      </form>

      <section className="panel">
        <h2>Unregister</h2>
        <p className="muted small">
          Remove this project. Tasks, executions, and history are deleted.
          The repository and its branches are not touched.
        </p>
        <button
          className="danger"
          disabled={action.busy}
          onClick={() => {
            if (!confirm(`Unregister ${project.name}?`)) return;
            void action.run(() => call('project.delete', { id: project.id }))
              .then((ok) => {
                if (ok) window.location.hash = '#/';
              });
          }}
        >
          Unregister project
        </button>
      </section>
    </div>
  );
}


function ProvidersPanel({
  providers,
  models,
}: {
  providers: Provider[];
  models: Model[];
}) {
  const action = useAction();
  const [form, setForm] = useState({
    name: '',
    connection: 'default',
    type: 'api' as Provider['type'],
    maxConcurrency: 1,
  });
  const update = (id: string, value: Record<string, unknown>) => {
    void action.run(() => call('provider.update', { id, ...value }));
  };

  return (
    <section className="panel">
      <h2>Providers</h2>
      <div className="queue-add">
        <button
          disabled={action.busy}
          onClick={() => void action.run(() => call('provider.probe'))}
        >
          Probe health
        </button>
        {action.error ? <span className="error small">{action.error}</span> : null}
      </div>
      {providers.length === 0 ? (
        <div className="empty">No providers.</div>
      ) : (
        <table>
          <thead>
            <tr><th>Name</th><th>Connection</th><th>Type</th><th>Slots</th><th>Health</th><th>Models</th><th /></tr>
          </thead>
          <tbody>
            {providers.map((provider) => {
              const count = models.filter((model) => model.providerId === provider.id).length;
              return (
                <tr key={provider.id}>
                  <td>
                    <input
                      defaultValue={provider.name}
                      onBlur={(event) => {
                        const name = event.target.value.trim();
                        if (name && name !== provider.name) update(provider.id, { name });
                      }}
                    />
                  </td>
                  <td className="small muted">{provider.connection}</td>
                  <td>
                    <select
                      value={provider.type}
                      onChange={(event) => update(provider.id, {
                        type: event.target.value as Provider['type'],
                      })}
                    >
                      <option value="api">api</option>
                      <option value="local">local</option>
                      <option value="openrouter">openrouter</option>
                      <option value="custom">custom</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      defaultValue={provider.maxConcurrency}
                      onBlur={(event) => {
                        const maxConcurrency = Number(event.target.value);
                        if (maxConcurrency !== provider.maxConcurrency) {
                          update(provider.id, { maxConcurrency });
                        }
                      }}
                    />
                  </td>
                  <td><Badge value={provider.health} /></td>
                  <td>{count}</td>
                  <td>
                    <button
                      disabled={action.busy}
                      onClick={() => {
                        if (!confirm(`Remove provider ${provider.name}?`)) return;
                        void action.run(() => call('provider.delete', { id: provider.id }));
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () => {
            await call('provider.add', form);
            setForm({ ...form, name: '' });
          });
        }}
      >
        <h2>Add provider</h2>
        <label>
          Name
          <input
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            required
          />
        </label>
        <label>
          Connection
          <input
            value={form.connection}
            onChange={(event) => setForm({ ...form, connection: event.target.value })}
            required
          />
        </label>
        <label>
          Type
          <select
            value={form.type}
            onChange={(event) => setForm({
              ...form,
              type: event.target.value as Provider['type'],
            })}
          >
            <option value="api">api</option>
            <option value="local">local</option>
            <option value="openrouter">openrouter</option>
            <option value="custom">custom</option>
          </select>
        </label>
        <label>
          Max concurrency
          <input
            type="number"
            min={1}
            value={form.maxConcurrency}
            onChange={(event) => setForm({
              ...form,
              maxConcurrency: Number(event.target.value),
            })}
          />
        </label>
        <button disabled={action.busy || !form.name.trim() || !form.connection.trim()}>
          Add provider
        </button>
      </form>
      {action.error ? <div className="error small">{action.error}</div> : null}
    </section>
  );
}

function AddModel({ providers }: { providers: Snapshot['providers'] }) {
  const action = useAction();
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '');
  const [identifier, setIdentifier] = useState('');

  useEffect(() => {
    if (!providerId && providers[0]) setProviderId(providers[0].id);
  }, [providerId, providers]);

  return (
    <form
      className="panel form"
      onSubmit={(event) => {
        event.preventDefault();
        void action.run(async () => {
          await call('model.add', { providerId, identifier });
          setIdentifier('');
        });
      }}
    >
      <h2>Add model</h2>
      <label>
        Provider
        <select value={providerId} onChange={(event) => setProviderId(event.target.value)}>
          {providers.map((provider) => (
            <option key={provider.id} value={provider.id}>{provider.name}</option>
          ))}
        </select>
      </label>
      <label>
        Model identifier
        <input
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          placeholder="kilo/~anthropic/claude-sonnet-latest"
          required
        />
      </label>
      <button disabled={action.busy || !identifier || !providerId}>Add model</button>
      {action.error ? <div className="error small">{action.error}</div> : null}
    </form>
  );
}

function ModelRow({ model, index, ids }: {
  model: Model;
  index: number;
  ids: string[];
}) {
  const action = useAction();
  const move = (delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target]!, next[index]!];
    void action.run(() => call('model.reorder', { ids: next }));
  };

  return (
    <tr>
      <td>
        <div className="row">
          <span className="muted small">{index + 1}</span>
          <button disabled={action.busy || index === 0} onClick={() => move(-1)}>↑</button>
          <button disabled={action.busy || index === ids.length - 1} onClick={() => move(1)}>↓</button>
        </div>
      </td>
      <td>{model.identifier}</td>
      <td>
        <input
          type="checkbox"
          checked={model.enabled}
          onChange={(event) => void action.run(() => call('model.update', {
            id: model.id,
            enabled: event.target.checked,
          }))}
        />
      </td>
      <td>
        <input
          type="number"
          defaultValue={model.priority}
          onBlur={(event) => void action.run(() => call('model.update', {
            id: model.id,
            priority: Number(event.target.value),
          }))}
        />
      </td>
      <td><Badge value={model.availability} /></td>
      <td className="muted small">{formatTime(model.cooldownUntil)}</td>
      <td>
        <button
          disabled={action.busy}
          onClick={() => {
            if (confirm(`Remove ${model.identifier} from the model queue?`)) {
              void action.run(() => call('model.delete', { id: model.id }));
            }
          }}
        >
          Remove
        </button>
      </td>
    </tr>
  );
}

function formatPayload(payload: unknown) {
  if (payload == null) return '—';
  if (typeof payload === 'string') {
    return payload.length > 220 ? `${payload.slice(0, 220)}…` : payload;
  }
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const str = (key: string) => (typeof record[key] === 'string' ? record[key] : undefined);
    if (str('chunk')) {
      const text = str('chunk')!.replace(/\s+/g, ' ').trim();
      return text.length > 220 ? `${text.slice(0, 220)}…` : text;
    }
    if (str('from') && str('to')) return `${str('from')} → ${str('to')}`;
    if (str('status')) return str('exitCode') !== undefined ? `${str('status')} · exit ${String(record.exitCode)}` : str('status')!;
    if (str('template') && str('model')) return `${str('template')} · ${str('model')}`;
    if (str('reason')) return str('reason')!;
  }
  const text = JSON.stringify(payload);
  return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}

function ActivityPage() {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const projectNames = useMemo(
    () => new Map((snapshot?.projects ?? []).map((project) => [project.id, project.name])),
    [snapshot],
  );
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const [type, setType] = useState('');
  const [older, setOlder] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const deferred = useDeferredValue(search.trim());
  const filters = useMemo(() => ({
    ...(deferred ? { search: deferred } : {}),
    ...(level ? { level } : {}),
    ...(type.trim() ? { type: type.trim() } : {}),
  }), [deferred, level, type]);
  const request = useRequest<EventRecord[]>('event.list', {
    ...filters,
    limit: 200,
  });
  const events = [...(request.data ?? []), ...older];

  useEffect(() => {
    setOlder([]);
    setExhausted(false);
    setLoadError(undefined);
  }, [filters]);

  const loadOlder = async () => {
    const last = events.at(-1);
    if (!last || loading) return;
    setLoading(true);
    setLoadError(undefined);
    try {
      const page = await call<EventRecord[]>('event.list', {
        ...filters,
        before: last.id,
        limit: 200,
      });
      setOlder((current) => [...current, ...page]);
      if (page.length < 200) setExhausted(true);
    } catch (failure) {
      setLoadError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Activity</h1>
          <p className="muted">Append-only event history, newest first.</p>
        </div>
      </header>
      <section className="panel">
        <div className="queue-add">
          <input
            placeholder="Search type or payload"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <input
            placeholder="Event type"
            value={type}
            onChange={(event) => setType(event.target.value)}
          />
          <select value={level} onChange={(event) => setLevel(event.target.value)}>
            <option value="">all levels</option>
            <option value="debug">debug</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
          </select>
        </div>
        {request.error ? <div className="error small">{request.error}</div> : null}
        {events.length === 0 ? (
          <div className="empty">No events match.</div>
        ) : (
          <table>
            <thead>
              <tr><th>Time</th><th>Level</th><th>Type</th><th>Project</th><th>Payload</th></tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td className="small muted">{formatTime(event.ts)}</td>
                  <td><Badge value={event.level} /></td>
                  <td className="small">{event.type}</td>
                  <td className="small">{event.projectId ? projectNames.get(event.projectId) ?? event.projectId : '—'}</td>
                  <td className="small activity-payload">{formatPayload(event.payload)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {loadError ? <div className="error small">{loadError}</div> : null}
        {events.length > 0 ? (
          <div className="queue-add">
            {exhausted ? (
              <span className="muted small">{events.length} loaded; end of history.</span>
            ) : (
              <button onClick={() => void loadOlder()} disabled={loading}>
                {loading ? 'Loading…' : 'Load older'}
              </button>
            )}
            <span className="muted small">{events.length} loaded</span>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function ModelsPage({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Models</h1>
          <p className="muted">Providers, slots, availability, and selection priority.</p>
        </div>
      </header>
      <div className="overview-grid">
        <ProvidersPanel providers={snapshot.providers} models={snapshot.models} />
        <AddModel providers={snapshot.providers} />
      </div>
      <section className="panel">
        <h2>Models</h2>
        <p className="muted small">Top to bottom is the model queue. Jobs use the first available model.</p>
        <table>
          <thead>
            <tr><th>Order</th><th>Identifier</th><th>Enabled</th><th>Priority</th><th>Availability</th><th>Cooldown</th><th /></tr>
          </thead>
          <tbody>
            {snapshot.models
              .toSorted((left, right) => left.priority - right.priority)
              .map((model, index, models) => (
                <ModelRow
                  key={model.id}
                  model={model}
                  index={index}
                  ids={models.map((row) => row.id)}
                />
              ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Loading() {
  return (
    <div className="loading">
      <div className="spinner" />
      <div>Connecting…</div>
    </div>
  );
}

export function App() {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const connection = useFactoryStore((state) => state.connection);
  const route = useHashRoute();
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    realtime.connect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setShowHelp(false); return; }
      if (event.altKey && /^[1-9]$/.test(event.key)) {
        const projects = useFactoryStore.getState().snapshot?.projects ?? [];
        const target = projects[Number(event.key) - 1];
        if (target) { event.preventDefault(); window.location.hash = `#/projects/${target.id}`; }
        return;
      }
      const el = event.target as HTMLElement | null;
      const typing = !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
      if (typing || event.metaKey || event.ctrlKey) return;
      if (event.key === '/') {
        const field = document.getElementById('composer-prompt') ?? document.getElementById('composer-plan');
        if (field) { event.preventDefault(); field.focus(); }
      } else if (event.key === '?') {
        setShowHelp((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const projectMatch = route.match(/^\/projects\/([^/]+)$/);
  let page: ReactNode;
  if (!snapshot) {
    page = <Loading />;
  } else if (projectMatch?.[1]) {
    page = <ProjectPage projectId={decodeURIComponent(projectMatch[1])} />;
  } else if (route === '/prompts') {
    page = <PromptsPage snapshot={snapshot} />;
  } else if (route === '/activity') {
    page = <ActivityPage />;
  } else if (route === '/models') {
    page = <ModelsPage snapshot={snapshot} />;
  } else {
    page = <Overview snapshot={snapshot} />;
  }

  return (
    <>
      <Shell snapshot={snapshot} connection={connection} route={route}>
        {page}
      </Shell>
      {showHelp ? (
        <div className="help-overlay" role="dialog" aria-label="Keyboard shortcuts" onClick={() => setShowHelp(false)}>
          <div className="panel help-card" onClick={(event) => event.stopPropagation()}>
            <div className="spread">
              <h2 style={{ margin: 0 }}>⌨ Keyboard</h2>
              <button type="button" aria-label="Close keyboard shortcuts" onClick={() => setShowHelp(false)}>✕</button>
            </div>
            <div className="kv"><span><kbd>/</kbd> Focus the composer prompt line</span><span>lane</span></div>
            <div className="kv"><span><kbd>⌘↵</kbd> Queue run from the composer</span><span>lane</span></div>
            <div className="kv"><span><kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>9</kbd> Switch lane</span><span>sidebar order</span></div>
            <div className="kv"><span><kbd>?</kbd> Toggle this help</span><span>anywhere</span></div>
            <div className="kv"><span><kbd>Esc</kbd> Close this help</span><span>anywhere</span></div>
            <p className="muted small">
              Same habits as your terminal tabs: jump to the prompt line, paste, queue — and let the queue take it from there.
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
