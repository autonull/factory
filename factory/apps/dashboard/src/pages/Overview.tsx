import { useEffect, useState } from 'react';
import type { BackupInfo, Snapshot } from '@factory/shared';
import { useAction, useRequest } from '../hooks';
import { call } from '../realtime';
import { Badge, formatTime, reasonLabel, stateDot, taskLabel } from '../lib';
import { Interventions } from '../components/Interventions';

// Fleet-glance tick: elapsed times must keep advancing while only
// execution.output events stream (those do not trigger a snapshot
// refetch), so Overview re-renders on a local timer — no server load.
function useNow(intervalMs = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function elapsedLabel(startedAt: Date | string | null, now: number): string | null {
  if (!startedAt) return null;
  const ms = now - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'running · <1m';
  if (mins < 60) return `running · ${mins}m`;
  return `running · ${Math.floor(mins / 60)}h ${mins % 60}m`;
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

function ProjectRows({ snapshot, now }: { snapshot: Snapshot; now: number }) {
  if (snapshot.projects.length === 0) {
    return <div className="empty">No projects registered yet.</div>;
  }
  // Mirror of the backend selector's capacity test (presentational
  // only): a `preparing` lane with no running execution while every
  // otherwise-selectable provider is at its slot cap is waiting, not
  // stuck — the next reconciler tick retries automatically.
  const providersById = new Map(snapshot.providers.map((provider) => [provider.id, provider]));
  const selectable = snapshot.models.filter((model) => {
    const provider = providersById.get(model.providerId);
    return model.enabled
      && model.availability !== 'unavailable'
      && model.availability !== 'cooldown'
      && (!model.cooldownUntil || new Date(model.cooldownUntil).getTime() <= now)
      && provider?.health !== 'down';
  });
  const capacityWait = selectable.length > 0 && selectable.every((model) => {
    const provider = providersById.get(model.providerId);
    return provider !== undefined && provider.currentConcurrency >= provider.maxConcurrency;
  });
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
        const intervention = snapshot.interventions.find((item) => item.projectId === project.id);
        const elapsed = currentExecution && ['starting', 'running'].includes(currentExecution.status)
          ? elapsedLabel(currentExecution.startedAt, now)
          : null;
        const waitingForSlot = capacityWait && project.state === 'preparing' && !elapsed;
        return (
          <a className="panel lane-card" key={project.id} href={`#/projects/${project.id}`}>
            <div className="spread">
              <h3>
                <span className={`dot ${stateDot(project.state)}`} />{' '}
                {project.name}
              </h3>
              <span>
                <Badge value={project.state} />{' '}
                {!project.enabled ? <span className="badge" title="Lane master switch is off">⏻ off</span> : null}
              </span>
            </div>
            <p className="small muted lane-card-line">
              {currentTask
                ? `${taskLabel(currentTask)}${currentModel ? ` · ${currentModel.identifier}` : currentExecution ? ` · ${currentExecution.template}` : ''}${elapsed ? ` · ${elapsed}` : ''}${waitingForSlot ? ' · waiting for provider slot' : ''}`
                : `nothing running${waitingForSlot ? ' · waiting for provider slot' : ''}`}
            </p>
            {intervention ? (
              <p className="small lane-card-line">
                <span className="badge bad">⚠ {reasonLabel(intervention.reason)}</span>{' '}
                <span className="muted">needs intervention</span>
              </p>
            ) : null}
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
      {backups.error ? <div className="error small" role="alert">Could not list backups: {backups.error}</div> : null}
      {latest.length === 0 ? (
        <div className="empty">{backups.loading ? 'Loading backups…' : 'No backups yet.'}</div>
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
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
    </section>
  );
}

export function Overview({ snapshot }: { snapshot: Snapshot }) {
  const now = useNow();
  const register = useAction();
  const resume = useAction();
  const [repoPath, setRepoPath] = useState('');
  const [preflightTick, setPreflightTick] = useState(0);
  const preflight = useRequest<{
    ok: boolean;
    at: string;
    checks: Array<{ name: string; ok: boolean; critical: boolean; detail: string }>;
  }>('system.preflight', preflightTick > 0 ? { run: true, tick: preflightTick } : {});
  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">
            Queue, execution, and intervention state from the live socket.
            {snapshot.system.paused ? (
              <>
                {' '}System is paused.
                {snapshot.system.preflight && !snapshot.system.preflight.ok
                  ? ` Preflight failed: ${snapshot.system.preflight.failed.join(', ')}.`
                  : ''}
                {' '}
                <button
                  type="button"
                  className="small-btn"
                  disabled={resume.busy}
                  onClick={() => void resume.run(() => call('system.resume'))}
                >
                  Resume system
                </button>
                {resume.error ? <span className="error small"> {resume.error}</span> : null}
              </>
            ) : ''}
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
            <button
              type="button"
              className="primary"
              onClick={() => {
                const details = document.querySelector<HTMLDetailsElement>('.register-details');
                details?.setAttribute('open', '');
                details?.querySelector<HTMLInputElement>('input')?.focus();
                details?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
            >
              Register your first repository
            </button>
          </div>
        </div>
      ) : (
        <section className="panel">
          <h2>Projects</h2>
          <ProjectRows snapshot={snapshot} now={now} />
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
            let newProjectId: string | undefined;
            void register.run(async () => {
              const created = await call<{ id: string }>('project.register', {
                repoPath: repoPath.trim(),
              });
              newProjectId = created.id;
              return created;
            }).then((ok) => {
              if (ok && newProjectId) {
                setRepoPath('');
                window.location.hash = `#/projects/${newProjectId}`;
              }
            });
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
        {register.error ? <div className="error small" role="alert">{register.error}</div> : null}
        <p className="muted small">
          Portfolio projects sync at startup; use this for any other repo.
          Re-registering the same path updates its detected info.
        </p>
      </details>
      <Interventions items={snapshot.interventions} />
      <section className="panel">
        <div className="spread">
          <h2>Preflight</h2>
          <div className="row">
            {preflight.data ? (
              <>
                <Badge value={preflight.data.ok ? 'passed' : 'blocked'} />
                <span className="muted small">{formatTime(preflight.data.at)}</span>
              </>
            ) : null}
            <button
              type="button"
              disabled={preflight.loading}
              onClick={() => setPreflightTick((value) => value + 1)}
            >
              {preflight.loading ? 'Checking…' : 'Re-run'}
            </button>
          </div>
        </div>
        {preflight.error ? (
          <div className="error small" role="alert">Preflight failed to load: {preflight.error}</div>
        ) : preflight.data ? (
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
        ) : (
          <div className="empty">{preflight.loading ? 'Checking…' : 'No preflight result yet — click Re-run.'}</div>
        )}
      </section>
      <Backups />
    </div>
  );
}
