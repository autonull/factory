// Models page: queue management + API fetch preview.
import { state, listModels, queueSummary, modelSummary } from './state-models.js';
import { call, fail, toast } from './rpc.js';
import { modelAvailability, coolingLeft } from './helpers.js';
import { h, icon, badgeIcon } from './dom.js';

const CAP = 100;
export async function modelsView() {
  const queue = queueSummary();
  const models = queue.models;
  const ids = models.map((model) => model.id);
  const now = Date.now();
  const nextIdentifier = queue.ready[0]?.identifier;
  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    call('model.reorder', { ids: next }).catch(fail);
  };
  if (!state.modelHealth) {
    try {
      state.modelHealth = await call('model.health');
    } catch {
      state.modelHealth = [];
    }
  }
  const addInput = h('input', {
    'aria-label': 'New model identifier',
    placeholder: 'provider/model-id (as opencode --model prints it)',
    value: state.draft.newModel ?? '',
    on: { input: (event) => { state.draft.newModel = event.target.value; } },
  });
  const addForm = h('form', {
    class: 'row add-model',
    on: {
      submit: (event) => {
        event.preventDefault();
        const identifier = addInput.value.trim();
        if (!identifier) return;
        call('model.add', { identifier }).then(() => {
          state.draft.newModel = '';
          addInput.value = '';
          toast('Model added', 'success');
          validateModelIdentifier(identifier).catch(() => {});
          render();
        }).catch(fail);
      },
    },
  }, addInput, h('button', { type: 'submit' }, icon('➕'), ' Add'));
  const apiProviderInput = h('input', {
    'aria-label': 'Provider ID (e.g., openai, anthropic, openscale)',
    placeholder: 'provider-id',
    value: state.draft.apiProvider ?? '',
    on: { input: (event) => { state.draft.apiProvider = event.target.value; } },
  });
  let apiFetchBtn;
  const apiFetch = async () => {
    const provider = apiProviderInput.value.trim();
    if (!provider) return;
    apiFetchBtn.disabled = true;
    apiFetchBtn.textContent = '⏳ Fetching...';
    const apiModels = await fetchModelsFromApi(provider);
    state.modelFetchPreview = {
      provider,
      models: [...new Set(apiModels)],
      selected: new Set(),
      filter: '',
    };
    apiFetchBtn.disabled = false;
    apiFetchBtn.textContent = '🔄 Fetch from API';
    render();
  };
  apiFetchBtn = h('button', {
    type: 'button',
    on: { click: apiFetch },
  }, '🔄 Fetch from API');
  const apiForm = h('form', {
    class: 'row add-model',
    on: { submit: (event) => { event.preventDefault(); apiFetchBtn.click(); } },
  }, apiProviderInput, apiFetchBtn);
  const clearAllBtn = h('button', {
    class: 'small danger',
    type: 'button',
    disabled: models.length === 0,
    title: 'Remove every model from the queue and clear lane preferences',
    on: {
      click: () => {
        if (!models.length) return;
        if (!confirm(`Clear all ${models.length} models from the queue?\n\nLane model preferences will be cleared. The default env model is still used as a fallback until you add one again (or restart reseeds it). This cannot be undone.`)) return;
        call('model.clearAll').then((result) => {
          state.modelFetchPreview = null;
          toast(`Cleared ${result?.count ?? models.length} models`, 'warn');
          render();
        }).catch(fail);
      },
    },
  }, icon('🗑'), ' Clear all models');
  const modelFilterInput = h('input', {
    type: 'search',
    placeholder: 'Filter models…',
    'aria-label': 'Filter models',
    value: state.modelFilter ?? '',
    on: { input: (event) => { state.modelFilter = event.target.value; render(); } },
  });
  function buildFetchPreview() {
    const preview = state.modelFetchPreview;
    if (!preview) return null;
    const filterInput = h('input', {
      type: 'search',
      placeholder: 'Filter fetched models…',
      'aria-label': 'Filter fetched models',
      value: preview.filter ?? '',
      on: { input: (event) => { preview.filter = event.target.value; render(); } },
    });
    const needle = (preview.filter ?? '').toLowerCase();
    const visible = preview.models.filter((id) => !needle || id.toLowerCase().includes(needle));
    const existing = new Set(models.map((model) => model.identifier));
    const list = h('ul', { class: 'fetched-models', 'aria-label': `Models available from ${preview.provider}` });
    const shown = visible.slice(0, 200);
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
                render();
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
          render();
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
              render();
            },
          },
        }, 'Select filtered'),
        h('button', {
          class: 'small',
          type: 'button',
          on: { click: () => { preview.selected.clear(); render(); } },
        }, 'Clear selection'),
        addSelectedBtn,
        h('button', {
          class: 'small',
          type: 'button',
          on: { click: () => { state.modelFetchPreview = null; render(); } },
        }, icon('✕'), ' Discard preview'),
      ),
      visible.length > shown.length
        ? h('p', { class: 'small muted' }, `Showing ${shown.length} of ${visible.length} matching — refine the filter to see more.`)
        : null,
      list,
    );
  }
  const rowFor = (model, index) => {
    const availability = modelAvailability(model, now);
    const cooling = availability === 'cooling';
    const isNext = model.enabled && availability === 'ready' && model.identifier === nextIdentifier;
    const health = (state.modelHealth ?? []).find((h) => h.identifier === model.identifier);
    const healthMeta = health && health.runsTotal > 0 ? h('span', {
      class: 'small muted model-health',
      title: `Done: ${health.runsDone} · Failed: ${health.runsFailed} · Stopped: ${health.runsStopped} · Total: ${health.runsTotal}${health.lastError ? `\nLast error: ${health.lastError.slice(0, 200)}` : ''}`,
    }, [
      icon(health.runsFailed > 0 ? '❌' : health.runsStopped > 0 ? '⏹️' : '✅'),
      ` ${health.runsDone}/${health.runsTotal} done`,
      health.runsFailed > 0 ? h('span', { class: 'bad' }, ` · ${health.runsFailed} failed`) : null,
      health.runsStopped > 0 ? h('span', { class: 'warn' }, ` · ${health.runsStopped} stopped`) : null,
    ]) : null;
    const meta = h('div', { class: 'row model-meta' },
      h('span', { class: `badge ${availability}` }, badgeIcon(availability), ` ${availability}`),
      isNext ? h('span', { class: 'badge next' }, icon('▶'), ' next') : null,
      model.enabled && cooling
        ? h('span', {
          class: 'small warn model-cooldown',
          'data-cooldown': model.cooldown_until || '',
          'data-before': '⏳ cooling ',
          'data-after': '',
        }, `⏳ cooling ${coolingLeft(model.cooldown_until, now)}s`)
        : null,
      healthMeta,
    );
    const up = h('button', {
      class: 'small',
      type: 'button',
      title: `Move ${model.identifier} up`,
      'aria-label': `Move ${model.identifier} up`,
      disabled: index === 0,
      on: { click: () => move(index, -1) },
    }, icon('↑'));
    const down = h('button', {
      class: 'small',
      type: 'button',
      title: `Move ${model.identifier} down`,
      'aria-label': `Move ${model.identifier} down`,
      disabled: index === ids.length - 1,
      on: { click: () => move(index, 1) },
    }, icon('↓'));
    const retry = cooling ? h('button', {
      class: 'small',
      type: 'button',
      title: 'Clear the cooldown and make this model available now',
      on: { click: () => call('model.retry', { id: model.id }).catch(fail) },
    }, icon('🔄'), ' Retry now') : null;
    const remove = h('button', {
      class: 'small danger',
      type: 'button',
      title: `Remove ${model.identifier} from the queue`,
      'aria-label': `Remove ${model.identifier} from the queue`,
      on: {
        click: () => {
          if (!confirm(`Remove ${model.identifier} from the model queue?`)) return;
          call('model.remove', { id: model.id }).catch(fail);
        },
      },
    }, icon('🗑'));
    return h('li', {
      class: `model-row ${availability}${isNext ? ' is-next' : ''}`,
      'data-model-id': model.id,
      'data-identifier': model.identifier,
    },
      h('span', { class: 'model-rank', title: `Queue position ${index + 1}` }, `#${index + 1}`),
      h('div', { class: 'model-main' },
        h('code', { class: 'model-id', title: model.identifier }, model.identifier),
        meta,
      ),
      h('label', { class: 'row model-enabled', title: 'Enabled models take part in the selection queue' },
        h('input', {
          type: 'checkbox',
          checked: Boolean(model.enabled),
          'aria-label': `Enable ${model.identifier}`,
          on: {
            change: (event) => {
              call('model.setEnabled', { id: model.id, enabled: event.target.checked }).catch(fail);
            },
          },
        }),
        h('span', { class: 'small muted model-enabled-text' }, 'Enabled'),
      ),
      h('span', { class: 'row model-actions' }, up, down, retry, remove),
    );
  };
  const modelNeedle = (state.modelFilter ?? '').toLowerCase();
  const indexedRows = models
    .map((model, index) => ({ model, index }))
    .filter(({ model }) => !modelNeedle || model.identifier.toLowerCase().includes(modelNeedle));
  const capped = !state.modelsShowAll && indexedRows.length > CAP && !modelNeedle;
  const visibleRows = capped ? indexedRows.slice(0, CAP) : indexedRows;
  const rows = visibleRows.map(({ model, index }) => rowFor(model, index));
  let note = null;
  if (models.length === 0) {
    note = h('p', { class: 'notice' }, icon('💡'), ' No models in the queue yet. Add one below. The first model is the default; failures trigger cooldown and fallback to the next enabled model.');
  } else if (queue.enabled.length === 0) {
    note = h('p', { class: 'notice bad' }, icon('⛔'), ' No model is enabled — queued tasks will wait until you enable one.');
  } else if (queue.enabled.length < 2) {
    note = h('p', { class: 'notice warn' }, icon('⚠️'), ' Only one model enabled — a provider failure will stall/retry on the same model. Add a fallback model.');
  } else if (queue.ready.length === 0 && queue.cooling.length > 0) {
    note = h('p', { class: 'notice warn' }, icon('⏳'), ' All enabled models are cooling down — tasks wait until a cooldown expires or you use Retry now.');
  }
  const counts = [
    icon('✅'), ` ${queue.enabled.length} enabled · `,
    icon('🟢'), ` ${queue.ready.length} ready · `,
    icon('⏳'), ` ${queue.cooling.length} cooling · `,
    icon('⏸️'), ` ${queue.disabled.length} disabled`,
  ];
  return h('div', { class: 'stack models-page' },
    h('header', { class: 'spread page-header' },
      h('div', { class: 'stack tight' },
        h('h2', {}, icon('🧠'), ' Models'),
        h('p', { class: 'muted small' },
          'Top to bottom is the model queue. Each task uses the first ready model; a failed model cools down and is skipped until its timer ends.'),
      ),
      h('div', { class: 'row models-header-actions' },
        h('span', { class: 'muted small models-counts', role: 'status' }, ...counts),
        clearAllBtn,
      ),
    ),
    note,
    h('section', { class: 'panel stack' },
      h('div', { class: 'side-group' }, icon('➕'), ' Add to queue'),
      addForm,
      h('p', { class: 'small muted' },
        'Models are enabled when added. Use ↑↓ to set priority; a lane model preference is tried first, then the queue takes over.'),
    ),
    h('details', { class: 'panel stack api-helper', open: state.modelFetchPreview ? true : null },
      h('summary', {}, icon('🔄'), ' Fetch from opencode API'),
      apiForm,
      h('p', { class: 'small muted' },
        'Enter a provider ID (e.g., openai, anthropic, openscale) to preview its models, then tick only the ones to queue. Nothing is added automatically.'),
      buildFetchPreview(),
    ),
    models.length === 0
      ? null
      : h('div', { class: 'stack tight' },
        h('div', { class: 'row small' },
          modelFilterInput,
          h('span', { class: 'muted small', role: 'status' }, `${visibleRows.length} of ${models.length} shown`),
        ),
        h('ul', { class: 'model-list', 'aria-label': 'Model selection queue' }, ...rows),
        capped
          ? h('div', { class: 'row' },
            h('button', {
              class: 'small',
              type: 'button',
              on: { click: () => { state.modelsShowAll = true; render(); } },
            }, icon('👁'), ` Show all ${models.length} models`),
          )
          : state.modelsShowAll && !modelNeedle && models.length > CAP
            ? h('div', { class: 'row' },
              h('button', {
                class: 'small',
                type: 'button',
                on: { click: () => { state.modelsShowAll = false; render(); } },
              }, 'Show fewer'),
            )
            : null,
      ),
  );
}
async function fetchModelsFromApi(provider) {
  try {
    const result = await call('model.fetch', { provider });
    return result?.models ?? [];
  } catch (error) {
    fail(error);
    return [];
  }
}
/** Non-blocking validation of a model identifier against the opencode API. */
async function validateModelIdentifier(identifier) {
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


