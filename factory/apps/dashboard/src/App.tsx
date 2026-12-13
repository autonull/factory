import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Intervention, Snapshot } from '@factory/shared';
import { api } from './api';
import { realtime } from './realtime';
import { useLiveStore } from './store';

type Connection = 'connecting' | 'connected' | 'disconnected';

function useSnapshot() {
  return useQuery<Snapshot>({
    queryKey: ['snapshot'],
    queryFn: () => api('/api/v1/snapshot'),
  });
}

function useAction() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ['snapshot'] });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return { run, busy, error };
}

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

function Shell({
  snapshot,
  connection,
  children,
}: {
  snapshot?: Snapshot;
  connection: Connection;
  children: ReactNode;
}) {
  const system = useAction();
  const paused = snapshot?.system.paused;

  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">SOFTWARE FACTORY</span>
        <nav className="nav">
          <a href="/">Overview</a>
          <a href="/models">Models</a>
        </nav>
        <span className="grow" />
        {paused ? <span className="badge warn">paused</span> : null}
        <button
          disabled={system.busy || !snapshot}
          onClick={() => void system.run(() => realtime.command(
            paused ? 'system.resume' : 'system.pause',
          ))}
        >
          {paused ? 'Resume system' : 'Pause system'}
        </button>
        <span className={`dot ${connection}`} title={connection} />
        <span className="muted small">{connection}</span>
      </header>
      <main className="main">{children}</main>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return (
    <div className="panel">
      <div className="muted small">{label}</div>
      <div className="stat">{value}</div>
      {note ? <div className="muted small">{note}</div> : null}
    </div>
  );
}

function Overview({
  snapshot,
  onChanged,
}: {
  snapshot: Snapshot;
  onChanged: () => void;
}) {
  const action = useAction();
  const allTasks = Object.values(snapshot.tasksByProject).flat();
  const pending = allTasks.filter((task) => task.status === 'pending').length;
  const active = snapshot.executions.filter((execution) => (
    ['starting', 'running'].includes(execution.status)
  )).length;

  return (
    <div className="stack">
      <div className="grid stats">
        <Stat label="Projects" value={snapshot.projects.length} />
        <Stat label="Pending tasks" value={pending} note={`${allTasks.length} total`} />
        <Stat label="Active executions" value={active} />
        <Stat label="Open interventions" value={snapshot.interventions.length} />
      </div>

      <div className="grid two">
        <section className="panel">
          <h2>Projects</h2>
          {snapshot.projects.length === 0 ? (
            <div className="empty">Register a project with POST /api/v1/projects</div>
          ) : (
            <table>
              <thead>
                <tr><th>Project</th><th>State</th><th>Queue</th><th>Updated</th></tr>
              </thead>
              <tbody>
                {snapshot.projects.map((project) => {
                  const tasks = snapshot.tasksByProject[project.id] ?? [];
                  const done = tasks.filter((task) => task.status === 'completed').length;
                  return (
                    <tr key={project.id}>
                      <td><a href={`/projects/${project.id}`}>{project.name}</a></td>
                      <td><Badge value={project.state} /></td>
                      <td>{done}/{tasks.length}</td>
                      <td className="small muted">{formatTime(project.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <h2>Models</h2>
          <table>
            <thead><tr><th>Provider</th><th>Health</th><th>Slots</th></tr></thead>
            <tbody>
              {snapshot.providers.map((provider) => (
                <tr key={provider.id}>
                  <td>{provider.name}</td>
                  <td><Badge value={provider.health} /></td>
                  <td>{provider.currentConcurrency}/{provider.maxConcurrency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="panel">
        <h2>Interventions</h2>
        {snapshot.interventions.length === 0 ? (
          <div className="empty">No open interventions</div>
        ) : (
          <table>
            <thead><tr><th>Reason</th><th>Project</th><th>Task</th><th>Created</th><th /></tr></thead>
            <tbody>
              {snapshot.interventions.map((intervention) => (
                <tr key={intervention.id}>
                  <td><Badge value={intervention.reason} /></td>
                  <td>{projectName(snapshot, intervention.projectId)}</td>
                  <td className="small muted">{interventionTask(snapshot, intervention)}</td>
                  <td className="small muted">{formatTime(intervention.createdAt)}</td>
                  <td>
                    <button
                      disabled={action.busy}
                      onClick={() => void action.run(async () => {
                        await realtime.command('intervention.resolve', {
                          interventionId: intervention.id,
                          status: 'resolved',
                        });
                        onChanged();
                      })}
                    >
                      Resolve
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {action.error ? <div className="error small">{action.error}</div> : null}
      </section>
    </div>
  );
}

function projectName(snapshot: Snapshot, id: string) {
  return snapshot.projects.find((project) => project.id === id)?.name ?? id;
}

function interventionTask(snapshot: Snapshot, intervention: Intervention) {
  if (!intervention.taskId) return '—';
  for (const tasks of Object.values(snapshot.tasksByProject)) {
    const task = tasks.find((candidate) => candidate.id === intervention.taskId);
    if (task) return task.path;
  }
  return intervention.taskId;
}

function ProjectPage({ projectId }: { projectId: string }) {
  const snapshotQuery = useSnapshot();
  const snapshot = snapshotQuery.data;
  const project = snapshot?.projects.find((candidate) => candidate.id === projectId);
  const action = useAction();
  const [tab, setTab] = useState<'queue' | 'executions' | 'commits' | 'verification'>('queue');
  const [selectedExecutionId, setSelectedExecutionId] = useState<string>();
  const append = useLiveStore((state) => state.append);
  const clear = useLiveStore((state) => state.clear);
  const output = useLiveStore((state) => (
    selectedExecutionId ? state.outputs[selectedExecutionId] ?? '' : ''
  ));

  const tasks = useMemo(
    () => (snapshot?.tasksByProject[projectId] ?? [])
      .toSorted((left, right) => left.queuePosition - right.queuePosition),
    [snapshot, projectId],
  );
  const currentExecution = snapshot?.executions.find(
    (execution) => execution.id === project?.currentExecutionId,
  );
  const executionId = selectedExecutionId ?? currentExecution?.id;

  useEffect(() => {
    if (!executionId) {
      realtime.subscribeExecution(undefined);
      return;
    }
    realtime.subscribeExecution(executionId);
    clear(executionId);
    void api<{ output: string }>(`/api/v1/executions/${executionId}/output`)
      .then((result) => append(executionId, result.output))
      .catch(() => undefined);
  }, [executionId, clear, append]);

  const commits = useQuery<string[]>({
    queryKey: ['commits', projectId],
    queryFn: () => api(`/api/v1/projects/${projectId}/commits`),
    enabled: Boolean(project) && tab === 'commits',
  });

  if (!snapshot) return <div className="empty">Loading snapshot…</div>;
  if (!project) return <div className="empty">Project not found.</div>;

  const refresh = () => void snapshotQuery.refetch();
  const control = (command: string, payload: Record<string, unknown> = {}) => {
    void action.run(async () => {
      await realtime.command(command, { projectId, ...payload });
      refresh();
    });
  };
  const pendingTasks = tasks.filter((task) => task.status === 'pending');
  const projectInterventions = snapshot.interventions.filter(
    (intervention) => intervention.projectId === projectId,
  );

  return (
    <div className="stack">
      <section className="panel">
        <div className="spread">
          <div>
            <h2>{project.name}</h2>
            <div className="muted small">{project.repoPath}</div>
          </div>
          <div className="row">
            <Badge value={project.state} />
            <button disabled={action.busy} onClick={() => control('project.start')}>Start</button>
            <button disabled={action.busy} onClick={() => control('project.pause')}>Pause</button>
            <button disabled={action.busy} onClick={() => control('project.resume')}>Resume</button>
            <button
              disabled={action.busy || !currentExecution}
              onClick={() => control('project.stopExecution')}
            >
              Stop execution
            </button>
          </div>
        </div>
        <div className="row small muted" style={{ marginTop: 10 }}>
          <span>{project.language ?? 'unknown language'}</span>
          <span>·</span>
          <span>{project.packageManager ?? 'no package manager'}</span>
          <span>·</span>
          <span>branch: {project.defaultBranch}</span>
          <span>·</span>
          <span>task: {project.currentTaskId ?? '—'}</span>
        </div>
        {action.error ? <div className="error small">{action.error}</div> : null}
      </section>

      <div className="tabs">
        {(['queue', 'executions', 'commits', 'verification'] as const).map((value) => (
          <button
            key={value}
            className={`tab ${tab === value ? 'active' : ''}`}
            onClick={() => setTab(value)}
          >
            {value}
          </button>
        ))}
      </div>

      {tab === 'queue' ? (
        <section className="panel">
          <h2>Queue</h2>
          <table>
            <thead>
              <tr><th>#</th><th>Task</th><th>Status</th><th>Attempts</th><th>Progress</th><th /></tr>
            </thead>
            <tbody>
              {tasks.map((task) => {
                const pendingIndex = pendingTasks.findIndex((candidate) => candidate.id === task.id);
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
                              disabled={action.busy || pendingIndex <= 0}
                              onClick={() => control('task.reorder', {
                                taskId: task.id,
                                position: pendingIndex - 1,
                              })}
                            >
                              ↑
                            </button>
                            <button
                              disabled={action.busy || pendingIndex < 0 || pendingIndex >= pendingTasks.length - 1}
                              onClick={() => control('task.reorder', {
                                taskId: task.id,
                                position: pendingIndex + 1,
                              })}
                            >
                              ↓
                            </button>
                          </>
                        ) : null}
                        {['blocked', 'failed'].includes(task.status) ? (
                          <button
                            disabled={action.busy}
                            onClick={() => control('task.retry', { taskId: task.id })}
                          >
                            Retry
                          </button>
                        ) : null}
                        {!['completed', 'skipped'].includes(task.status) ? (
                          <button
                            disabled={action.busy}
                            onClick={() => control('task.skip', { taskId: task.id })}
                          >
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
        </section>
      ) : null}

      {tab === 'executions' ? (
        <div className="grid two">
          <section className="panel">
            <h2>Executions</h2>
            <table>
              <thead><tr><th>Started</th><th>Template</th><th>Status</th><th>Duration</th><th /></tr></thead>
              <tbody>
                {(snapshot.executions.filter((execution) => execution.projectId === projectId))
                  .map((execution) => (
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
          </section>

          <section className="panel">
            <div className="spread">
              <h2>Output</h2>
              <span className="muted small">{executionId ?? 'no execution selected'}</span>
            </div>
            <pre className="output">{output || 'No output yet.'}</pre>
          </section>
        </div>
      ) : null}

      {tab === 'commits' ? (
        <section className="panel">
          <h2>Commits</h2>
          {commits.isLoading ? <div className="empty">Loading…</div> : null}
          {commits.error ? <div className="error small">{String(commits.error)}</div> : null}
          <pre className="output">{commits.data?.join('\n') || 'No commits.'}</pre>
        </section>
      ) : null}

      {tab === 'verification' ? (
        <section className="panel">
          <h2>Verification</h2>
          <div className="empty">
            {snapshot.latestVerificationByProject[projectId]
              ? <Badge value={snapshot.latestVerificationByProject[projectId].status} />
              : 'Verification ships in milestone C.'}
          </div>
        </section>
      ) : null}

      <section className="panel">
        <h2>Interventions</h2>
        {projectInterventions.length === 0 ? (
          <div className="empty">No open interventions</div>
        ) : (
          <table>
            <thead><tr><th>Reason</th><th>Details</th><th>Created</th><th /></tr></thead>
            <tbody>
              {projectInterventions.map((intervention) => (
                <tr key={intervention.id}>
                  <td><Badge value={intervention.reason} /></td>
                  <td className="small muted">{JSON.stringify(intervention.details)}</td>
                  <td className="small muted">{formatTime(intervention.createdAt)}</td>
                  <td>
                    <button
                      disabled={action.busy}
                      onClick={() => control('intervention.resolve', {
                        interventionId: intervention.id,
                        status: 'resolved',
                      })}
                    >
                      Resolve
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function ModelsPage({ snapshot }: { snapshot: Snapshot }) {
  const queryClient = useQueryClient();
  const action = useAction();
  const [identifier, setIdentifier] = useState('');
  const [providerId, setProviderId] = useState(snapshot.providers[0]?.id ?? '');

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['snapshot'] });
  };

  return (
    <div className="stack">
      <div className="grid two">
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

        <section className="panel">
          <h2>Add model</h2>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void action.run(async () => {
                await api('/api/v1/models', {
                  method: 'POST',
                  body: JSON.stringify({ identifier, providerId }),
                });
                setIdentifier('');
                await refresh();
              });
            }}
          >
            <select value={providerId} onChange={(event) => setProviderId(event.target.value)}>
              {snapshot.providers.map((provider) => (
                <option key={provider.id} value={provider.id}>{provider.name}</option>
              ))}
            </select>
            <input
              value={identifier}
              placeholder="provider/model-identifier"
              onChange={(event) => setIdentifier(event.target.value)}
            />
            <button disabled={action.busy || !identifier || !providerId}>Add</button>
            {action.error ? <div className="error small">{action.error}</div> : null}
          </form>
        </section>
      </div>

      <section className="panel">
        <h2>Models</h2>
        <table>
          <thead>
            <tr><th>Identifier</th><th>Enabled</th><th>Priority</th><th>Availability</th><th>Cooldown</th></tr>
          </thead>
          <tbody>
            {snapshot.models.map((model) => (
              <tr key={model.id}>
                <td>{model.identifier}</td>
                <td>
                  <input
                    type="checkbox"
                    checked={model.enabled}
                    onChange={(event) => void action.run(async () => {
                      await api(`/api/v1/models/${model.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ enabled: event.target.checked }),
                      });
                      await refresh();
                    })}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    defaultValue={model.priority}
                    style={{ width: 80 }}
                    onBlur={(event) => void action.run(async () => {
                      await api(`/api/v1/models/${model.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ priority: Number(event.target.value) }),
                      });
                      await refresh();
                    })}
                  />
                </td>
                <td><Badge value={model.availability} /></td>
                <td className="small muted">{formatTime(model.cooldownUntil)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function App() {
  const snapshotQuery = useSnapshot();
  const snapshot = snapshotQuery.data;
  const queryClient = useQueryClient();
  const [connection, setConnection] = useState<Connection>('connecting');
  const append = useLiveStore((state) => state.append);

  useEffect(() => {
    const offEvent = realtime.onEvent((event) => {
      if (event.type === 'execution.output') {
        const chunk = (event.payload as { chunk?: string } | null)?.chunk;
        if (chunk && event.entityId) append(event.entityId, chunk);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ['snapshot'] });
    });
    const offStatus = realtime.onStatus(setConnection);
    const resync = () => {
      void queryClient.invalidateQueries({ queryKey: ['snapshot'] });
    };
    window.addEventListener('factory:resync', resync);
    realtime.connect();
    return () => {
      offEvent();
      offStatus();
      window.removeEventListener('factory:resync', resync);
    };
  }, [append, queryClient]);

  useEffect(() => {
    if (snapshot) realtime.setLastSeq(snapshot.seq);
  }, [snapshot]);

  const path = window.location.pathname;
  const projectMatch = path.match(/^\/projects\/([^/]+)$/);

  let page: ReactNode;
  if (snapshotQuery.error) {
    page = <div className="error">Failed to load snapshot: {String(snapshotQuery.error)}</div>;
  } else if (!snapshot) {
    page = <div className="empty">Loading snapshot…</div>;
  } else if (projectMatch?.[1]) {
    page = <ProjectPage projectId={decodeURIComponent(projectMatch[1])} />;
  } else if (path === '/models') {
    page = <ModelsPage snapshot={snapshot} />;
  } else {
    page = <Overview snapshot={snapshot} onChanged={() => void snapshotQuery.refetch()} />;
  }

  return (
    <Shell snapshot={snapshot} connection={connection}>
      {page}
    </Shell>
  );
}
