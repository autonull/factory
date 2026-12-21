import { parseRoute, sidebar } from '../shared/state.js';

export function createSidebarPane() {
  const sidebarEl = sidebar(parseRoute());
  return {
    el: sidebarEl,
    update() {
      const fresh = sidebar(parseRoute());
      sidebarEl.replaceWith(fresh);
    },
  };
}
