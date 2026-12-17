import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { ACTIVE_EXEC_STATUSES, type Snapshot } from '@factory/shared';
import { useAction } from '../hooks';
import { call } from '../realtime';
import { useFactoryStore, type Connection } from '../store';
import { ErrorNote, isBlockedState, laneHref, parseProjectRoute, stateDot } from '../lib';

export function Shell({
  snapshot,
  connection,
  route,
  children,
}: {
  snapshot?: Snapshot;
  connection: Connection;
  route: string;
  children: ReactNode;
}) {
  const system = useAction();
  const error = useFactoryStore((state) => state.error);
  const paused = snapshot?.system.paused;
  const path = route.split('?')[0];
  const activeProjectId = parseProjectRoute(path)?.projectId;
  const projects = snapshot?.projects.length ?? 0;
  const active = snapshot?.executions.filter((execution) => ACTIVE_EXEC_STATUSES.includes(execution.status)).length ?? 0;

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'dark';
    const stored = localStorage.getItem('factory.theme');
    if (stored) return stored as 'light' | 'dark';
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('factory.theme', theme);
  }, [theme]);

  return (
    <div className="layout">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to content
      </a>
      <aside className="sidebar">
        <nav className="side-nav" aria-label="Primary">
          <a href="#/" className={path === '/' ? 'active' : ''}>Overview</a>
          <a href="#/activity" className={path === '/activity' ? 'active' : ''}>Activity</a>
          <a href="#/models" className={path === '/models' ? 'active' : ''}>Models</a>
          {snapshot && snapshot.projects.length > 0 ? <div className="side-group">Projects</div> : null}
          {snapshot?.projects.map((project, index) => {
            const dot = stateDot(project.state);
            return (
              <a
                key={project.id}
                href={laneHref(project.id)}
                className={activeProjectId === project.id ? 'active child' : 'child'}
                title={`${project.name} — ${project.state}${project.enabled ? '' : ' — lane off'}`}
              >
                <span className={`dot ${dot}`} /> {project.name}
                {isBlockedState(project.state)
                  ? <span className="muted small" title={`Lane ${project.state} — open the lane for details`}> blocked</span> : null}
                {!project.enabled ? <span className="muted small" title="Lane master switch is off"> off</span> : null}
                {index < 9 ? <span className="kbdnum" aria-hidden="true">Alt+{index + 1}</span> : null}
              </a>
            );
          })}
        </nav>
        <div className="side-foot">
          <div className="side-stat"><span>{projects}</span> {projects === 1 ? 'project' : 'projects'} · <span>{active}</span> running</div>
          <div className="side-stat legend" aria-label="Lane state legend">
            <span><i className="dot connected" /> run</span>
            <span><i className="dot connecting" /> paused</span>
            <span><i className="dot idle" /> idle</span>
            <span><i className="dot disconnected" /> blocked</span>
          </div>
          <button
            className={paused ? 'wide primary' : 'wide'}
            disabled={system.busy || !snapshot}
            onClick={() => void system.run(() => call(
              paused ? 'system.resume' : 'system.pause',
            ))}
          >
            {paused ? 'Resume system' : 'Pause system'}
          </button>
          <div className="connection">
            <span className={`dot ${connection}`} />
            {connection}
          </div>
          <button
            type="button"
            className="wide small-btn"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? '☀ Light' : '🌙 Dark'}
          </button>
          <ErrorNote when={system.error}>{system.error}</ErrorNote>
        </div>
      </aside>
      <main className="content" id="main-content" tabIndex={-1}>
        {error ? <div className="banner error">{error}</div> : null}
        {connection !== 'connected' && snapshot ? (
          <div className="banner" role="alert">
            Disconnected — showing last known state. Reconnecting automatically…
            <button
              type="button"
              className="small-btn"
              onClick={() => window.dispatchEvent(new CustomEvent('factory:reconnect'))}
            >
              Reconnect now
            </button>
          </div>
        ) : null}
        {children}
      </main>
    </div>
  );
}
