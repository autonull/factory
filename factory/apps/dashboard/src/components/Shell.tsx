import type { ReactNode } from 'react';
import type { Snapshot } from '@factory/shared';
import { useAction } from '../hooks';
import { call } from '../realtime';
import { useFactoryStore } from '../store';
import { stateDot } from '../lib';

export function Shell({
  snapshot,
  connection,
  route,
  children,
}: {
  snapshot?: Snapshot;
  connection: string;
  route: string;
  children: ReactNode;
}) {
  const system = useAction();
  const error = useFactoryStore((state) => state.error);
  const paused = snapshot?.system.paused;
  const projects = snapshot?.projects.length ?? 0;
  const active = snapshot?.executions.filter((execution) => (
    ['starting', 'running'].includes(execution.status)
  )).length ?? 0;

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
        <nav className="side-nav">
          <a href="#/" className={route === '/' ? 'active' : ''}>⌂ Overview</a>
          <a href="#/prompts" className={route === '/prompts' ? 'active' : ''}>⌘ Prompts</a>
          <a href="#/activity" className={route === '/activity' ? 'active' : ''}>≋ Activity</a>
          <a href="#/models" className={route === '/models' ? 'active' : ''}>⬢ Models</a>
          {snapshot?.projects.map((project, index) => {
            const dot = stateDot(project.state);
            return (
              <a
                key={project.id}
                href={`#/projects/${project.id}`}
                className={route.split('?')[0] === `/projects/${project.id}` ? 'active child' : 'child'}
                title={`${project.name} — ${project.state}${project.enabled ? '' : ' — lane off'}`}
              >
                <span className={`dot ${dot}`} /> {project.name}
                {['blocked', 'error'].includes(project.state)
                  ? <span title={`Lane ${project.state} — open the lane for details`}> ⚠</span> : null}
                {!project.enabled ? <span title="Lane master switch is off"> ⏻</span> : null}
                {index < 9 ? <span className="kbdnum" aria-hidden="true">Alt+{index + 1}</span> : null}
              </a>
            );
          })}
        </nav>
        <div className="side-foot">
          <div className="side-stat"><span>{projects}</span> {projects === 1 ? 'project' : 'projects'}</div>
          <div className="side-stat"><span>{active}</span> running</div>
          <div className="side-stat legend" aria-label="Lane state legend">
            <span><i className="dot connected" /> run</span>
            <span><i className="dot connecting" /> paused</span>
            <span><i className="dot idle" /> idle</span>
            <span><i className="dot disconnected" /> blocked</span>
          </div>
          <button
            className="wide"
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
          {system.error ? <div className="error small" role="alert">{system.error}</div> : null}
        </div>
      </aside>
      <main className="content" id="main-content" tabIndex={-1}>
        {error ? <div className="banner error">{error}</div> : null}
        {connection !== 'connected' && snapshot ? (
          <div className="banner" role="alert">
            Disconnected — showing last known state. Reconnecting automatically…
          </div>
        ) : null}
        {children}
      </main>
    </div>
  );
}
