import { ACTIVE_EXEC_STATUSES, type Execution, type Model, type Turn } from '@factory/shared';
import { Badge, ErrorNote, formatDurationMs, formatTime, modelForExecution, turnLabel } from '../../lib';
import { OutputPanel } from './OutputPanel';
import { ExecutionPicker } from './panels';

/**
 * Turn transcript (`.8` §3 scrollback, `.9` R2 cards): one block per
 * execution — the operator's prompt line, a labeled fact row
 * (duration/commits/tests/model/agent/session), and streamed
 * output for the viewed turn only (single-expansion is
 * load-bearing: only one OutputPanel subscribes at a time). The
 * jump-to-turn select appears only past a screenful of turns.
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
          const facts: Array<[string, string]> = [];
          if (execution.durationMs != null) facts.push(['Duration', formatDurationMs(execution.durationMs)]);
          if (commits?.length) facts.push(['Commits', String(commits.length)]);
          if (verificationTurnId && execution.turnId === verificationTurnId && verificationStatus) {
            facts.push(['Tests', verificationStatus]);
          }
          if (model?.identifier) facts.push(['Model', model.identifier]);
          if (execution.agent) facts.push(['Agent', execution.agent]);
          if (execution.meta.dispatch) facts.push(['Session', execution.meta.dispatch]);
          if (execution.meta.flavor) facts.push(['Type', execution.meta.flavor]);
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
                title={expanded ? 'Hide this turn’s output' : 'Show this turn’s output'}
                onClick={() => onSelect(execution.id)}
              >
                <span className="turn-prompt">
                  <span className="muted">You:</span>{' '}
                  {turn ? turnLabel(turn) : execution.template}
                </span>
                {execution.id === currentId && running ? <span className="badge run">live</span> : null}
                <span className="muted small">{formatTime(execution.startedAt)}</span>
                <span className="muted small turn-toggle">{expanded ? 'Hide output' : 'Show output'}</span>
              </button>
              <div className="turn-facts">
                <Badge value={execution.status} />
                {facts.map(([label, value]) => (
                  <span className="fact" key={label}>
                    <span className="fact-k">{label}</span>{' '}{value}
                  </span>
                ))}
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
