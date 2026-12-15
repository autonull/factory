import type { Execution, Project, Snapshot, Task } from '@factory/shared';
import { Badge, ErrorNote, formatTime, statusTone, taskLabel } from '../../lib';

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

export type GitStatus = {
  branch: string | null;
  dirty: boolean;
  dirtyFiles: string[];
  head: { shortSha: string | null; subject: string | null; committedAt: string | null };
};

export function ExecutionPicker({
  executions,
  selectedId,
  onSelect,
  tasks,
  historyError,
  linkedError,
  linkedId,
}: {
  executions: Execution[];
  selectedId?: string;
  onSelect: (id: string) => void;
  tasks: Task[];
  historyError?: string;
  linkedError?: string;
  linkedId?: string;
}) {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  return (
    <>
      <select
        className="execution-picker"
        aria-label="Viewing execution"
        title="Viewing execution"
        value={selectedId ?? ''}
        onChange={(event) => onSelect(event.target.value)}
      >
        {executions.map((execution) => {
          const task = execution.taskId ? taskById.get(execution.taskId) : undefined;
          return (
            <option key={execution.id} value={execution.id}>
              {formatTime(execution.startedAt)} · {task ? taskLabel(task) : execution.template} · {execution.status === 'completed' ? 'done' : execution.status}
            </option>
          );
        })}
      </select>
      <ErrorNote when={historyError}>Execution history failed to load: {historyError}</ErrorNote>
      <ErrorNote when={linkedError && linkedId}>
        Linked execution could not be loaded ({linkedError}) — showing the current run instead.
      </ErrorNote>
    </>
  );
}

export function TabDetailsPanel({
  project,
  git,
  gitError,
  verification,
  done,
  total,
  currentTask,
  modelIdentifier,
  sessionId,
}: {
  project: Project;
  git?: GitStatus;
  gitError?: string;
  verification?: Verification;
  done: number;
  total: number;
  currentTask?: Task;
  modelIdentifier?: string;
  sessionId?: string | null;
}) {
  return (
    <details className="panel lane-details">
      <summary>▤ Tab details</summary>
      <div className="kv"><span>Progress</span><span>{done}/{total} tasks done</span></div>
      <div className="kv"><span>Now</span><span>{currentTask ? taskLabel(currentTask) : '—'}</span></div>
      <div className="kv"><span>Model</span><span>{modelIdentifier ?? '—'}</span></div>
      {sessionId ? (
        <div className="kv"><span>OpenCode session</span><span title="Continue this exact session in a terminal tab">{sessionId}</span></div>
      ) : null}
      <div className="kv">
        <span>Branch</span>
        <span title={git?.dirtyFiles.join('\n') || undefined}>{git ? `${git.branch ?? '(detached)'} · ${git.dirty ? `${git.dirtyFiles.length} dirty files` : 'clean'}` : '—'}</span>
      </div>
      {gitError ? <div className="kv"><span>Git status error</span><span className="error">{gitError}</span></div> : null}
      <div className="kv">
        <span>Last commit</span>
        <span>{git?.head.shortSha ? `${git.head.shortSha} ${git.head.subject ?? ''}` : '—'}</span>
      </div>
      <div className="kv">
        <span>Tests</span>
        <span>{verification ? `${verification.status} · ${formatTime(verification.endedAt ?? verification.startedAt)}` : 'no run yet'}</span>
      </div>
      {project.lastError ? <div className="kv"><span>Last error</span><span className="error">{project.lastError}</span></div> : null}
      <div className="kv"><span>Language</span><span>{project.language ?? 'unknown'} · {project.packageManager ?? 'no pkg mgr'}</span></div>
      <div className="kv"><span>Repository</span><span title={project.repoPath}>{project.repoPath}</span></div>
      <div className="kv"><span>Created</span><span>{formatTime(project.createdAt)}</span></div>
      <div className="kv"><span>Updated</span><span>{formatTime(project.updatedAt)}</span></div>
    </details>
  );
}
