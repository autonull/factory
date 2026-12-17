import { useEffect, useRef, useState, useMemo } from 'react';
import type { Snapshot } from '@factory/shared';
import { useAction } from '../hooks';
import { call } from '../realtime';
import { laneHref, turnLabel } from '../lib';

interface Command {
  id: string;
  label: string;
  description?: string;
  shortcut?: string;
  category: 'navigation' | 'project' | 'queue' | 'execution' | 'system';
  action: () => void;
  disabled?: boolean;
}

export function CommandPalette({
  snapshot,
  currentProjectId,
}: {
  snapshot: Snapshot | undefined;
  currentProjectId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const action = useAction();

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('factory:open-command-palette', onOpen);
    return () => window.removeEventListener('factory:open-command-palette', onOpen);
  }, []);

  const commands = useMemo(() => {
    if (!snapshot) return [];

    const project = currentProjectId
      ? snapshot.projects.find((p) => p.id === currentProjectId)
      : null;
    const projects = snapshot.projects;

    const cmds: Command[] = [];

    // Navigation
    projects.forEach((p, i) => {
      if (i < 9) {
        cmds.push({
          id: `goto-${p.id}`,
          label: p.name,
          description: `Switch to lane ${i + 1}`,
          shortcut: `Alt+${i + 1}`,
          category: 'navigation',
          action: () => { window.location.hash = laneHref(p.id); setOpen(false); },
        });
      }
    });
    cmds.push({
      id: 'goto-overview',
      label: 'Overview',
      description: 'Go to overview page',
      shortcut: 'Alt+O',
      category: 'navigation',
      action: () => { window.location.hash = '#/'; setOpen(false); },
    });
    cmds.push({
      id: 'goto-activity',
      label: 'Activity',
      description: 'View activity log',
      shortcut: 'Alt+A',
      category: 'navigation',
      action: () => { window.location.hash = '#/activity'; setOpen(false); },
    });
    cmds.push({
      id: 'goto-models',
      label: 'Models',
      description: 'Manage models and providers',
      shortcut: 'Alt+M',
      category: 'navigation',
      action: () => { window.location.hash = '#/models'; setOpen(false); },
    });

    // Project-level (if on a lane)
    if (project) {
      cmds.push(
        {
          id: 'resume-lane',
          label: project.state === 'paused' ? 'Resume lane' : 'Pause lane',
          description: project.state === 'paused' ? 'Resume the current task' : 'Stop the current task (Resume continues it)',
          shortcut: project.state === 'paused' ? 'R' : 'S',
          category: 'project',
          action: () => {
            setOpen(false);
            if (project.state === 'paused') {
              void action.run(() => call('project.resume', { id: project.id }));
            } else {
              void action.run(() => call('project.pause', { id: project.id }));
            }
          },
          disabled: action.busy,
        },
        {
          id: 'toggle-lane',
          label: project.enabled ? 'Disable lane' : 'Enable lane',
          description: project.enabled ? 'Master switch off — stops runs' : 'Master switch on — allows runs',
          category: 'project',
          action: () => {
            setOpen(false);
            void action.run(() => call('project.setEnabled', { id: project.id, enabled: !project.enabled }));
          },
          disabled: action.busy,
        }
      );

      // Queue actions
      const pendingTurns = snapshot.turnsByProject[project.id]?.filter((t) => t.status === 'pending') ?? [];
      if (pendingTurns.length > 0) {
        cmds.push({
          id: 'queue-all-plans',
          label: 'Queue all plans',
          description: `Queue all ${pendingTurns.length} detected plans`,
          category: 'queue',
          action: () => {
            setOpen(false);
            void action.run(() => call('turn.createMany', { projectId: project.id, paths: pendingTurns.map((t) => t.path) }));
          },
          disabled: action.busy,
        });
      }

      const currentTurn = project.currentTurnId
        ? snapshot.turnsByProject[project.id]?.find((t) => t.id === project.currentTurnId)
        : null;
      if (currentTurn && (currentTurn.status === 'blocked' || currentTurn.status === 'failed')) {
        cmds.push({
          id: 'retry-turn',
          label: `Retry ${turnLabel(currentTurn)}`,
          description: 'Retry the blocked/failed turn',
          category: 'execution',
          action: () => {
            setOpen(false);
            void action.run(() => call('turn.retry', { id: currentTurn.id }));
          },
          disabled: action.busy,
        });
      }
    }

    // System actions
    cmds.push(
      {
        id: 'system-resume',
        label: 'Resume system',
        description: 'Resume all paused work',
        shortcut: snapshot.system.paused ? 'R' : undefined,
        category: 'system',
        action: () => {
          setOpen(false);
          void action.run(() => call('system.resume', {}));
        },
        disabled: action.busy || !snapshot.system.paused,
      },
      {
        id: 'system-pause',
        label: 'Pause system',
        description: 'Pause all work globally',
        category: 'system',
        action: () => {
          setOpen(false);
          void action.run(() => call('system.pause', {}));
        },
        disabled: action.busy || snapshot.system.paused,
      }
    );

    return cmds;
  }, [snapshot, currentProjectId, action.busy]);

  const filtered = useMemo(() => {
    if (!query) return commands;
    const q = query.toLowerCase();
    return commands.filter((c) =>
      c.label.toLowerCase().includes(q) ||
      c.description?.toLowerCase().includes(q) ||
      c.shortcut?.toLowerCase().includes(q)
    );
  }, [commands, query]);

  // Keyboard handling
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1));
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        filtered[selectedIndex]?.action();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    inputRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, selectedIndex]);

  if (!open) return null;

  return (
    <div className="command-palette-overlay" onClick={() => setOpen(false)}>
      <div className="command-palette" onClick={(e) => e.stopPropagation()}>
        <div className="command-palette-header">
          <kbd className="command-palette-kbd">⌘K</kbd>
          <input
            ref={inputRef}
            type="text"
            placeholder="Type a command…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
            autoFocus
          />
        </div>
        <div className="command-palette-list">
          {filtered.length === 0 ? (
            <div className="command-palette-empty">No commands match</div>
          ) : (
            filtered.map((cmd, i) => (
              <button
                key={cmd.id}
                className={`command-palette-item ${i === selectedIndex ? 'selected' : ''} ${cmd.disabled ? 'disabled' : ''}`}
                disabled={cmd.disabled}
                onClick={() => cmd.action()}
              >
                <span className="command-palette-label">{cmd.label}</span>
                {cmd.description && <span className="command-palette-desc">{cmd.description}</span>}
                {cmd.shortcut && <kbd className="command-palette-shortcut">{cmd.shortcut}</kbd>}
                <span className="command-palette-category">{cmd.category}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function useCommandPalette() {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  return { open, setOpen, toggle };
}