import { useState, type ReactNode } from 'react';
import type { Execution, Project, Snapshot, Turn } from '@factory/shared';
import { useAction } from '../../hooks';
import { call } from '../../realtime';
import { Badge, CONTEXT_BLOCK_PERCENT, ErrorNote, formatTime, gaugePercent, gaugeText, StatusNote, turnLabel } from '../../lib';

type Verification = NonNullable<Snapshot['latestVerificationByProject'][string]>;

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
    <details className="panel lane-details">
      <summary>
        <span>
          ⎇ Commits{subject ? `: ${subject}` : ''}
        </span>
      </summary>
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
    </details>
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
    <details className="panel lane-details">
      <summary>
        <span className="row">
          ✓ Verification
          {verification ? (
            <>
              <Badge value={verification.status} />
              <span className="muted small">{formatTime(verification.endedAt ?? verification.startedAt)}</span>
            </>
          ) : <span className="muted small">no run yet</span>}
        </span>
        <button
          disabled={busy || verification?.status === 'running'}
          title={verification?.status === 'running'
            ? 'Verification is already running'
            : 'Force a fresh verification run now'}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRunNow();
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
            {viewedTurnId && verification.turnId === viewedTurnId
              ? <span className="muted small">for the viewed turn</span>
              : <span className="muted small">latest for this project (may not match the latest turn)</span>}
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
  );
}

export type GitStatus = {
  branch: string | null;
  dirty: boolean;
  dirtyFiles: string[];
  head: { shortSha: string | null; subject: string | null; committedAt: string | null };
};

/** Jump-to-turn select (`.8` §3): rendered by the transcript only
 * when turns exceed a screenful. Load errors are the caller's to show. */
export function ExecutionPicker({
  executions,
  selectedId,
  onSelect,
  turns,
}: {
  executions: Execution[];
  selectedId?: string;
  onSelect: (id: string) => void;
  turns: Turn[];
}) {
  const turnById = new Map(turns.map((turn) => [turn.id, turn]));
  return (
    <select
      className="execution-picker"
      aria-label="Jump to turn"
      title="Jump to turn"
      value={selectedId ?? ''}
      onChange={(event) => onSelect(event.target.value)}
    >
      {executions.map((execution) => {
        const turn = execution.turnId ? turnById.get(execution.turnId) : undefined;
        return (
          <option key={execution.id} value={execution.id}>
            {formatTime(execution.startedAt)} · {turn ? turnLabel(turn) : execution.template} · {execution.status === 'completed' ? 'done' : execution.status}
          </option>
        );
      })}
    </select>
  );
}

export function TabDetailsPanel({
  project,
  git,
  gitError,
  verification,
  done,
  total,
  currentTurn,
  modelIdentifier,
  sessionId,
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
}) {
  const rows: Array<[string, ReactNode] | null> = [
    ['Progress', `${done}/${total} turns done`],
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
    <details className="panel lane-details">
      <summary>▤ Tab details</summary>
      {rows.filter((row): row is [string, ReactNode] => row !== null).map(([label, value]) => (
        <div className="kv" key={label}><span>{label}</span><span>{value}</span></div>
      ))}
    </details>
  );
}

/**
 * Session disclosure (`.8` §3, S4): the lane thread's facts — current
 * session, branch list with switch (adopt either direction), model/
 * agent, context numbers, orphaned-session remedy, adopt-by-id,
 * and Wrap up & hand off (`.8` S5: agent turn below the red
 * threshold, factory-synthetic at ≥90%). Export rides a later slice.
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
    <details className="panel lane-details session-details">
      <summary>
        <span>
          Session{current ? <> — <strong>{short(current)}</strong></> : ' — none yet'}
          {gauge ? <span className="muted small"> · {gauge}</span> : null}
        </span>
      </summary>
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
      <ErrorNote when={action.error}>{action.error}</ErrorNote>
    </details>
  );
}
