import { useState } from 'react';
import type { BackupInfo, Snapshot } from '@factory/shared';
import { useAction, useRequest } from '../hooks';
import { call } from '../realtime';
import { Badge, formatTime, stateDot, taskLabel } from '../lib';
import { Interventions } from '../components/Interventions';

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

export function Overview({ snapshot }: { snapshot: Snapshot }) {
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
