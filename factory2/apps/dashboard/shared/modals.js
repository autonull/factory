// Modal dialogs: add-lane, hotkeys, command palette.
// Imports state, RPC, and lane actions — acyclic (no module imports modals back).
import { state } from './state-core.js';
import { call, fail, toast } from './rpc.js';
import { continuePlan, retryLast, wrapUp } from './lane-actions.js';
import { render, toggleSidebar } from './shell.js';
import {
  h, icon, makeButton, copyToClipboard, downloadBlob, focusDescriptor, restoreFocusDescriptor,
} from './dom.js';
import { fmtDuration, shortText } from './helpers.js';

export function openModal(type, data = {}) {
  state.focusedBeforeModal = focusDescriptor(document.activeElement);
  state.modal = { type, data };
  if (type === 'commandPalette') {
    state.commandFilter = '';
    state.commandSelected = 0;
  }
  render();
}
export function closeModal() {
  pendingFocus = state.focusedBeforeModal;
  state.focusedBeforeModal = null;
  state.modal = { type: null, data: null };
  render();
}
let pendingFocus = null;
/** Standard modal: owns exactly one backdrop so pointer events reach the dialog. */
export function modal(...children) {
  return h('div', {
    class: 'modal-overlay',
    on: {
      click: (event) => {
        if (event.target === event.currentTarget) closeModal();
      },
    },
  },
    h('div', { class: 'modal-content', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 }, ...children),
  );
}
export function createAddLaneModal() {
  const input = h('input', {
    placeholder: '/path/to/repo',
    'aria-label': 'Repository path',
    'data-autofocus': '',
    value: state.draft.repoPath ?? '',
    on: { input: (event) => { state.draft.repoPath = event.target.value; } },
  });
  const submit = () => {
    const value = input.value.trim();
    if (!value) return;
    call('project.add', { repoPath: value }).then(() => {
      state.draft.repoPath = '';
      state.notice = '';
      state.modal = { type: null, data: null };
      state.focusedBeforeModal = null;
      toast('Lane added', 'success');
      render();
    }).catch(fail);
  };
  const form = h('form', {
    class: 'modal-form',
    on: { submit: (event) => { event.preventDefault(); submit(); } },
  },
    h('div', { class: 'modal-field' }, input),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'secondary', type: 'button', on: { click: () => closeModal() } }, 'Cancel'),
      h('button', { type: 'submit' }, 'Register'),
    ),
  );
  return modal(
    h('h3', {}, icon('➕'), ' Add Lane'),
    h('p', { class: 'small muted' }, 'Register a new repository as a lane.'),
    form,
  );
}
export function createHotkeysModal() {
  const commands = [
    { key: 'Ctrl+Enter', label: 'Submit the focused form', tone: 'queue' },
    { key: 'Ctrl+K', label: 'Open the command palette', tone: 'queue' },
    { key: 'Esc', label: 'Close modal / blur field / stop active run', tone: 'stop' },
    { key: 'C', label: 'Continue Plan (lane)', tone: 'continue', action: continuePlan },
    { key: 'R', label: 'Retry Last (lane)', tone: 'retry', action: retryLast },
    { key: 'W', label: 'Wrap Up (lane)', tone: 'wrap', action: wrapUp },
    { key: 'A', label: 'Open Add task modal + focus prompt (lane)', tone: 'add', action: () => state.lane?.openAddTask?.() },
    { key: 'T', label: 'Tasks panel over output (lane)', tone: 'queue', action: () => state.lane?.setTab('tasks') },
    { key: 'P', label: 'Plan panel over output (lane)', tone: 'plan', action: () => state.lane?.focusTab('plan') },
    { key: 'S', label: 'Settings panel over output (lane)', tone: 'models', action: () => state.lane?.setTab('settings') },
    { key: 'L', label: 'Log panel over output (lane)', tone: 'muted', action: () => state.lane?.setTab('log') },
    { key: 'M', label: 'Open Models', tone: 'models', action: () => { location.hash = '#/models'; } },
    { key: 'B', label: 'Toggle sidebar', tone: 'sidebar', action: () => toggleSidebar() },
    { key: '?', label: 'Show hotkeys', tone: 'help', action: () => openModal('hotkeys') },
    { key: 'N', label: 'New lane', tone: 'add', action: () => openModal('addLane') },
  ];
  const run = (cmd) => executeAction(() => cmd.action?.());
  return modal(
    h('h3', {}, icon('⌨️'), ' Keyboard Shortcuts'),
    h('div', { class: 'hotkeys-scroll' },
      h('table', { class: 'hotkeys-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Key'), h('th', {}, 'Action'))),
        h('tbody', {},
          ...commands.map((cmd) => h('tr', {
            class: cmd.action ? 'clickable' : '',
            on: cmd.action ? { click: () => run(cmd) } : {},
          }, h('td', {}, h('kbd', { class: `key key-${cmd.tone || 'muted'}` }, cmd.key)), h('td', {}, cmd.label))),
        ),
      ),
    ),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'secondary', type: 'button', on: { click: () => closeModal() } }, 'Close'),
    ),
  );
}

/* ------------------------------------------------------------------ */
/* Command palette                                                    */
/* ------------------------------------------------------------------ */
function executeAction(action) {
  const previous = state.focusedBeforeModal;
  state.modal = { type: null, data: null };
  state.focusedBeforeModal = null;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  action?.();
  restoreModalFocus(previous);
}
function restoreModalFocus(previous) {
  if (state.modal.type) state.focusedBeforeModal = previous ?? state.focusedBeforeModal;
  else {
    pendingFocus = previous ?? null;
    state.focusedBeforeModal = null;
    render();
  }
}
export function createCommandPalette() {
  const commands = [
    ...state.snapshot.projects.map((project) => ({
      key: '📁',
      label: `Open lane: ${project.name ?? project.id}`,
      action: () => { location.hash = `#lane/${project.id}`; },
      tone: 'muted',
    })),
    { key: 'A', label: 'Add task (lane)', action: () => state.lane?.openAddTask?.(), tone: 'add' },
    { key: 'T', label: 'Tasks (lane)', action: () => state.lane?.setTab('tasks'), tone: 'queue' },
    { key: 'P', label: 'Plan (lane)', action: () => state.lane?.focusTab('plan'), tone: 'plan' },
    { key: 'S', label: 'Settings (lane)', action: () => state.lane?.setTab('settings'), tone: 'models' },
    { key: 'L', label: 'Log (lane)', action: () => state.lane?.setTab('log'), tone: 'muted' },
    { key: 'C', label: 'Continue Plan', action: continuePlan, tone: 'continue' },
    { key: 'R', label: 'Retry Last', action: retryLast, tone: 'retry' },
    { key: 'W', label: 'Wrap Up', action: wrapUp, tone: 'wrap' },
    { key: 'M', label: 'Open Models', action: () => { location.hash = '#/models'; }, tone: 'models' },
    { key: '', label: 'Open Activity', action: () => { location.hash = '#/activity'; }, tone: 'muted' },
    { key: '', label: 'Open Runs', action: () => { location.hash = '#/runs'; }, tone: 'muted' },
    { key: '', label: 'Open Overview', action: () => { location.hash = '#/'; }, tone: 'muted' },
    { key: 'B', label: 'Toggle Sidebar', action: () => toggleSidebar(), tone: 'sidebar' },
    { key: '?', label: 'Show Hotkeys', action: () => openModal('hotkeys'), tone: 'help' },
    { key: 'N', label: 'New Lane', action: () => openModal('addLane'), tone: 'add' },
  ];
  const input = h('input', {
    placeholder: 'Type a command…',
    'aria-label': 'Command palette',
    'data-autofocus': '',
    value: state.commandFilter ?? '',
    on: { input: (event) => {
      state.commandFilter = event.target.value;
      state.commandSelected = 0;
      paint();
    } },
  });
  const list = h('ul', { class: 'command-list', role: 'listbox', 'aria-label': 'Commands' });
  const filteredCommands = () => {
    const filter = (state.commandFilter || '').toLowerCase();
    return commands.filter((cmd) => cmd.label.toLowerCase().includes(filter) || cmd.key.toLowerCase().includes(filter));
  };
  const execute = (cmd) => {
    if (!cmd) return;
    executeAction(() => cmd.action?.());
  };
  input.addEventListener('keydown', (event) => {
    const filtered = filteredCommands();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      state.commandSelected = Math.min(filtered.length - 1, state.commandSelected + 1);
      paint();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      state.commandSelected = Math.max(0, state.commandSelected - 1);
      paint();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      execute(filtered[Math.min(state.commandSelected, filtered.length - 1)]);
    }
  });
  function paint() {
    const filtered = filteredCommands();
    const limit = Math.min(filtered.length, 40);
    if (state.commandSelected >= limit) state.commandSelected = Math.max(0, limit - 1);
    list.replaceChildren(...filtered.slice(0, 40).map((cmd, index) => h('li', {
      class: `command-item${index === state.commandSelected ? ' selected' : ''}`,
      role: 'option',
      'aria-selected': String(index === state.commandSelected),
      on: { click: () => execute(cmd) },
    },
      cmd.key ? h('kbd', { class: `key key-${cmd.tone || 'muted'}` }, cmd.key) : icon('↗'), h('span', {}, cmd.label),
    )));
  }
  paint();
  return modal(
    h('h3', {}, icon('⌘'), ' Command Palette'),
    h('div', { class: 'modal-form' }, input),
    list,
  );
}


