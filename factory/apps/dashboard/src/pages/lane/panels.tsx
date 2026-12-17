import { useState, type ReactNode } from 'react';
import type { Project, Snapshot, Turn } from '@factory/shared';
import { useAction, useArmed } from '../../hooks';
import { call } from '../../realtime';
import { ArmedButton, Badge, CONTEXT_BLOCK_PERCENT, ErrorNote, formatTime, gaugePercent, gaugeText, StatusNote, turnLabel } from '../../lib';

type Verification = NonNullable<Snapshot['latestVerificationByProject'][string]>;

/**
 * One collapsible section inside the lane's Details disclosure
 * (`.10` R7): closed by default, with the live facts in the summary
 * so closed ≠ uninformed. Every secondary surface renders through
 * this wrapper.
 */
export function PanelSection({ title, summary, children }: {
  title: string;
  summary?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="panel-section"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="panel-section-title">{title}</span>
        {summary ? <span className="muted small">{summary}</span> : null}
      </summary>
      <div className="panel-section-body">{children}</div>
    </details>
  );
}

export function CommitsPanel({
  subject,
  error,
  loading,
  commits,
  runCommits,
  selectedCompleted,
}: {
  subject?: string | null;
  error?: string;
  loading: boolean;
  commits?: string[];
  runCommits?: string[];
  selectedCompleted: boolean;
}) {
  return (
    <div className="stack">
      {subject ? <div className="muted small">Latest commit: {subject}</div> : null}
      <ErrorNote when={error}>{error}</ErrorNote>
      {runCommits?.length ? (
        <div className="row small">
          <span className="muted">From this run:</span>
          {runCommits.map((sha) => <code key={sha}>{sha.slice(0, 7)}</code>)}
        </div>
      ) : selectedCompleted ? (
        <div className="muted small">This run made no commit (clean/no-change, or recorded before per-run tracking).</div>
      ) : null}
      {loading && !commits?.length
        ? <div className="empty">Loading commits…</div>
        : commits?.length ? (
          <table>
            <thead><tr><th>Commit</th><th>Subject</th></tr></thead>
            <tbody>
              {commits.map((line, index) => {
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
    </div>
  );
}

export function VerificationPanel({
  verification,
  busy,
  onRunNow,
  viewedTurnId,
}: {
  verification?: Verification;
  busy: boolean;
  onRunNow: () => void;
  viewedTurnId?: string | null;
}) {
  return (
    <div className="stack">
      <div className="row">
        <Badge value={verification?.status ?? 'none'} label={verification?.status ?? 'no run yet'} />
        {verification ? (
          <span className="muted small">
            {verification.trigger} · {formatTime(verification.endedAt ?? verification.startedAt)}
            {viewedTurnId && verification.turnId === viewedTurnId
              ? ' · for the viewed turn'
              : ' · latest for this project (may not match the latest turn)'}
          </span>
        ) : null}
        <button
          disabled={busy || verification?.status === 'running'}
          title={verification?.status === 'running'
            ? 'Verification is already running'
            : 'Force a fresh verification run now'}
          onClick={onRunNow}
        >
          Run verification now
        </button>
      </div>
      {verification ? (
        verification.summary?.suites.length ? (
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
        )
      ) : <div className="empty">No verification has run.</div>}
    </div>
  );
}

export type GitStatus = {
  branch: string | null;
  dirty: boolean;
  dirtyFiles: string[];
  head: { shortSha: string | null; subject: string | null; committedAt: string | null };
};

function UnregisterSection({ projectId }: { projectId: string }) {
  const action = useAction();
  const armed = useArmed();
  return (
    <div className="stack">
      <h4>Unregister</h4>
      <p className="muted small">
        Remove this project. Turns, executions, and history are deleted.
        The repository and its branches are not touched.
      </p>
      <ArmedButton
        armed={armed}
        busy={action.busy}
        className="danger"
        label="Unregister project"
        confirmLabel="Confirm unregister"
        title="Unregister this project from the factory"
        confirmTitle="Click again to unregister this project (repo files are not touched)"
        onConfirm={() => {
          void action.run(() => call('project.delete', { id: projectId }))
            .then((ok) => {
              if (ok) window.location.hash = '#/';
            });
        }}
      />
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </div>
  );
}

export function ProjectPanel({
  project,
  git,
  gitError,
  verification,
  done,
  total,
  currentTurn,
  modelIdentifier,
  sessionId,
  snapshot,
}: {
  project: Project;
  git?: GitStatus;
  gitError?: string;
  verification?: Verification;
  done: number;
  total: number;
  currentTurn?: Turn;
  modelIdentifier?: string;
  sessionId?: string | null;
  snapshot: Snapshot;
}) {
  const rows: Array<[string, ReactNode] | null> = [
    ['Progress', `${done}/${total} tasks done`],
    ['Now', currentTurn ? turnLabel(currentTurn) : '—'],
    ['Model', modelIdentifier ?? '—'],
    sessionId ? ['OpenCode session', <span title="Continue this exact session in a terminal tab">{sessionId}</span>] : null,
    ['Branch', <span title={git?.dirtyFiles.join('\n') || undefined}>{git ? `${git.branch ?? '(detached)'} · ${git.dirty ? `${git.dirtyFiles.length} dirty files` : 'clean'}` : '—'}</span>],
    gitError ? ['Git status error', <span className="error">{gitError}</span>] : null,
    ['Last commit', git?.head.shortSha ? `${git.head.shortSha} ${git.head.subject ?? ''}` : '—'],
    ['Tests', verification ? `${verification.status} · ${formatTime(verification.endedAt ?? verification.startedAt)}` : 'no run yet'],
    project.lastError ? ['Last error', <span className="error">{project.lastError}</span>] : null,
    ['Language', `${project.language ?? 'unknown'} · ${project.packageManager ?? 'no pkg mgr'}`],
    ['Repository', <span title={project.repoPath}>{project.repoPath}</span>],
    ['Created', formatTime(project.createdAt)],
    ['Updated', formatTime(project.updatedAt)],
  ];
  return (
    <div className="stack">
      {rows.filter((row): row is [string, ReactNode] => row !== null).map(([label, value]) => (
        <div className="kv" key={label}><span>{label}</span><span>{value}</span></div>
      ))}
      <ModelPreferences project={project} snapshot={snapshot} />
      <LaneSwitch project={project} />
      <UnregisterSection projectId={project.id} />
    </div>
  );
}

function ModelPreferences({ project, snapshot }: { project: Project; snapshot: Snapshot }) {
  const action = useAction();
  const [prefs, setPrefs] = useState<string[]>(project.config.modelPreferences ?? []);
  const [showEditor, setShowEditor] = useState(false);
  const enabledModels = snapshot.models.filter((m) => m.enabled);

  const save = async () => {
    const ok = await action.run(() => call('project.update', { id: project.id, modelPreferences: prefs }));
    if (ok) { setShowEditor(false); }
  };

  return (
    <details className="model-prefs" open={showEditor} onToggle={(e) => setShowEditor(e.currentTarget.open)}>
      <summary className="small muted">
        Model preferences
        {prefs.length > 0 ? ` ({prefs.join(', ')})` : ' (auto — first available)'}
      </summary>
      <div className="stack" style={{ marginTop: '0.5rem' }}>
        {prefs.length === 0 ? (
          <span className="muted small">No preferences set — selector uses priority order of all enabled, available models.</span>
        ) : (
          <ul className="pref-list">
            {prefs.map((identifier, index) => (
              <li key={identifier} className="row">
                <span className="small">{index + 1}.</span>
                <span className="small" style={{ fontFamily: 'monospace' }}>{identifier}</span>
                <button
                  type="button"
                  className="ghost small"
                  disabled={action.busy}
                  onClick={() => setPrefs(prefs.filter((_, i) => i !== index))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        {showEditor && (
          <div className="pref-editor">
            <label className="row" style={{ gap: '0.5rem', alignItems: 'center' }}>
              <span className="muted small">Add model:</span>
              <select
                value=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (val && !prefs.includes(val)) setPrefs([...prefs, val]);
                  e.target.value = '';
                }}
              >
                <option value="">— select an enabled model —</option>
                {enabledModels.map((model) => (
                  <option key={model.id} value={model.identifier} disabled={prefs.includes(model.identifier)}>
                    {model.displayName || model.identifier} ({model.providerId.slice(0, 8)}…)
                  </option>
                ))}
              </select>
            </label>
            <button
              className="primary small"
              disabled={action.busy}
              onClick={save}
            >
              Save
            </button>
            <ErrorNote when={action.error}>Save failed: {action.error}</ErrorNote>
          </div>
        )}
      </div>
    </details>
  );
}
function LaneSwitch({ project }: { project: Project }) {
  const action = useAction();
  return (
    <div className="stack">
      <div className="kv">
        <span>Lane</span>
        <span>
          <button
            type="button"
            className={project.enabled ? undefined : 'switch-on'}
            disabled={action.busy}
            aria-pressed={project.enabled}
            title={project.enabled
              ? 'Disable this lane (master switch): stops its current run and parks it until re-enabled'
              : 'Enable this lane (master switch): allows runs again once the lane is resumed or started'}
            onClick={() => void action.run(() => call('project.setEnabled', {
              id: project.id,
              enabled: !project.enabled,
            }))}
          >
            {project.enabled ? 'Turn lane off' : 'Turn lane on'}
          </button>
        </span>
      </div>
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </div>
  );
}

/**
 * Session section (`.8` §3/S4 facts, `.9` R4 placement): the lane
 * thread's facts — current session, branch list with switch
 * (adopt either direction), model/agent, context numbers,
 * orphaned-session remedy, adopt-by-id, and Wrap up & hand off
 * (`.8` S5: agent turn below the red threshold, factory-synthetic
 * at ≥90%). Export rides a later slice.
 */
export function SessionPanel({
  project,
  modelIdentifier,
  agentLabel,
  allowModelChangeInSession,
}: {
  project: Project;
  modelIdentifier?: string;
  agentLabel?: string;
  allowModelChangeInSession: boolean;
}) {
  const action = useAction();
  const [adoptText, setAdoptText] = useState('');
  const [notice, setNotice] = useState('');
  const session = project.meta.session;
  const current = session?.currentSessionId;
  const gauge = gaugeText(session);
  const percent = gaugePercent(session);
  const synthetic = percent !== undefined && percent >= CONTEXT_BLOCK_PERCENT;
  const wrapUp = () => {
    setNotice('');
    void action.run(async () => {
      const result = await call<{ mode: string; file?: string }>('turn.wrapUp', {
        id: project.id,
        ...(synthetic ? { forceSynthetic: true } : {}),
      });
      setNotice(result.mode === 'synthetic'
        ? `Handoff written to ${result.file ?? 'the next plan file'} — session ended, Fresh turn queued on it.`
        : 'Wrap-up turn queued in this session — when it completes, the session ends and a Fresh turn is seeded on the next plan file.');
    });
  };
  const adopt = (sessionId: string) => {
    const id = sessionId.trim();
    if (!id) return;
    void action.run(() => call('session.adopt', { id: project.id, sessionId: id }))
      .then((ok) => { if (ok) setAdoptText(''); });
  };
  const short = (id: string) => (id.length > 12 ? `${id.slice(0, 12)}…` : id);
  return (
    <div className="stack">
      <div className="kv">
        <span>Current session</span>
        <span title={current ?? undefined}>{current ?? 'none — first dispatch starts Fresh'}</span>
      </div>
      <div className="kv">
        <span>Context</span>
        <span>
          {gauge ?? 'no reading yet'}
          {session?.contextTokens !== undefined && !session.contextLimit
            ? <span className="muted small"> · limit unknown for this model — absolute tokens only</span>
            : null}
        </span>
      </div>
      <div className="kv">
        <span>Session model</span>
        <span>{session?.lastModelIdentifier ?? modelIdentifier ?? '—'}</span>
      </div>
      <div className="kv">
        <span>Agent</span>
        <span>{agentLabel ?? '—'}</span>
      </div>
      <div className="kv">
        <span>Model change in session</span>
        <span>{allowModelChangeInSession ? 'allowed (global)' : 'Fork on model change (global)'}</span>
      </div>
      {session?.orphanedSessionId ? (
        <div className="kv">
          <span>Orphaned session</span>
          <span>
            <span title={session.orphanedSessionId}>{short(session.orphanedSessionId)}</span>{' '}
            <span className="muted small">(repo moved)</span>{' '}
            <button
              type="button"
              className="small-btn"
              disabled={action.busy}
              title="Point this lane back at the orphaned session"
              onClick={() => adopt(session.orphanedSessionId!)}
            >
              Adopt
            </button>
          </span>
        </div>
      ) : null}
      {(session?.branches?.length ?? 0) > 0 ? (
        <div className="session-branches">
          <div className="muted small">Branches</div>
          {session!.branches!.map((branch) => (
            <div className="kv" key={branch.sessionId}>
              <span title={branch.sessionId}>
                {short(branch.sessionId)}
                {branch.parentSessionId
                  ? <span className="muted small"> from {short(branch.parentSessionId)}</span>
                  : null}
              </span>
              <span>
                <span className="muted small">
                  {branch.modelIdentifier ? `${branch.modelIdentifier} · ` : ''}
                  {formatTime(branch.at)}
                </span>{' '}
                {branch.sessionId === current ? (
                  <span className="badge run">current</span>
                ) : (
                  <button
                    type="button"
                    className="small-btn"
                    disabled={action.busy}
                    title="Make this branch the lane's current session (Continue then follows it)"
                    onClick={() => adopt(branch.sessionId)}
                  >
                    Switch
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="row session-wrapup">
        <button
          type="button"
          className="primary"
          disabled={action.busy || !current}
          title={!current
            ? 'No live session to wrap up — the next dispatch starts Fresh'
            : synthetic
              ? 'Session nearly full: Factory writes the handoff from recorded facts (no model call), ends the session, and queues a Fresh turn on the next plan file'
              : 'Queue a wrap-up turn in this session: the agent collects remaining work into the next plan file (TODO<N+1>.md), then a Fresh turn continues there'}
          onClick={wrapUp}
        >
          {synthetic ? 'Wrap up & hand off (synthetic)' : 'Wrap up & hand off'}
        </button>
        <span className="muted small">
          {synthetic
            ? 'Context ≥90% — the agent wrap-up may not fit; synthetic handoff writes facts only.'
            : 'Ends this session cleanly and continues Fresh from the plan files.'}
        </span>
      </div>
      <StatusNote when={notice && !action.error}>{notice}</StatusNote>
      <details className="session-adopt-details">
        <summary className="small muted">Adopt an existing session</summary>
        <form
          className="session-adopt row"
          onSubmit={(event) => {
            event.preventDefault();
            adopt(adoptText);
          }}
        >
          <input
            aria-label="Session id to adopt"
            style={{ flex: '1 1 12rem' }}
            placeholder="Adopt by session id, e.g. ses_…"
            value={adoptText}
            onChange={(event) => setAdoptText(event.target.value)}
          />
          <button type="submit" disabled={action.busy || !adoptText.trim()}>Adopt session</button>
        </form>
        <p className="muted small session-adopt-warn">
          Adopting points this lane at that thread — make sure no other lane or terminal
          is writing to it (one writer per session).
        </p>
      </details>
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </div>
  );
}
