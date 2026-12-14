import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { EventRecord } from '@factory/shared';
import { useRequest } from '../hooks';
import { call } from '../realtime';
import { useFactoryStore } from '../store';
import { Badge, formatTime } from '../lib';

function fullPayload(payload: unknown): string {
  if (payload == null) return '—';
  if (typeof payload === 'string') return payload;
  return JSON.stringify(payload) ?? String(payload);
}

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

function hashQuery(): URLSearchParams {
  const hash = window.location.hash;
  const index = hash.indexOf('?');
  return new URLSearchParams(index >= 0 ? hash.slice(index + 1) : '');
}

const ActivityRow = memo(function ActivityRow({
  event,
  projectName,
}: {
  event: EventRecord;
  projectName?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const laneHref = event.projectId && projectName
    ? `#/projects/${encodeURIComponent(event.projectId)}${event.executionId ? `?execution=${encodeURIComponent(event.executionId)}` : ''}`
    : undefined;
  const full = fullPayload(event.payload);
  const short = formatPayload(event.payload);
  // Only rows whose 220-char display actually truncated get the toggle;
  // lossy one-line projections (from → to, status · exit) stay compact.
  const expandable = short.endsWith('…');
  return (
    <tr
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
      <td className="small activity-payload" title={full}>
        {expanded ? full : short}
        {expandable ? (
          <button
            type="button"
            className="small-btn activity-expand"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? '▾ less' : '▸ detail'}
          </button>
        ) : null}
      </td>
    </tr>
  );
});

export function ActivityPage() {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const projectNames = useMemo(
    () => new Map((snapshot?.projects ?? []).map((project) => [project.id, project.name])),
    [snapshot],
  );
  const [initialQuery] = useState(hashQuery);
  const [search, setSearch] = useState(initialQuery.get('search') ?? '');
  const [projectId, setProjectId] = useState(initialQuery.get('project') ?? '');
  const [level, setLevel] = useState(initialQuery.get('level') ?? '');
  const [type, setType] = useState(initialQuery.get('type') ?? '');

  // Filters live in the URL: refresh, share, and new-tab all restore them.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (projectId) params.set('project', projectId);
      if (level) params.set('level', level);
      if (type.trim()) params.set('type', type.trim());
      const suffix = params.toString() ? `?${params.toString()}` : '';
      window.history.replaceState({}, '', `#/activity${suffix}`);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [search, projectId, level, type]);
  const [older, setOlder] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [refreshTick, setRefreshTick] = useState(0);
  const deferred = useDeferredValue(search.trim());
  const filters = useMemo(() => ({
    ...(deferred ? { search: deferred } : {}),
    ...(projectId ? { projectId } : {}),
    ...(level ? { level } : {}),
    ...(type.trim() ? { type: type.trim() } : {}),
  }), [deferred, projectId, level, type]);
  // Live tail: while only the first page is loaded, new snapshot seqs (new
  // events elsewhere) refetch — Activity otherwise freezes on mount.
  const request = useRequest<EventRecord[]>('event.list', {
    ...filters,
    limit: 200,
    refreshTick,
    ...(older.length === 0 ? { snapshotSeq: snapshot?.seq ?? 0 } : {}),
  }, true, true);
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
            aria-label="Search events"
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
            aria-label="Event type"
            value={type}
            onChange={(event) => setType(event.target.value)}
          />
          <select aria-label="Level" value={level} onChange={(event) => setLevel(event.target.value)}>
            <option value="">all levels</option>
            <option value="debug">debug</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
          </select>
          <button type="button" disabled={request.loading} onClick={() => {
            // A refreshed first page shifts under any loaded-older rows;
            // drop them so rows cannot duplicate.
            setOlder([]);
            setExhausted(false);
            setRefreshTick((value) => value + 1);
          }}>
            Refresh
          </button>
        </div>
        {request.error ? <div className="error small">{request.error}</div> : null}
        {events.length === 0 ? (
          <div className="empty">{request.loading ? 'Loading events…' : 'No events match.'}</div>
        ) : (
          <table>
            <thead>
              <tr><th>Time</th><th>Level</th><th>Type</th><th>Project</th><th>Payload</th></tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <ActivityRow
                  key={event.id}
                  event={event}
                  projectName={event.projectId ? projectNames.get(event.projectId) : undefined}
                />
              ))}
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
