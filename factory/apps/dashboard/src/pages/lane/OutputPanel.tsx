import { useEffect, useRef, useState, type ReactNode } from 'react';
import { call, realtime } from '../../realtime';
import { useNow } from '../../hooks';
import { useFactoryStore } from '../../store';
import { formatDurationMs } from '../../lib';

export function OutputPanel({
  executionId,
  title = 'Live output',
  modelLabel,
  picker,
  startedAt,
  running = false,
  historical = false,
  durationMs,
  bare = false,
}: {
  executionId?: string;
  title?: string;
  modelLabel?: string;
  picker?: ReactNode;
  startedAt?: Date | string | null;
  running?: boolean;
  historical?: boolean;
  durationMs?: number | null;
  /** Transcript turn blocks render their own header; bare skips the
   * terminal header row (hydrate/pin/streaming behavior unchanged). */
  bare?: boolean;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const [wrap, setWrap] = useState(true);
  const now = useNow(1000, running);
  const elapsedLabel = running && startedAt
    ? `⏱ ${formatDurationMs(now - new Date(startedAt).getTime())}`
    : durationMs != null
      ? `⏱ ${formatDurationMs(durationMs)}`
      : '';
  const output = useFactoryStore((state) => (
    executionId ? state.outputs[executionId] ?? '' : ''
  ));
  const clear = useFactoryStore((state) => state.clearOutput);
  const append = useFactoryStore((state) => state.appendOutput);
  const connection = useFactoryStore((state) => state.connection);
  const [pinned, setPinned] = useState(true);
  const [hydrateError, setHydrateError] = useState<string>();
  const [hydrateRetry, setHydrateRetry] = useState(0);

  // Switching executions starts pinned to the tail (terminal-like).
  useEffect(() => {
    setPinned(true);
    setHydrateError(undefined);
  }, [executionId]);

  // Hydrate by fetching first, subscribing after: live chunks then append
  // after the fetched text instead of interleaving/duplicating. Re-running
  // on reconnect backfills output emitted while disconnected (replayed
  // events at/below the snapshot seq are dropped by the realtime client).
  useEffect(() => {
    if (!executionId) {
      realtime.subscribeExecution(undefined);
      return;
    }
    if (connection !== 'connected') return;
    let cancelled = false;
    void call<{ output: string; truncated?: boolean }>('execution.output', { id: executionId })
      .then((result) => {
        if (cancelled) return;
        setHydrateError(undefined);
        clear(executionId);
        append(executionId, (result.truncated ? '… earlier output omitted …\n' : '') + result.output);
        realtime.subscribeExecution(executionId);
      })
      .catch((failure: Error) => {
        if (!cancelled) setHydrateError(failure.message);
      });
    return () => {
      cancelled = true;
    };
  }, [executionId, connection, clear, append, hydrateRetry]);

  // Navigating away from the lane unsubscribes the live execution:
  // otherwise the server keeps streaming its output into the store
  // for a panel that no longer exists. Remount re-hydrates and
  // resubscribes via the effect above.
  useEffect(() => () => {
    realtime.subscribeExecution(undefined);
  }, []);

  // Follow the tail only while pinned to the bottom; scrolling up to read
  // history unpins instead of being yanked back on every chunk.
  useEffect(() => {
    if (pinned && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [output, pinned]);

  // A finished short output should not hold a live-sized terminal open:
  // shrink to its line count (wrapped visual lines still scroll inside).
  const lineCount = output ? output.split('\n').length : 0;
  const compactHeight = !running && executionId && output
    ? `${Math.min(Math.max(lineCount + 1, 6), 34)}em`
    : undefined;

  const onScrollOutput = () => {
    const pre = preRef.current;
    if (!pre) return;
    setPinned(pre.scrollHeight - pre.scrollTop - pre.clientHeight < 48);
  };
  const jumpToLive = () => {
    setPinned(true);
    requestAnimationFrame(() => {
      if (preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
    });
  };

  return (
    <section className={bare ? 'output-panel' : 'panel output-panel'}>
      {bare ? null : (
      <div className="spread terminal-head">
        <div className="row">
          <h2 style={{ margin: 0, textTransform: 'none' }}>{title}</h2>
          {historical ? <span className="badge neutral">history</span> : null}
          {modelLabel ? <span className="muted small">{modelLabel}</span> : null}
          {elapsedLabel ? <span className="muted small elapsed">{elapsedLabel}</span> : null}
        </div>
        <div className="row terminal-tools">
          {hydrateError ? (
            <span className="row" role="alert">
              <span className="error small">Output failed to load: {hydrateError}</span>
              <button type="button" className="small-btn" onClick={() => setHydrateRetry((value) => value + 1)}>
                Retry
              </button>
            </span>
          ) : null}
          <button
            type="button"
            className="small-btn"
            aria-pressed={wrap}
            title={wrap ? 'Wrapped lines — click for horizontal scroll' : 'Horizontal scroll — click to wrap'}
            onClick={() => setWrap((value) => !value)}
          >
            {wrap ? '↩ Wrapped' : '↔ Scroll'}
          </button>
          {picker ?? <span className="muted small">{executionId ?? 'no execution'}</span>}
        </div>
      </div>
      )}
      {bare && hydrateError ? (
        <span className="row" role="alert">
          <span className="error small">Output failed to load: {hydrateError}</span>
          <button type="button" className="small-btn" onClick={() => setHydrateRetry((value) => value + 1)}>
            Retry
          </button>
        </span>
      ) : null}
      <pre
        ref={preRef}
        style={compactHeight ? { height: compactHeight, minHeight: 0 } : undefined}
        onScroll={onScrollOutput}
        tabIndex={0}
        aria-label="Execution output"
        className={`output${wrap ? '' : ' nowrap'}${executionId ? '' : ' is-empty'}`}
      >
        {output || (!executionId
          ? 'No execution yet — queue work in the prompt line below; live output streams here.'
          : running ? 'Waiting for output…' : 'No output yet.')}
      </pre>
      {!pinned ? (
        <button type="button" className="small-btn jump-live" onClick={jumpToLive}>
          ↓ live
        </button>
      ) : null}
    </section>
  );
}
