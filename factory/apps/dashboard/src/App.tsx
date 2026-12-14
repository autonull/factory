import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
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

function statusTone(value: string) {
  if (['completed', 'finished', 'healthy', 'available', 'passed', 'connected'].includes(value)) {
    return 'ok';
  }
  if (['blocked', 'failed', 'crashed', 'error', 'down', 'unavailable', 'disconnected'].includes(value)) {
    return 'bad';
  }
  return 'warn';
}

function Badge({ value }: { value: string }) {
  return <span className={`badge ${statusTone(value)}`}>{value}</span>;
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
        <div className="brand">FACTORY</div>
        <nav className="side-nav">
          <a href="#/" className={route === '/' ? 'active' : ''}>Overview</a>
          <a href="#/activity" className={route === '/activity' ? 'active' : ''}>Activity</a>
          <a href="#/models" className={route === '/models' ? 'active' : ''}>Models</a>
          {snapshot?.projects.map((project) => (
            <a
              key={project.id}
              href={`#/projects/${project.id}`}
              className={route === `/projects/${project.id}` ? 'active child' : 'child'}
            >
              {project.name}
            </a>
          ))}
        </nav>
        <div className="side-foot">
          <div className="side-stat"><span>{projects}</span> projects</div>
          <div className="side-stat"><span>{active}</span> running</div>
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
    <div className="project-list">
      {snapshot.projects.map((project) => {
        const tasks = snapshot.tasksByProject[project.id] ?? [];
        const done = tasks.filter((task) => task.status === 'completed').length;
        return (
          <a className="project-row" key={project.id} href={`#/projects/${project.id}`}>
            <div>
              <div className="project-name">{project.name}</div>
              <div className="muted small">{project.repoPath}</div>
            </div>
            <div className="project-state">
              <Badge value={project.state} />
              {snapshot.latestVerificationByProject[project.id] ? (
                <Badge value={snapshot.latestVerificationByProject[project.id].status} />
              ) : null}
            </div>
            <div className="project-progress">
              <Progress done={done} total={tasks.length} />
              <div className="muted small">{done}/{tasks.length}</div>
            </div>
            <div className="muted small">{formatTime(project.updatedAt)}</div>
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
      {snapshot.projects.length === 0 ? (
        <div className="hero">
          <div>
            <h2>No projects registered yet</h2>
            <p className="muted">
              The factory registers active projects from the portfolio at startup.
              Add a project directory with a data.json and a local git work tree.
            </p>
          </div>
        </div>
      ) : (
        <div className="overview-grid">
          <section className="panel">
            <h2>Projects</h2>
            <ProjectRows snapshot={snapshot} />
          </section>
        </div>
      )}
      <Interventions items={snapshot.interventions} />
    </div>
  );
}

function OutputPanel({ executionId }: { executionId?: string }) {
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

  return (
    <section className="panel output-panel">
      <div className="spread">
        <h2>Live output</h2>
        <span className="muted small">{executionId ?? 'no execution'}</span>
      </div>
      <pre className="output">{output || 'No output yet.'}</pre>
    </section>
  );
}

function Queue({ project, tasks }: { project: Project; tasks: Task[] }) {
  const action = useAction();
  const [path, setPath] = useState('');
  const inspect = useRequest<{ todoFiles: string[] }>('project.inspect', { id: project.id });
  const pending = tasks.filter((task) => task.status === 'pending');
  const known = new Set(tasks.map((task) => task.path));
  const candidates = (inspect.data?.todoFiles ?? []).filter((file) => !known.has(file));
  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, { id: project.id, ...params }));
  };
  const add = (value: string) => {
    void action.run(async () => {
      await call('task.create', { projectId: project.id, path: value });
      setPath('');
    });
  };
  const addMany = (values: string[]) => {
    void action.run(() => call('task.createMany', {
      projectId: project.id,
      paths: values,
    }));
  };

  return (
    <section className="panel">
      <h2>Queue</h2>
      <form
        className="queue-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) add(path.trim());
        }}
      >
        <input
          list="todo-candidates"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          placeholder="TODO.md"
          required
        />
        <datalist id="todo-candidates">
          {candidates.map((file) => <option key={file} value={file} />)}
        </datalist>
        <button disabled={action.busy || !path.trim()}>Add task</button>
      </form>
      {candidates.length > 0 ? (
        <div className="row small">
          <span className="muted">Detected:</span>
          {candidates.slice(0, 12).map((file) => (
            <button key={file} disabled={action.busy} onClick={() => add(file)}>
              {file}
            </button>
          ))}
          {candidates.length > 1 ? (
            <button disabled={action.busy} onClick={() => addMany(candidates)}>
              Add all {candidates.length}
            </button>
          ) : null}
        </div>
      ) : null}
      {tasks.length === 0 ? <div className="empty">Queue is empty. Add a TODO file above.</div> : (
        <table>
          <thead>
            <tr><th>#</th><th>Task</th><th>Status</th><th>Attempts</th><th>Progress</th><th /></tr>
          </thead>
          <tbody>
            {tasks.map((task) => {
              const index = pending.findIndex((candidate) => candidate.id === task.id);
              return (
                <tr key={task.id}>
                  <td className="small muted">{task.queuePosition}</td>
                  <td>{taskLabel(task)}
                    {task.kind === 'maintenance' && task.path !== taskLabel(task) ? (
                      <span className="small muted"> · {task.path}</span>
                    ) : null}
                  </td>
                  <td><Badge value={task.status} /></td>
                  <td>{task.continuationCount + task.failureCount}</td>
                  <td className="small muted">{task.meta.lastProgress ?? '—'}</td>
                  <td>
                    <div className="row">
                      {task.status === 'pending' ? (
                        <>
                          <button
                            disabled={action.busy || index <= 0}
                            onClick={() => control('task.reorder', {
                              taskId: task.id,
                              position: index - 1,
                            })}
                          >↑</button>
                          <button
                            disabled={action.busy || index < 0 || index >= pending.length - 1}
                            onClick={() => control('task.reorder', {
                              taskId: task.id,
                              position: index + 1,
                            })}
                          >↓</button>
                        </>
                      ) : null}
                      {['blocked', 'failed'].includes(task.status) ? (
                        <button disabled={action.busy} onClick={() => control('task.retry', { taskId: task.id })}>
                          Retry
                        </button>
                      ) : null}
                      {!['completed', 'skipped', 'active'].includes(task.status) ? (
                        <button disabled={action.busy} onClick={() => control('task.skip', { taskId: task.id })}>
                          Skip
                        </button>
                      ) : null}
                      {!['active'].includes(task.status) ? (
                        <button disabled={action.busy} onClick={() => control('task.delete', { taskId: task.id })}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {action.error ? <div className="error small">{action.error}</div> : null}
      {inspect.error ? <div className="error small">{inspect.error}</div> : null}
    </section>
  );
}

function ProjectPage({ projectId }: { projectId: string }) {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const action = useAction();
  const [tab, setTab] = useState<
    'queue' | 'jobs' | 'executions' | 'commits' | 'verification' | 'workflow'
  >('queue');
  const [selectedExecutionId, setSelectedExecutionId] = useState<string>();
  const project = snapshot?.projects.find((candidate) => candidate.id === projectId);

  const tasks = useMemo(
    () => (snapshot?.tasksByProject[projectId] ?? [])
      .toSorted((left, right) => left.queuePosition - right.queuePosition),
    [snapshot, projectId],
  );
  const executions = (snapshot?.executions ?? [])
    .filter((execution) => execution.projectId === projectId);
  const currentExecution = executions.find((execution) => execution.status === 'running')
    ?? executions[0];
  const executionId = selectedExecutionId ?? currentExecution?.id;
  const commits = useRequest<string[]>('project.commits', { id: projectId }, tab === 'commits');
  const git = useRequest<{
    branch: string | null;
    dirty: boolean;
    dirtyFiles: string[];
    head: { sha: string | null; shortSha: string | null; subject: string | null; committedAt: string | null };
  }>('project.git', { id: projectId, seq: snapshot?.seq ?? 0 });
  const verification = snapshot?.latestVerificationByProject[projectId];

  if (!snapshot) return <div className="empty">Connecting to factory…</div>;
  if (!project) return <div className="empty">Project not found.</div>;

  const control = (method: string, params: Record<string, unknown> = {}) => {
    void action.run(() => call(method, { id: project.id, ...params }));
  };
  const done = tasks.filter((task) => task.status === 'completed').length;
  const projectInterventions = snapshot.interventions.filter(
    (intervention) => intervention.projectId === projectId,
  );

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <div className="crumbs"><a href="#/">Overview</a> / {project.name}</div>
          <h1>{project.name}</h1>
          <p className="muted small">{project.repoPath}</p>
        </div>
        <div className="row">
          <Badge value={project.state} />
          <button disabled={action.busy} onClick={() => control('project.start')}>Start</button>
          <button disabled={action.busy} onClick={() => control('project.pause')}>Pause</button>
          <button disabled={action.busy} onClick={() => control('project.resume')}>Resume</button>
          <button
            disabled={action.busy || !project.currentExecutionId}
            onClick={() => control('project.stopExecution')}
          >
            Stop
          </button>
        </div>
      </header>

      <section className="panel summary">
        <div>
          <div className="muted small">Progress</div>
          <Progress done={done} total={tasks.length} />
        </div>
        <div><div className="muted small">Language</div>{project.language ?? 'unknown'}</div>
        <div><div className="muted small">Package manager</div>{project.packageManager ?? 'none'}</div>
        <div>
          <div className="muted small">Current task</div>
          {(() => {
            const task = tasks.find((candidate) => candidate.id === project.currentTaskId);
            return task ? `${taskLabel(task)} · ${task.status}` : '—';
          })()}
        </div>
        <div>
          <div className="muted small">Current execution</div>
          {(() => {
            const execution = executions.find((candidate) => candidate.id === project.currentExecutionId);
            const model = snapshot.models.find((candidate) => candidate.id === execution?.modelId);
            return execution
              ? `${execution.template} · ${model?.identifier ?? 'model'} · since ${formatTime(execution.startedAt)}`
              : '—';
          })()}
        </div>
        <div>
          <div className="muted small">Branch</div>
          {git.data ? (
            <>
              {git.data.branch ?? '(detached)'}{' '}
              <Badge value={git.data.dirty ? 'error' : 'ok'} />
              <span className="small muted">
                {git.data.dirty ? `${git.data.dirtyFiles.length} dirty` : 'clean'}
              </span>
            </>
          ) : '—'}
        </div>
        <div>
          <div className="muted small">Last commit</div>
          {git.data?.head.shortSha ? (
            <span title={git.data.head.committedAt ?? ''}>
              <code>{git.data.head.shortSha}</code> {git.data.head.subject ?? ''}
            </span>
          ) : '—'}
        </div>
        <div>
          <div className="muted small">Verification</div>
          {verification ? (
            <>
              <Badge value={verification.status} />{' '}
              <span className="small muted">{formatTime(verification.endedAt ?? verification.startedAt)}</span>
            </>
          ) : <span className="muted small">no run yet</span>}
        </div>
        <div><div className="muted small">Last error</div>{project.lastError ?? '—'}</div>
      </section>
      {action.error ? <div className="error small">{action.error}</div> : null}

      <div className="tabs">
        {(['queue', 'jobs', 'executions', 'commits', 'verification', 'workflow'] as const).map((value) => (
          <button
            key={value}
            className={`tab ${tab === value ? 'active' : ''}`}
            onClick={() => setTab(value)}
          >
            {value}
          </button>
        ))}
      </div>

      {tab === 'queue' ? <Queue project={project} tasks={tasks} /> : null}
      {tab === 'jobs' ? (
        <PromptJobs
          project={project}
          jobs={(snapshot?.maintenanceJobs ?? [])
            .filter((job) => job.projectId === project.id)}
          models={snapshot?.models ?? []}
        />
      ) : null}
      {tab === 'executions' ? (
        <div className="split">
          <section className="panel">
            <h2>Executions</h2>
            {executions.length === 0 ? <div className="empty">No executions yet.</div> : (
              <table>
                <thead><tr><th>Started</th><th>Work</th><th>Model</th><th>Status</th><th>Duration</th><th /></tr></thead>
                <tbody>
                  {executions.map((execution) => (
                    <tr key={execution.id}>
                      <td className="small muted">{formatTime(execution.startedAt)}</td>
                      <td>{(() => {
                        const task = tasks.find((candidate) => candidate.id === execution.taskId);
                        return task ? taskLabel(task) : execution.template;
                      })()}</td>
                      <td className="small muted">
                        {snapshot.models.find((model) => model.id === execution.modelId)?.identifier ?? '—'}
                      </td>
                      <td><Badge value={execution.status} /></td>
                      <td>{execution.durationMs ? `${Math.round(execution.durationMs / 1000)}s` : '—'}</td>
                      <td>
                        <button onClick={() => setSelectedExecutionId(execution.id)}>
                          {execution.id === executionId ? 'Live' : 'Open'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <OutputPanel executionId={executionId} />
        </div>
      ) : null}
      {tab === 'commits' ? (
        <section className="panel">
          <h2>Commits</h2>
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
        </section>
      ) : null}
      {tab === 'verification' ? (
        <section className="panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>Verification</h2>
            <div className="row">
              <button
                disabled={action.busy}
                onClick={() => control('project.verification.run', { force: true })}
              >
                Run now
              </button>
            </div>
          </div>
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
                  <thead><tr><th>Suite</th><th>Type</th><th>Status</th><th>Passed</th><th>Failed</th><th>Skipped</th><th>Time</th></tr></thead>
                  <tbody>
                    {verification.summary.suites.map((suite) => (
                      <tr key={suite.name}>
                        <td>{suite.name}</td>
                        <td className="muted small">{suite.type}</td>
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
        </section>
      ) : null}
      {tab === 'workflow' ? <Settings project={project} /> : null}

      <Interventions items={projectInterventions} />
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
  const [planPath, setPlanPath] = useState('');
  const [repeat, setRepeat] = useState(1);
  const [preview, setPreview] = useState<string>();
  const [previewUnknown, setPreviewUnknown] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string>();
  const [edit, setEdit] = useState({
    name: '', description: '', prompt: '', schedule: 'manual',
    cooldownMinutes: 1440, requireCommit: true, modelId: '',
  });
  const [form, setForm] = useState({
    name: '', description: '', prompt: '', schedule: 'manual',
    cooldownMinutes: 1440, requireCommit: true, modelId: '',
  });

  const modelName = (job: MaintenanceJob) => {
    const modelId = typeof job.meta.modelId === 'string' ? job.meta.modelId : null;
    return models.find((model) => model.id === modelId)?.identifier ?? 'auto';
  };

  const runJob = (job: MaintenanceJob) => {
    void action.run(() => call('promptJob.run', {
      id: job.id,
      ...(planPath.trim() ? { planPath: planPath.trim() } : {}),
      repeat,
    }));
  };

  const showPreview = async (job: MaintenanceJob) => {
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId: project.id,
        template: 'maintenance',
        prompt: job.prompt,
        maintenanceJobId: job.id,
        ...(planPath.trim() ? { planPath: planPath.trim() } : {}),
      });
      setPreview(result.prompt);
      setPreviewUnknown(result.unknown);
    } catch (failure) {
      setPreview(`Preview failed: ${failure instanceof Error ? failure.message : String(failure)}`);
      setPreviewUnknown([]);
    }
  };

  const startEdit = (job: MaintenanceJob) => {
    setEditingId(job.id);
    setEdit({
      name: job.name,
      description: job.description ?? '',
      prompt: job.prompt,
      schedule: job.schedule,
      cooldownMinutes: job.cooldownMinutes,
      requireCommit: job.meta.requireCommit !== false,
      modelId: typeof job.meta.modelId === 'string' ? job.meta.modelId : '',
    });
  };

  const modelOptions = (value: string, onChange: (next: string) => void) => (
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">auto (queue order)</option>
      {models.map((model) => (
        <option key={model.id} value={model.id}>{model.identifier}</option>
      ))}
    </select>
  );

  return (
    <div className="stack">
      <section className="panel">
        <h2>Prompt jobs</h2>
        <p className="muted small">
          Reusable prompts for this repository — the factory equivalent of a terminal tab.
          Runs join the queue in order, after anything already queued.
        </p>
        <div className="queue-add">
          <input
            value={planPath}
            onChange={(event) => setPlanPath(event.target.value)}
            placeholder="Plan file for runs (optional, e.g. TODO.factory.1.md)"
          />
          <input
            type="number"
            min={1}
            max={20}
            value={repeat}
            onChange={(event) => setRepeat(Math.max(1, Number(event.target.value) || 1))}
            title="Repeat count"
          />
          {jobs.length === 0 ? (
            <button
              disabled={action.busy}
              onClick={() => void action.run(() => call('promptJob.seed', { id: project.id }))}
            >
              Add built-in jobs
            </button>
          ) : null}
        </div>
        {action.error ? <div className="error small">{action.error}</div> : null}
        {jobs.length === 0 ? (
          <div className="empty">No prompt jobs yet. Add the built-ins or create one below.</div>
        ) : (
          <table>
            <thead>
              <tr><th>Job</th><th>Schedule</th><th>Model</th><th>Runs</th><th>Last run</th><th /></tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td>
                    <div>{job.name} {!job.enabled ? <Badge value="paused" /> : null}</div>
                    {job.description ? <div className="small muted">{job.description}</div> : null}
                  </td>
                  <td className="small">{job.schedule === 'on_idle' ? 'when idle' : 'manual'}</td>
                  <td className="small">{modelName(job)}</td>
                  <td>{job.executionCount}</td>
                  <td className="small muted">{formatTime(job.lastRunAt)}</td>
                  <td>
                    <div className="row">
                      <button disabled={action.busy || !job.enabled} onClick={() => runJob(job)}>
                        Run{repeat > 1 ? ` ×${repeat}` : ''}
                      </button>
                      <button disabled={action.busy} onClick={() => void showPreview(job)}>
                        Preview
                      </button>
                      <button
                        disabled={action.busy}
                        onClick={() => editingId === job.id ? setEditingId(undefined) : startEdit(job)}
                      >
                        {editingId === job.id ? 'Close' : 'Edit'}
                      </button>
                      <button
                        disabled={action.busy}
                        onClick={() => void action.run(() => call('promptJob.update', {
                          id: job.id, enabled: !job.enabled,
                        }))}
                      >
                        {job.enabled ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        disabled={action.busy}
                        onClick={() => {
                          if (!confirm(`Delete prompt job ${job.name}?`)) return;
                          void action.run(() => call('promptJob.delete', { id: job.id }));
                        }}
                      >
                        Delete
                      </button>
                    </div>
                    {editingId === job.id ? (
                      <div className="stack" style={{ marginTop: 8 }}>
                        <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                        <input value={edit.description} placeholder="Description (optional)" onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
                        <textarea rows={8} value={edit.prompt} onChange={(e) => setEdit({ ...edit, prompt: e.target.value })} />
                        <div className="row">
                          <select value={edit.schedule} onChange={(e) => setEdit({ ...edit, schedule: e.target.value })}>
                            <option value="manual">manual (Run button)</option>
                            <option value="on_idle">when idle (fallback)</option>
                          </select>
                          {modelOptions(edit.modelId, (modelId) => setEdit({ ...edit, modelId }))}
                          <label className="row">
                            <input
                              type="checkbox"
                              checked={edit.requireCommit}
                              onChange={(e) => setEdit({ ...edit, requireCommit: e.target.checked })}
                            /> require commit when files change
                          </label>
                        </div>
                        <div className="row">
                          <button
                            disabled={action.busy}
                            onClick={() => void action.run(() => call('promptJob.update', {
                              id: job.id, ...edit, modelId: edit.modelId || null,
                            })).then((ok) => { if (ok) setEditingId(undefined); })}
                          >
                            Save job
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {preview ? (
          <div style={{ marginTop: 12 }}>
            <div className="muted small">
              Prompt preview{previewUnknown.length > 0
                ? ` — unknown variables (rendered blank): ${previewUnknown.map((name) => `{{${name}}}`).join(', ')}`
                : ''}
            </div>
            <pre className="output">{preview}</pre>
          </div>
        ) : null}
      </section>
      <form
        className="panel form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(() => call('promptJob.create', {
            projectId: project.id,
            ...form,
            description: form.description || undefined,
            modelId: form.modelId || null,
          })).then((ok) => {
            if (ok) setForm({
              name: '', description: '', prompt: '', schedule: 'manual',
              cooldownMinutes: 1440, requireCommit: true, modelId: '',
            });
          });
        }}
      >
        <h2>New prompt job</h2>
        <label>
          Name
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          Description (optional)
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <label>
          Prompt — use {'{{task.plan}}'} for the queued plan file, {'{{project.name}}'}, {'{{git.branch}}'}
          <textarea required rows={8} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} />
        </label>
        <div className="row">
          <select value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })}>
            <option value="manual">manual (Run button)</option>
            <option value="on_idle">when idle (fallback)</option>
          </select>
          {modelOptions(form.modelId, (modelId) => setForm({ ...form, modelId }))}
          <label className="row">
            <input
              type="checkbox"
              checked={form.requireCommit}
              onChange={(e) => setForm({ ...form, requireCommit: e.target.checked })}
            /> require commit when files change
          </label>
        </div>
        <button type="submit" disabled={action.busy}>Create job</button>
      </form>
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
      label: '1 · Work prompt (plan files)', rows: 10,
      hint: 'Runs in the repository against the queued plan file. Empty uses the built-in.',
    },
    {
      key: 'reviewPrompt', template: 'review',
      label: '2 · Review prompt (optional stage)', rows: 6,
      hint: 'Runs after work completes, only when Review is enabled below. Empty uses the built-in.',
    },
    {
      key: 'maintenancePrompt', template: 'maintenance',
      label: 'Prompt-job wrapper', rows: 6,
      hint: 'Wraps each Prompt job on the Jobs tab. Most people leave this built-in. Empty uses the built-in.',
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
        className="panel form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(() => call('project.update', {
            id: project.id,
            config: form,
          }));
        }}
      >
      <h2>Workflow</h2>
      <p className="muted small">
        Stage order: Work → Review (if enabled) → Verification (if enabled) → Commit check → Next
        in queue. Empty prompt fields use the built-in prompt; promoting a built-in into a field
        makes it editable per project.
      </p>
      {promptFields.map((field) => (
        <div key={field.key} className="stack">
          <label>
            {field.label}
            <textarea
              rows={field.rows}
              value={form[field.key]}
              placeholder="Empty uses the built-in prompt."
              onFocus={() => setActiveField(field.key)}
              onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
            />
          </label>
          <span className="muted small">{field.hint}</span>
          <div className="row">
            <button
              type="button"
              disabled={!defaults.data}
              onClick={() => setForm({
                ...form, [field.key]: defaults.data?.[field.template] ?? form[field.key],
              })}
            >
              Load built-in
            </button>
            <button
              type="button"
              onClick={() => setForm({ ...form, [field.key]: '' })}
            >
              Clear (use built-in)
            </button>
            <button
              type="button"
              onClick={() => void showPreview(field.template, form[field.key])}
            >
              Preview
            </button>
          </div>
        </div>
      ))}
      <div>
        <div className="muted small">Click to insert into the focused prompt:</div>
        <div className="row">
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
      </div>
      {preview ? (
        <div>
          <div className="muted small">
            Preview (example task){previewUnknown.length > 0
              ? ` — unknown variables (rendered blank): ${previewUnknown.map((name) => `{{${name}}}`).join(', ')}`
              : ''}
          </div>
          <pre className="output">{preview}</pre>
        </div>
      ) : null}
      <label>
        2 · Review stage
        <select
          value={form.reviewPolicy}
          onChange={(event) => setForm({
            ...form,
            reviewPolicy: event.target.value as typeof form.reviewPolicy,
          })}
        >
          <option value="disabled">disabled</option>
          <option value="always">always</option>
        </select>
      </label>
      <label>
        3 · Verification stage
        <select
          value={form.verificationPolicy}
          onChange={(event) => setForm({
            ...form,
            verificationPolicy: event.target.value as typeof form.verificationPolicy,
          })}
        >
          <option value="none">none</option>
          <option value="advisory">advisory</option>
          <option value="required">required</option>
        </select>
      </label>
      <label>
        4 · Commit policy
        <select
          value={form.gitPolicy}
          onChange={(event) => setForm({
            ...form,
            gitPolicy: event.target.value as typeof form.gitPolicy,
          })}
        >
          <option value="opencode_managed">opencode_managed</option>
          <option value="factory_managed">factory_managed</option>
          <option value="human_approval">human_approval</option>
        </select>
      </label>
      <label>
        Max continuations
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
        Max reviews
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
      {action.error ? <div className="error small">{action.error}</div> : null}
      <button type="submit" disabled={action.busy}>Save workflow</button>
      </form>
      <section className="panel">
        <h2>Unregister</h2>
        <p className="muted small">
          Remove this project from the factory. Tasks, executions, and history are deleted.
          The repository and its branches are not touched.
        </p>
        <button
          className="danger"
          disabled={action.busy}
          onClick={() => {
            if (!confirm(`Unregister ${project.name} from the factory?`)) return;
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
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}

function ActivityPage() {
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
                  <td className="small muted">{event.projectId ?? '—'}</td>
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
      <div>Connecting to factory…</div>
    </div>
  );
}

export function App() {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const connection = useFactoryStore((state) => state.connection);
  const route = useHashRoute();

  useEffect(() => {
    realtime.connect();
  }, []);

  const projectMatch = route.match(/^\/projects\/([^/]+)$/);
  let page: ReactNode;
  if (!snapshot) {
    page = <Loading />;
  } else if (projectMatch?.[1]) {
    page = <ProjectPage projectId={decodeURIComponent(projectMatch[1])} />;
  } else if (route === '/activity') {
    page = <ActivityPage />;
  } else if (route === '/models') {
    page = <ModelsPage snapshot={snapshot} />;
  } else {
    page = <Overview snapshot={snapshot} />;
  }

  return (
    <Shell snapshot={snapshot} connection={connection} route={route}>
      {page}
    </Shell>
  );
}
