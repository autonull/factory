import type { Snapshot } from '@factory/shared';
import { Badge, formatTime, statusTone } from '../../lib';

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
      {error ? <div className="error small" role="alert">{error}</div> : null}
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
  viewedTaskId,
}: {
  verification?: Verification;
  busy: boolean;
  onRunNow: () => void;
  viewedTaskId?: string | null;
}) {
  return (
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
            {viewedTaskId && verification.taskId === viewedTaskId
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
  );
}
