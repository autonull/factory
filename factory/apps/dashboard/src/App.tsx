import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Intervention, Model, Project, Snapshot, Task } from '@factory/shared';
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
    try {
      await action();
      await realtime.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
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

function RegisterProject() {
  const action = useAction();
  const [repoPath, setRepoPath] = useState('');
  const [name, setName] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run(async () => {
      await call('project.register', {
        repoPath: repoPath.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
      });
      setRepoPath('');
      setName('');
    });
  };

  return (
    <form className="panel form" onSubmit={submit}>
      <h2>Register a repository</h2>
      <label>
        Absolute git work tree path
        <input
          value={repoPath}
          onChange={(event) => setRepoPath(event.target.value)}
          placeholder="/home/me/project"
          required
        />
      </label>
      <label>
        Display name <span className="muted">(optional)</span>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="project" />
      </label>
      <button disabled={action.busy || !repoPath.trim()}>
        {action.busy ? 'Registering…' : 'Register project'}
      </button>
      {action.error ? <div className="error small">{action.error}</div> : null}
      <p className="muted small">
        The factory scans `TODO*.md`, queues tasks, and starts the loop immediately.
      </p>
    </form>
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
            <div className="project-state"><Badge value={project.state} /></div>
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

function Overview({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">Queue, execution, and intervention state from the live socket.</p>
        </div>
      </header>
      <Stats snapshot={snapshot} />
      {snapshot.projects.length === 0 ? (
        <div className="hero">
          <div>
            <h2>Start with a repository</h2>
            <p className="muted">
              Point the factory at a git work tree with a TODO file. It will infer the project,
              queue the work, run OpenCode, and advance the queue.
            </p>
          </div>
          <RegisterProject />
        </div>
      ) : (
        <div className="overview-grid">
          <section className="panel">
            <h2>Projects</h2>
            <ProjectRows snapshot={snapshot} />
          </section>
          <RegisterProject />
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
  const pending = tasks.filter((task) => task.status === 'pending');
  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, { id: project.id, ...params }));
  };

  return (
    <section className="panel">
      <h2>Queue</h2>
      {tasks.length === 0 ? <div className="empty">No TODO files detected.</div> : (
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
                  <td>{task.path}</td>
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
                      {!['completed', 'skipped'].includes(task.status) ? (
                        <button disabled={action.busy} onClick={() => control('task.skip', { taskId: task.id })}>
                          Skip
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
    </section>
  );
}

function ProjectPage({ projectId }: { projectId: string }) {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const action = useAction();
  const [tab, setTab] = useState<
    'queue' | 'executions' | 'commits' | 'verification' | 'settings'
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
        <div><div className="muted small">Current task</div>{project.currentTaskId ?? '—'}</div>
        <div><div className="muted small">Last error</div>{project.lastError ?? '—'}</div>
      </section>
      {action.error ? <div className="error small">{action.error}</div> : null}

      <div className="tabs">
        {(['queue', 'executions', 'commits', 'verification', 'settings'] as const).map((value) => (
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
      {tab === 'executions' ? (
        <div className="split">
          <section className="panel">
            <h2>Executions</h2>
            {executions.length === 0 ? <div className="empty">No executions yet.</div> : (
              <table>
                <thead><tr><th>Started</th><th>Template</th><th>Status</th><th>Duration</th><th /></tr></thead>
                <tbody>
                  {executions.map((execution) => (
                    <tr key={execution.id}>
                      <td className="small muted">{formatTime(execution.startedAt)}</td>
                      <td>{execution.template}</td>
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
          <pre className="output">{commits.data?.join('\n') || 'No commits.'}</pre>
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
      {tab === 'settings' ? <Settings project={project} /> : null}

      <Interventions items={projectInterventions} />
    </div>
  );
}

function Settings({ project }: { project: Project }) {
  const action = useAction();
  const [form, setForm] = useState({
    reviewPolicy: project.config.reviewPolicy,
    verificationPolicy: project.config.verificationPolicy,
    gitPolicy: project.config.gitPolicy,
    maxContinuations: project.config.maxContinuations,
    maxReviews: project.config.maxReviews,
    maxExecutionFailures: project.config.maxExecutionFailures,
  });

  useEffect(() => {
    setForm({
      reviewPolicy: project.config.reviewPolicy,
      verificationPolicy: project.config.verificationPolicy,
      gitPolicy: project.config.gitPolicy,
      maxContinuations: project.config.maxContinuations,
      maxReviews: project.config.maxReviews,
      maxExecutionFailures: project.config.maxExecutionFailures,
    });
  }, [project.id]);

  return (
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
      <h2>Settings</h2>
      <label>
        Review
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
        Verification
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
        Git policy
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
      <button type="submit" disabled={action.busy}>Save settings</button>
    </form>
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

function ModelRow({ model }: { model: Model }) {
  const action = useAction();

  return (
    <tr>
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
        <button disabled={action.busy} onClick={() => void action.run(() => call('model.delete', { id: model.id }))}>
          Delete
        </button>
      </td>
    </tr>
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
        <section className="panel">
          <h2>Providers</h2>
          <table>
            <thead><tr><th>Name</th><th>Type</th><th>Health</th><th>Slots</th></tr></thead>
            <tbody>
              {snapshot.providers.map((provider) => (
                <tr key={provider.id}>
                  <td>{provider.name}</td>
                  <td>{provider.type}</td>
                  <td><Badge value={provider.health} /></td>
                  <td>{provider.currentConcurrency}/{provider.maxConcurrency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <AddModel providers={snapshot.providers} />
      </div>
      <section className="panel">
        <h2>Models</h2>
        <table>
          <thead>
            <tr><th>Identifier</th><th>Enabled</th><th>Priority</th><th>Availability</th><th>Cooldown</th><th /></tr>
          </thead>
          <tbody>
            {snapshot.models.map((model) => <ModelRow key={model.id} model={model} />)}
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
