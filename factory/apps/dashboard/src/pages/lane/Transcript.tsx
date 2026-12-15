import { ACTIVE_EXEC_STATUSES, type Execution, type Model, type Turn } from '@factory/shared';
import { Badge, ErrorNote, formatDurationMs, formatTime, modelForExecution, turnLabel } from '../../lib';
import { OutputPanel } from './OutputPanel';
import { ExecutionPicker } from './panels';

/**
 * Transcript lane screen (`.8` §3): turns are blocks in one vertical
 * scrollback — prompt line, streamed output (expanded block only),
 * one-line result summary. The execution picker demotes to a
 * jump-to-turn select that appears only past a screenful of turns.
 */
export function Transcript({
  executions,
  turns,
  models,
  selectedId,
  currentId,
  verificationTurnId,
  verificationStatus,
  onSelect,
  historyError,
  linkedError,
  linkedId,
}: {
  /** Ascending chronological order (oldest first). */
  executions: Execution[];
  turns: Turn[];
  models: Model[];
  selectedId?: string;
  currentId?: string;
  verificationTurnId?: string | null;
  verificationStatus?: string;
  onSelect: (id: string) => void;
  historyError?: string;
  linkedError?: string;
  linkedId?: string;
}) {
  const turnById = new Map(turns.map((turn) => [turn.id, turn]));
  const showJump = executions.length > 5;
  return (
    <section className="transcript" aria-label="Turn transcript">
      <ErrorNote when={historyError}>Execution history failed to load: {historyError}</ErrorNote>
      <ErrorNote when={linkedError && linkedId}>
        Linked execution could not be loaded ({linkedError}) — showing the current run instead.
      </ErrorNote>
      {showJump ? (
        <div className="row transcript-jump">
          <span className="muted small">Jump to turn:</span>
          <ExecutionPicker executions={executions} selectedId={selectedId} onSelect={onSelect} turns={turns} />
        </div>
      ) : null}
      {executions.length === 0 ? (
        <section className="panel output-panel transcript-empty">
          <OutputPanel bare />
        </section>
      ) : (
        executions.map((execution) => {
          const turn = execution.turnId ? turnById.get(execution.turnId) : undefined;
          const expanded = execution.id === selectedId;
          const running = ACTIVE_EXEC_STATUSES.includes(execution.status);
          const model = modelForExecution(models, execution);
          const commits = execution.meta.commits ?? turn?.meta.commits;
          const summary = [
            execution.status,
            execution.durationMs != null ? `⏱ ${formatDurationMs(execution.durationMs)}` : undefined,
            commits?.length ? `⎇ ${commits.length} commit${commits.length === 1 ? '' : 's'}` : undefined,
            verificationTurnId && execution.turnId === verificationTurnId && verificationStatus
              ? `tests ${verificationStatus}`
              : undefined,
            model?.identifier ?? undefined,
            execution.agent ?? undefined,
            execution.meta.dispatch ?? undefined,
          ].filter(Boolean).join(' · ');
          return (
            <section
              key={execution.id}
              className={`panel turn-block${expanded ? ' is-expanded' : ''}`}
              data-execution-id={execution.id}
            >
              <button
                type="button"
                className="turn-head"
                aria-expanded={expanded}
                title={expanded ? 'Viewing this turn' : 'View this turn'}
                onClick={() => onSelect(execution.id)}
              >
                <span className="turn-prompt">
                  <span className="muted">▸ You:</span>{' '}
                  {turn ? turnLabel(turn) : execution.template}
                </span>
                {execution.meta.flavor ? <span className="badge neutral">{execution.meta.flavor}</span> : null}
                {execution.id === currentId && running ? <span className="badge run">live</span> : null}
                <span className="muted small">{formatTime(execution.startedAt)}</span>
              </button>
              <div className="turn-summary row">
                <Badge value={execution.status} label={summary} />
              </div>
              {expanded ? (
                <OutputPanel
                  bare
                  executionId={execution.id}
                  running={running}
                  historical={currentId !== undefined && execution.id !== currentId}
                  startedAt={execution.startedAt}
                  durationMs={execution.durationMs}
                />
              ) : null}
            </section>
          );
        })
      )}
    </section>
  );
}
