import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { EventRecord } from '@factory/shared';
import { useRequest } from '../hooks';
import { call } from '../realtime';
import { useFactoryStore } from '../store';
import { Badge, formatTime } from '../lib';

function formatPayload(payload: unknown) {
  if (payload == null) return '—';
  if (typeof payload === 'string') {
    return payload.length > 220 ? `${payload.slice(0, 220)}…` : payload;
  }
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const str = (key: string) => (typeof record[key] === 'string' ? record[key] : undefined);
    if (str('chunk')) {
      const text = str('chunk')!.replace(/\s+/g, ' ').trim();
      return text.length > 220 ? `${text.slice(0, 220)}…` : text;
    }
    if (str('from') && str('to')) return `${str('from')} → ${str('to')}`;
    if (str('status')) return str('exitCode') !== undefined ? `${str('status')} · exit ${String(record.exitCode)}` : str('status')!;
    if (str('template') && str('model')) return `${str('template')} · ${str('model')}`;
    if (str('reason')) return str('reason')!;
  }
  const text = JSON.stringify(payload);
  return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}

export function ActivityPage() {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const projectNames = useMemo(
    () => new Map((snapshot?.projects ?? []).map((project) => [project.id, project.name])),
    [snapshot],
  );
  const [search, setSearch] = useState('');
  const [projectId, setProjectId] = useState('');
  const [level, setLevel] = useState('');
  const [type, setType] = useState('');
  const [older, setOlder] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const deferred = useDeferredValue(search.trim());
  const filters = useMemo(() => ({
    ...(deferred ? { search: deferred } : {}),
    ...(projectId ? { projectId } : {}),
    ...(level ? { level } : {}),
    ...(type.trim() ? { type: type.trim() } : {}),
  }), [deferred, projectId, level, type]);
  const request = useRequest<EventRecord[]>('event.list', {
    ...filters,
    limit: 200,
  });
  const events = [...(request.data ?? []), ...older];

  useEffect(() => {
    setOlder([]);
    setExhausted(false);
    setLoadError(undefined);
  }, [filters]);

  const loadOlder = async () => {
    const last = events.at(-1);
    if (!last || loading) return;
    setLoading(true);
    setLoadError(undefined);
    try {
      const page = await call<EventRecord[]>('event.list', {
        ...filters,
        before: last.id,
        limit: 200,
      });
      setOlder((current) => [...current, ...page]);
      if (page.length < 200) setExhausted(true);
    } catch (failure) {
      setLoadError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Activity</h1>
          <p className="muted">Append-only event history, newest first.</p>
        </div>
      </header>
      <section className="panel">
        <div className="queue-add activity-filters">
          <input
            placeholder="Search type or payload"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select
            aria-label="Project"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">all projects</option>
            {(snapshot?.projects ?? []).map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
          <input
            placeholder="Event type"
            value={type}
            onChange={(event) => setType(event.target.value)}
          />
          <select value={level} onChange={(event) => setLevel(event.target.value)}>
            <option value="">all levels</option>
            <option value="debug">debug</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
          </select>
        </div>
        {request.error ? <div className="error small">{request.error}</div> : null}
        {events.length === 0 ? (
          <div className="empty">No events match.</div>
        ) : (
          <table>
            <thead>
              <tr><th>Time</th><th>Level</th><th>Type</th><th>Project</th><th>Payload</th></tr>
            </thead>
            <tbody>
              {events.map((event) => {
                const projectName = event.projectId ? projectNames.get(event.projectId) : undefined;
                const laneHref = event.projectId && projectName
                  ? `#/projects/${encodeURIComponent(event.projectId)}${event.executionId ? `?execution=${encodeURIComponent(event.executionId)}` : ''}`
                  : undefined;
                return (
                  <tr
                    key={event.id}
                    className={laneHref ? 'activity-row-clickable' : undefined}
                    title={laneHref ? `Open ${projectName} lane` : undefined}
                    onClick={laneHref ? (click) => {
                      const target = click.target as HTMLElement;
                      if (target.closest('a, button')) return;
                      if (!window.getSelection()?.isCollapsed) return;
                      window.location.hash = laneHref;
                    } : undefined}
                  >
                    <td className="small muted">{formatTime(event.ts)}</td>
                    <td><Badge value={event.level} /></td>
                    <td className="small">{event.type}</td>
                    <td className="small">
                      {event.projectId ? (
                        laneHref
                          ? <a href={laneHref} title={`Open ${projectName} lane`}>{projectName}</a>
                          : projectName ?? event.projectId
                      ) : '—'}
                    </td>
                    <td className="small activity-payload">{formatPayload(event.payload)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {loadError ? <div className="error small">{loadError}</div> : null}
        {events.length > 0 ? (
          <div className="queue-add">
            {exhausted ? (
              <span className="muted small">{events.length} loaded; end of history.</span>
            ) : (
              <button onClick={() => void loadOlder()} disabled={loading}>
                {loading ? 'Loading…' : 'Load older'}
              </button>
            )}
            <span className="muted small">{events.length} loaded</span>
          </div>
        ) : null}
      </section>
    </div>
  );
}
