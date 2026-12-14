import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { realtime } from './realtime';
import { useFactoryStore } from './store';
import { useHashRoute } from './hooks';
import { Shell } from './components/Shell';
import { Overview } from './pages/Overview';
import { ProjectPage } from './pages/Lane';
import { ActivityPage } from './pages/Activity';
import { ModelsPage } from './pages/Models';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty">
        <h2>Something went wrong rendering this page</h2>
        <p className="error small">{this.state.error.message}</p>
        <div className="row">
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
          <a href="#/">Go to Overview</a>
        </div>
      </div>
    );
  }
}

function Loading() {
  return (
    <div className="loading">
      <div className="spinner" />
      <div>Connecting…</div>
      <div className="muted small">
        Still trying — is the server running? If a token is set, open this
        page once with ?token=… appended to the URL.
      </div>
    </div>
  );
}

export function App() {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const connection = useFactoryStore((state) => state.connection);
  const route = useHashRoute();
  const [showHelp, setShowHelp] = useState(false);
  const helpReturnFocus = useRef<HTMLElement | null>(null);
  const firstRoute = useRef(true);

  useEffect(() => {
    realtime.connect();
  }, []);

  // Move focus to the main region on navigation (Alt+1-9 from a composer
  // otherwise drops focus to <body> when the lane unmounts).
  useEffect(() => {
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [route]);

  // Capture/restore focus around the help dialog.
  useEffect(() => {
    if (showHelp) {
      helpReturnFocus.current = document.activeElement as HTMLElement | null;
    } else {
      helpReturnFocus.current?.focus?.();
      helpReturnFocus.current = null;
    }
  }, [showHelp]);

  // Tab-bar title: a blocked lane must be visible without switching tabs.
  useEffect(() => {
    const match = route.match(/^\/projects\/([^/?]+)/);
    if (match?.[1]) {
      const project = snapshot?.projects.find(
        (candidate) => candidate.id === safeDecode(match[1]!),
      );
      const state = project?.state ?? '';
      const prefix = ['blocked', 'error'].includes(state) ? '⚠ '
        : ['paused'].includes(state) ? '⏸ '
        : ['selecting', 'preparing', 'executing', 'checking', 'reviewing', 'verifying', 'committing', 'advancing'].includes(state) ? '▶ '
        : '';
      document.title = project ? `${prefix}${project.name} · lanes` : 'lanes';
      return;
    }
    const name = route.startsWith('/activity') ? 'Activity'
      : route.startsWith('/models') ? 'Models'
      : 'lanes';
    const anyBlocked = snapshot?.projects.some((candidate) => ['blocked', 'error'].includes(candidate.state));
    document.title = `${anyBlocked ? '⚠ ' : ''}${name === 'lanes' ? 'lanes' : `${name} · lanes`}`;
  }, [route, snapshot]);

  // The Prompts screen was removed (2026-12-14): prompt jobs are
  // seeded per project and run from the lane composer. Old
  // #/prompts links/bookmarks land on the first lane (or Overview).
  const firstProjectId = snapshot?.projects[0]?.id;
  useEffect(() => {
    if (!route.startsWith('/prompts')) return;
    window.location.hash = firstProjectId ? `#/projects/${firstProjectId}` : '#/';
  }, [route, firstProjectId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setShowHelp(false); return; }
      // event.code survives macOS Option dead-key layouts where event.key
      // is a glyph instead of the digit.
      const digit = /^Digit([1-9])$/.exec(event.code)?.[1]
        ?? (/^[1-9]$/.test(event.key) ? event.key : undefined);
      if (event.altKey && digit) {
        const projects = useFactoryStore.getState().snapshot?.projects ?? [];
        const target = projects[Number(digit) - 1];
        if (target) { event.preventDefault(); window.location.hash = `#/projects/${target.id}`; }
        return;
      }
      const el = event.target as HTMLElement | null;
      const typing = !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
      if (typing || event.metaKey || event.ctrlKey) return;
      if (event.key === '/') {
        event.preventDefault();
        // Let the lane composer switch to Custom mode and focus its
        // textarea; fall back to whatever prompt-ish field exists.
        window.dispatchEvent(new CustomEvent('factory:focus-composer'));
        const field = document.getElementById('composer-prompt') ?? document.getElementById('composer-plan');
        field?.focus();
      } else if (event.key === '?') {
        setShowHelp((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const path = route.split('?')[0] ?? route;
  const query = new URLSearchParams(route.includes('?') ? route.slice(route.indexOf('?') + 1) : '');
  const projectMatch = route.match(/^\/projects\/([^/?]+)(?:\?execution=([^&]+))?$/);
  let page: ReactNode;
  if (!snapshot) {
    page = <Loading />;
  } else if (projectMatch?.[1]) {
    page = (
      <ProjectPage
        projectId={safeDecode(projectMatch[1])}
        initialExecutionId={projectMatch[2] ? safeDecode(projectMatch[2]) : undefined}
      />
    );
  } else if (path === '/prompts') {
    // Transitional render; the redirect effect above moves to a lane.
    page = <Overview snapshot={snapshot} />;
  } else if (path === '/activity') {
    page = <ActivityPage />;
  } else if (path === '/models') {
    page = <ModelsPage snapshot={snapshot} />;
  } else if (path === '/' || path === '') {
    page = <Overview snapshot={snapshot} />;
  } else {
    page = (
      <div className="empty">
        <h2>Page not found</h2>
        <p className="muted">“{route}” does not match any lane or page.</p>
        <a href="#/">Go to Overview</a>
      </div>
    );
  }

  const authFailed = useFactoryStore((state) => state.authFailed);
  return (
    <>
      {authFailed ? (
        <div className="banner error" role="alert">
          <span>Repeated connection failures — a saved token may be stale or rotated.</span>
          <button
            type="button"
            onClick={() => {
              try { localStorage.removeItem('factory.token'); } catch { /* ignore */ }
              window.location.reload();
            }}
          >
            Clear saved token &amp; reload
          </button>
        </div>
      ) : null}
      <Shell snapshot={snapshot} connection={connection} route={route}>
        <ErrorBoundary key={route}>{page}</ErrorBoundary>
      </Shell>
      {showHelp ? (
        <div
          className="help-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          onClick={() => setShowHelp(false)}
          onKeyDown={(event) => {
            // Minimal focus trap: keep Tab inside the card.
            if (event.key !== 'Tab') return;
            const card = event.currentTarget.querySelector('.help-card');
            const focusable = card
              ? [...card.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')]
              : [];
            if (focusable.length === 0) return;
            const first = focusable[0]!;
            const last = focusable[focusable.length - 1]!;
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first.focus();
            }
          }}
        >
          <div className="panel help-card" onClick={(event) => event.stopPropagation()}>
            <div className="spread">
              <h2 style={{ margin: 0 }}>⌨ Keyboard</h2>
              <button type="button" autoFocus aria-label="Close keyboard shortcuts" onClick={() => setShowHelp(false)}>✕</button>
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
