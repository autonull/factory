// Fetch-preview panel for the Models page: preview models from the opencode API
// and queue a selection. Kept separate from `views-models.js` so the models list
// view stays focused on the queue; the fetch flow is its own feature.
import { state } from './state.js';
import { call, fail, toast } from './rpc.js';
import { h } from './dom.js';
import { FETCHED_MODELS_LIMIT } from './constants.js';

/** Probe the opencode API for models of a provider; retries once on failure. */
export async function fetchModelsFromApi(provider) {
  try {
    const result = await call('model.fetch', { provider });
    return result?.models ?? [];
  } catch (error) {
    fail(error);
    return [];
  }
}

/** Non-blocking validation of a model identifier against the opencode API. */
export async function validateModelIdentifier(identifier) {
  try {
    const slash = identifier.indexOf('/');
    if (slash <= 0) return;
    const provider = identifier.slice(0, slash);
    const models = await fetchModelsFromApi(provider);
    const found = models.includes(identifier);
    if (!found) {
      toast(`⚠️ Model "${identifier}" not found in ${provider}'s opencode API list — may fail at run time`, 'warn');
    }
  } catch {
    // Non-blocking: swallow errors (API unavailable, etc.)
  }
}

/** Build the "Fetch from opencode API" preview panel. `rerender` re-renders the
 * page after interactions; `models` is the current queue (for "in queue" marks). */
export function buildFetchPreview({ models, preview, rerender }) {
  if (!preview) return null;
  const filterInput = h('input', {
    type: 'search',
    placeholder: 'Filter fetched models…',
    'aria-label': 'Filter fetched models',
    value: preview.filter ?? '',
    on: { input: (event) => { preview.filter = event.target.value; rerender(); } },
  });
  const needle = (preview.filter ?? '').toLowerCase();
  const visible = preview.models.filter((id) => !needle || id.toLowerCase().includes(needle));
  const existing = new Set(models.map((model) => model.identifier));
  const list = h('ul', { class: 'fetched-models', 'aria-label': `Models available from ${preview.provider}` });
  const shown = visible.slice(0, FETCHED_MODELS_LIMIT);
  list.replaceChildren(...shown.map((identifier) => {
    const already = existing.has(identifier);
    return h('li', { class: 'fetched-model' },
      h('label', { class: 'row', title: already ? 'Already in the queue' : identifier },
        h('input', {
          type: 'checkbox',
          checked: preview.selected.has(identifier),
          disabled: already,
          'aria-label': `Queue ${identifier}`,
          on: {
            change: (event) => {
              if (event.target.checked) preview.selected.add(identifier);
              else preview.selected.delete(identifier);
              rerender();
            },
          },
        }),
        h('span', { class: 'mono small' }, identifier),
        already ? h('span', { class: 'small muted' }, 'in queue') : null,
      ),
    );
  }));
  if (!shown.length) {
    list.replaceChildren(h('li', { class: 'empty' }, 'No fetched models match.'));
  }
  const addSelectedBtn = h('button', {
    class: 'small primary',
    type: 'button',
    disabled: preview.selected.size === 0,
    on: {
      click: async () => {
        const selected = [...preview.selected];
        if (!selected.length) return;
        addSelectedBtn.disabled = true;
        addSelectedBtn.textContent = '⏳ Adding…';
        try {
          const result = await call('model.addMany', { identifiers: selected });
          const added = result?.added?.length ?? selected.length;
          const skipped = result?.skipped?.length ?? 0;
          state.modelFetchPreview = null;
          toast(`Added ${added} model(s) from ${preview.provider}${skipped ? ` · ${skipped} skipped (already queued)` : ''}`, 'success');
        } catch (error) {
          fail(error);
        }
        rerender();
      },
    },
  }, icon('➕'), ` Add selected (${preview.selected.size})`);
  return h('div', { class: 'fetched-preview stack tight' },
    h('p', { class: 'small muted', role: 'status' },
      `${preview.models.length} models available from ${preview.provider} — nothing added yet. Tick models to queue (providers can return 300+).`),
    h('div', { class: 'row small fetched-actions' },
      filterInput,
      h('button', {
        class: 'small',
        type: 'button',
        on: {
          click: () => {
            for (const identifier of visible) {
              if (!existing.has(identifier)) preview.selected.add(identifier);
            }
            rerender();
          },
        },
      }, 'Select filtered'),
      h('button', {
        class: 'small',
        type: 'button',
        on: { click: () => { preview.selected.clear(); rerender(); } },
      }, 'Clear selection'),
      addSelectedBtn,
      h('button', {
        class: 'small',
        type: 'button',
        on: { click: () => { state.modelFetchPreview = null; rerender(); } },
      }, icon('✕'), ' Discard preview'),
    ),
    visible.length > shown.length
      ? h('p', { class: 'small muted' }, `Showing ${shown.length} of ${visible.length} matching — refine the filter to see more.`)
      : null,
    list,
  );
}
