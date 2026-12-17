import { useRef, useState } from 'react';
import { ACTIVE_EXEC_STATUSES, type BackupInfo, type Snapshot } from '@factory/shared';
import { useAction, useDisclosure, useNow, useRequest } from '../hooks';
import { call } from '../realtime';
import { Badge, ErrorNote, formatAgo, formatTime, laneHref, modelForExecution, reasonLabel, stateDot, turnLabel } from '../lib';
import { hasCapacityWait } from '../capacity';
import { Interventions } from '../components/Interventions';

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
  const turns = Object.values(snapshot.turnsByProject).flat();
  const pending = turns.filter((turn) => turn.status === 'pending').length;
  const active = snapshot.executions.filter((execution) => ACTIVE_EXEC_STATUSES.includes(execution.status)).length;

  return (
    <div className="stats">
      <div className="stat"><span>{snapshot.projects.length}</span> projects</div>
      <div className="stat"><span>{pending}</span> queued</div>
      <div className="stat"><span>{active}</span> running</div>
      <div className="stat"><span>{snapshot.interventions.length}</span> interventions</div>
    </div>
  );
}

function Progress({ percent, label, title }: { percent: number; label: string; title?: string }) {
  return (
    <div className="progress" title={title ?? label}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function ProjectRows({ snapshot, now }: { snapshot: Snapshot; now: number }) {
  if (snapshot.projects.length === 0) {
    return <div className="empty">No projects registered yet.</div>;
  }
  const capacityWait = hasCapacityWait(snapshot, now);
  return (
    <div className="lane-cards">
      {snapshot.projects.map((project) => {
        const turns = snapshot.turnsByProject[project.id] ?? [];
        const done = turns.filter((turn) => turn.status === 'completed').length;
        const queued = turns.filter((turn) => turn.status === 'pending').length;
        const currentTurn = turns.find((turn) => turn.id === project.currentTurnId);
        const currentExecution = snapshot.executions.find(
          (execution) => execution.id === project.currentExecutionId,
        );
        const currentModel = modelForExecution(snapshot.models, currentExecution);
        const nextTurn = turns
          .filter((turn) => turn.status === 'pending')
          .toSorted((a, b) => a.queuePosition - b.queuePosition)[0];
        const planTurn = currentTurn?.kind === 'todo'
          ? currentTurn
          : turns.filter((turn) => turn.kind === 'todo' && turn.status === 'pending')
            .toSorted((a, b) => a.queuePosition - b.queuePosition)[0]
            ?? turns.filter((turn) => turn.kind === 'todo')
              .toSorted((a, b) => new Date(b.updatedAt ?? 0).getTime()
                - new Date(a.updatedAt ?? 0).getTime())[0];
        const planProgress = planTurn?.meta.progress;
        const feedback = planTurn?.meta.feedback;
        const verification = snapshot.latestVerificationByProject[project.id];
        const intervention = snapshot.interventions.find((item) => item.projectId === project.id);
        const elapsed = currentExecution && ACTIVE_EXEC_STATUSES.includes(currentExecution.status)
          ? elapsedLabel(currentExecution.startedAt, now)
          : null;
        const waitingForSlot = capacityWait && project.state === 'preparing' && !elapsed;
        return (
          <a className="panel lane-card" key={project.id} href={laneHref(project.id)}>
            <div className="spread">
              <h3>
                <span className={`dot ${stateDot(project.state)}`} />{' '}
                {project.name}
              </h3>
              <span>
                <Badge value={project.state} />{' '}
                {project.state === 'paused' ? <span className="badge paused-badge" title="Project is paused">⏸ paused</span> : null}
                {!project.enabled ? <span className="badge" title="Lane master switch is off">off</span> : null}
              </span>
            </div>
            <p className="small muted lane-card-line">
              {currentTurn
                ? `${turnLabel(currentTurn)}${currentModel ? ` · ${currentModel.identifier}` : currentExecution ? ` · ${currentExecution.template}` : ''}${elapsed ? ` · ${elapsed}` : ''}${waitingForSlot ? ' · waiting for provider slot' : ''}`
                : `nothing running${waitingForSlot ? ' · waiting for provider slot' : ''}`}
            </p>
            {intervention ? (
              <p className="small lane-card-line">
                <Badge value="blocked" label={reasonLabel(intervention.reason)} />{' '}
                <span className="muted">needs intervention</span>
              </p>
            ) : null}
            <p className="small muted lane-card-line">
              {nextTurn ? `next: ${turnLabel(nextTurn)}` : 'queue empty'}
              {verification ? <> · tests <Badge value={verification.status} /></> : null}
            </p>
            {planTurn && planProgress !== undefined ? (
              <p className="small muted lane-card-line">
                {turnLabel(planTurn)} · {planProgress}% complete
              </p>
            ) : null}
            {feedback ? (
              <p className="small muted lane-card-line" title={feedback}>
                feedback: {feedback}
              </p>
            ) : null}
            <div className="row spread small muted">
              <span>{done}/{turns.length} done · {queued} queued</span>
              <span title={formatTime(project.updatedAt)}>{formatAgo(project.updatedAt, now)}</span>
            </div>
            <Progress
              percent={planProgress ?? (turns.length === 0 ? 0 : Math.round((done / turns.length) * 100))}
              label={planTurn && planProgress !== undefined
                ? `Plan progress for ${turnLabel(planTurn)}`
                : 'Tasks done'}
              title={planTurn && planProgress !== undefined
                ? `${turnLabel(planTurn)} · ${planProgress}% complete`
                : `${done}/${turns.length} done`}
            />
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
  // Collapsed at rest; a fresh backup opens the panel (useDisclosure).
  const disclosure = useDisclosure(Boolean(last));

  return (
    <details
      className="panel lane-details"
      open={disclosure.open}
      onToggle={disclosure.onToggle}
    >
      <summary>
        <span className="row">
          <span className="summary-title">Backups</span>
          {backups.data ? (
            <span className="muted small">
              {backups.data.length === 0
                ? 'none yet'
                : `${backups.data.length} saved · latest ${formatTime(backups.data[0]!.createdAt)}`}
            </span>
          ) : null}
        </span>
        <button
          disabled={action.busy}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void action.run(async () => {
              const result = await call<{ name: string; bytes: number }>('system.backup');
              setLast(result);
              setTick((value) => value + 1);
            });
          }}
        >
          Back up now
        </button>
      </summary>
      {last ? (
        <p className="muted small">
          Created {last.name} ({Math.round(last.bytes / 1024)} KB).
        </p>
      ) : null}
      <ErrorNote when={backups.error}>Could not list backups: {backups.error}</ErrorNote>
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
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </details>
  );
}

function Preflight() {
  const [tick, setTick] = useState(0);
  const preflight = useRequest<{
    ok: boolean;
    at: string;
    checks: Array<{ name: string; ok: boolean; critical: boolean; detail: string }>;
  }>('system.preflight', tick > 0 ? { run: true, tick } : {});
  const data = preflight.data;
  const warnings = data?.checks.filter((check) => !check.ok && !check.critical).length ?? 0;
  // Passing preflight is background noise once checked — collapse it and
  // keep the verdict in the summary; failures (or a load error) open.
  const disclosure = useDisclosure(Boolean(preflight.error || (data && !data.ok)));
  return (
    <details
      className="panel lane-details"
      open={disclosure.open}
      onToggle={disclosure.onToggle}
    >
      <summary>
        <span className="row">
          <span className="summary-title">Preflight</span>
          {data ? (
            <>
              <Badge value={data.ok ? 'passed' : 'blocked'} />
              <span className="muted small">
                {data.checks.length} checks{warnings ? ` · ${warnings} warning${warnings === 1 ? '' : 's'}` : ''} · {formatTime(data.at)}
              </span>
            </>
          ) : null}
        </span>
        <button
          type="button"
          disabled={preflight.loading}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setTick((value) => value + 1);
          }}
        >
          {preflight.loading ? 'Checking…' : 'Re-run'}
        </button>
      </summary>
      {preflight.error ? (
        <ErrorNote when={preflight.error}>Preflight failed to load: {preflight.error}</ErrorNote>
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
    </details>
  );
}

export function Overview({ snapshot }: { snapshot: Snapshot }) {
  const now = useNow();
  const register = useAction();
  const resume = useAction();
  const [repoPath, setRepoPath] = useState('');
  const [inspectPath, setInspectPath] = useState<string>('');
  const registerDetailsRef = useRef<HTMLDetailsElement>(null);

  const inspect = useRequest<{
    name?: string;
    language?: string;
    packageManager?: string;
    isGitRepo: boolean;
    hasPackageJson: boolean;
  }>('project.inspectPath', { repoPath: inspectPath }, Boolean(inspectPath));

  return (
    <div className="stack">
      {snapshot.system.paused && (
        <div className="pause-banner" role="alert">
          <span className="pause-banner-icon">⏸</span>
          <span>
            System is paused — queued work will not run until resumed.
            {snapshot.system.preflight && !snapshot.system.preflight.ok
              ? ` Preflight failed: ${snapshot.system.preflight.failed.join(', ')}.`
              : ''}
          </span>
          <button
            type="button"
            className="small-btn"
            disabled={resume.busy}
            onClick={() => void resume.run(() => call('system.resume'))}
          >
            Resume system
          </button>
          {resume.error ? <span className="error small"> {resume.error}</span> : null}
        </div>
      )}
      <header className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">Queue, execution, and intervention state from the live socket.</p>
        </div>
      </header>
      {snapshot.projects.length > 0 ? <Stats snapshot={snapshot} /> : null}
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
                const details = registerDetailsRef.current;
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
        <section className="stack">
          <h2 className="summary-title">Projects</h2>
          <ProjectRows snapshot={snapshot} now={now} />
        </section>
      )}
      <details ref={registerDetailsRef} className="panel lane-details register-details">
        <summary>
          <span>+ Register a repository</span>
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
                const recent = JSON.parse(localStorage.getItem('factory.recentPaths') ?? '[]');
                const updated = [repoPath.trim(), ...recent.filter((p: string) => p !== repoPath.trim())].slice(0, 5);
                localStorage.setItem('factory.recentPaths', JSON.stringify(updated));
                setRepoPath('');
                window.location.hash = laneHref(newProjectId);
              }
            });
          }}
        >
          <div className="stack" style={{ width: '100%' }}>
            <div className="row" style={{ width: '100%', alignItems: 'flex-start' }}>
              <input
                value={repoPath}
                onChange={(event) => setRepoPath(event.target.value)}
                placeholder="/home/me/some-repo — the path you open in terminal tabs"
                aria-label="Repository path"
                list="recent-paths"
                style={{ flex: 1 }}
              />
              <datalist id="recent-paths">
                {JSON.parse(localStorage.getItem('factory.recentPaths') ?? '[]').map((p: string, i: number) => (
                  <option key={i} value={p} />
                ))}
              </datalist>
              <button type="submit" className="primary" disabled={register.busy || !repoPath.trim()}>Register</button>
            </div>
            {repoPath.trim() && (
              <div className="stack" style={{ marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="small-btn"
                  onClick={() => { setInspectPath(repoPath.trim()); }}
                  disabled={register.busy || inspect.loading}
                >
                  {inspect.loading ? 'Inspecting…' : 'Preview detected info'}
                </button>
                {inspect.data && (
                  <div className="stack" style={{ marginTop: '0.5rem' }}>
                    <div className="kv">
                      <span>Name</span><span>{inspect.data.name ?? '(unknown)'}</span>
                    </div>
                    <div className="kv">
                      <span>Language</span><span>{inspect.data.language ?? '(unknown)'}</span>
                    </div>
                    <div className="kv">
                      <span>Package manager</span><span>{inspect.data.packageManager ?? '(none)'}</span>
                    </div>
                    <div className="kv">
                      <span>Git repo</span><span>{inspect.data.isGitRepo ? '✓' : '✕'}</span>
                    </div>
                    <div className="kv">
                      <span>package.json</span><span>{inspect.data.hasPackageJson ? '✓' : '✕'}</span>
                    </div>
                  </div>
                )}
                {inspect.error && (
                  <ErrorNote when={true}>{inspect.error}</ErrorNote>
                )}
              </div>
            )}
          </div>
        </form>
        <ErrorNote when={register.error && !repoPath.trim()}>{register.error}</ErrorNote>
        <p className="muted small">
          Portfolio projects sync at startup; use this for any other repo.
          Re-registering the same path updates its detected info.
        </p>
      </details>
      <Interventions items={snapshot.interventions} />
      <Preflight />
      <Backups />
    </div>
  );
}
