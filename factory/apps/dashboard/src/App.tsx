import { useEffect, useState, type ReactNode } from 'react';
import { realtime } from './realtime';
import { useFactoryStore } from './store';
import { useHashRoute } from './hooks';
import { Shell } from './components/Shell';
import { Overview } from './pages/Overview';
import { ProjectPage } from './pages/Lane';
import { PromptsPage } from './pages/Prompts';
import { ActivityPage } from './pages/Activity';
import { ModelsPage } from './pages/Models';

function Loading() {
  return (
    <div className="loading">
      <div className="spinner" />
      <div>Connecting…</div>
    </div>
  );
}

export function App() {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const connection = useFactoryStore((state) => state.connection);
  const route = useHashRoute();
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    realtime.connect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setShowHelp(false); return; }
      if (event.altKey && /^[1-9]$/.test(event.key)) {
        const projects = useFactoryStore.getState().snapshot?.projects ?? [];
        const target = projects[Number(event.key) - 1];
        if (target) { event.preventDefault(); window.location.hash = `#/projects/${target.id}`; }
        return;
      }
      const el = event.target as HTMLElement | null;
      const typing = !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
      if (typing || event.metaKey || event.ctrlKey) return;
      if (event.key === '/') {
        const field = document.getElementById('composer-prompt') ?? document.getElementById('composer-plan');
        if (field) { event.preventDefault(); field.focus(); }
      } else if (event.key === '?') {
        setShowHelp((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const projectMatch = route.match(/^\/projects\/([^/?]+)(?:\?execution=([^&]+))?$/);
  let page: ReactNode;
  if (!snapshot) {
    page = <Loading />;
  } else if (projectMatch?.[1]) {
    page = (
      <ProjectPage
        projectId={decodeURIComponent(projectMatch[1])}
        initialExecutionId={projectMatch[2] ? decodeURIComponent(projectMatch[2]) : undefined}
      />
    );
  } else if (route === '/prompts') {
    page = <PromptsPage snapshot={snapshot} />;
  } else if (route === '/activity') {
    page = <ActivityPage />;
  } else if (route === '/models') {
    page = <ModelsPage snapshot={snapshot} />;
  } else {
    page = <Overview snapshot={snapshot} />;
  }

  return (
    <>
      <Shell snapshot={snapshot} connection={connection} route={route}>
        {page}
      </Shell>
      {showHelp ? (
        <div className="help-overlay" role="dialog" aria-label="Keyboard shortcuts" onClick={() => setShowHelp(false)}>
          <div className="panel help-card" onClick={(event) => event.stopPropagation()}>
            <div className="spread">
              <h2 style={{ margin: 0 }}>⌨ Keyboard</h2>
              <button type="button" aria-label="Close keyboard shortcuts" onClick={() => setShowHelp(false)}>✕</button>
            </div>
            <div className="kv"><span><kbd>/</kbd> Focus the composer prompt line</span><span>lane</span></div>
            <div className="kv"><span><kbd>⌘↵</kbd> Queue run from the composer</span><span>lane</span></div>
            <div className="kv"><span><kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>9</kbd> Switch lane</span><span>sidebar order</span></div>
            <div className="kv"><span><kbd>?</kbd> Toggle this help</span><span>anywhere</span></div>
            <div className="kv"><span><kbd>Esc</kbd> Close this help</span><span>anywhere</span></div>
            <p className="muted small">
              Same habits as your terminal tabs: jump to the prompt line, paste, queue — and let the queue take it from there.
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
