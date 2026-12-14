import { useEffect, useRef, useState } from 'react';
import { PROMPT_VARIABLES, type AgentInfo, type Project } from '@factory/shared';
import { useAction, useArmed, useRequest } from '../hooks';
import { call } from '../realtime';
import { ErrorNote, StatusNote } from '../lib';

type SettingsValues = {
  reviewPolicy: string;
  verificationPolicy: string;
  gitPolicy: string;
  maxContinuations: number;
  maxReviews: number;
  maxExecutionFailures: number;
  continuationPrompt?: string;
  reviewPrompt?: string;
  maintenancePrompt?: string;
  agent?: string;
  stageAgents?: { continue?: string; review?: string; maintenance?: string };
};

function settingsKey(values: SettingsValues): string {
  return JSON.stringify([
    values.reviewPolicy, values.verificationPolicy, values.gitPolicy,
    values.maxContinuations, values.maxReviews, values.maxExecutionFailures,
    values.continuationPrompt ?? '', values.reviewPrompt ?? '', values.maintenancePrompt ?? '',
    values.agent ?? '',
    values.stageAgents?.continue ?? '', values.stageAgents?.review ?? '', values.stageAgents?.maintenance ?? '',
  ]);
}

function UnregisterSection({ projectId }: { projectId: string }) {
  const action = useAction();
  const { isArmed, arm } = useArmed();
  return (
  <section className="panel">
    <h2>Unregister</h2>
    <p className="muted small">
      Remove this project. Tasks, executions, and history are deleted.
      The repository and its branches are not touched.
    </p>
    <button
      className="danger"
      disabled={action.busy}
      title={isArmed()
        ? 'Click again to unregister this project (repo files are not touched)'
        : 'Unregister this project from the factory'}
      onClick={() => arm(() => {
        void action.run(() => call('project.delete', { id: projectId }))
          .then((ok) => {
            if (ok) window.location.hash = '#/';
          });
      })}
    >
      {isArmed() ? 'Confirm unregister' : 'Unregister project'}
    </button>
  </section>
  );
}

const promptFields = [
  {
    key: 'continuationPrompt', template: 'continue',
    label: 'Work prompt — plan files',
    hint: 'Runs against the queued plan file. Empty = built-in.',
  },
  {
    key: 'reviewPrompt', template: 'review',
    label: 'Review prompt',
    hint: 'Runs only when Review is enabled below. Empty = built-in.',
  },
  {
    key: 'maintenancePrompt', template: 'maintenance',
    label: 'Prompt-job wrapper',
    hint: 'Wraps every Prompt job. Most people leave this built-in. Empty = built-in.',
  },
] as const;

export function Settings({ project }: { project: Project }) {
  const action = useAction();
  const defaults = useRequest<Record<string, string>>('prompt.defaults', {});
  const agents = useRequest<AgentInfo[]>('agent.list', {});
  const [preview, setPreview] = useState<string>();
  const [previewFor, setPreviewFor] = useState<string>();
  const [previewUnknown, setPreviewUnknown] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [activeField, setActiveField] = useState<'continuationPrompt' | 'reviewPrompt' | 'maintenancePrompt'>('continuationPrompt');
  const [form, setForm] = useState({
    reviewPolicy: project.config.reviewPolicy,
    verificationPolicy: project.config.verificationPolicy,
    gitPolicy: project.config.gitPolicy,
    maxContinuations: project.config.maxContinuations,
    maxReviews: project.config.maxReviews,
    maxExecutionFailures: project.config.maxExecutionFailures,
    continuationPrompt: project.config.continuationPrompt ?? '',
    reviewPrompt: project.config.reviewPrompt ?? '',
    maintenancePrompt: project.config.maintenancePrompt ?? '',
    agent: project.config.agent ?? '',
    stageAgents: {
      continue: project.config.stageAgents?.continue ?? '',
      review: project.config.stageAgents?.review ?? '',
      maintenance: project.config.stageAgents?.maintenance ?? '',
    },
  });

  const limitsInvalid = [form.maxContinuations, form.maxReviews, form.maxExecutionFailures]
    .some((value) => Number.isNaN(value));

  useEffect(() => {
    setForm({
      reviewPolicy: project.config.reviewPolicy,
      verificationPolicy: project.config.verificationPolicy,
      gitPolicy: project.config.gitPolicy,
      maxContinuations: project.config.maxContinuations,
      maxReviews: project.config.maxReviews,
      maxExecutionFailures: project.config.maxExecutionFailures,
      continuationPrompt: project.config.continuationPrompt ?? '',
      reviewPrompt: project.config.reviewPrompt ?? '',
      maintenancePrompt: project.config.maintenancePrompt ?? '',
      agent: project.config.agent ?? '',
      stageAgents: {
        continue: project.config.stageAgents?.continue ?? '',
        review: project.config.stageAgents?.review ?? '',
        maintenance: project.config.stageAgents?.maintenance ?? '',
      },
    });
    setPreview(undefined);
    setPreviewFor(undefined);
    setPreviewUnknown([]);
    setSaved(false);
    baselineRef.current = settingsKey(project.config);
    setConflict(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Warn before losing unsaved workflow edits to a tab close/refresh.
  // (Route changes unmount silently by design; closing the tab is the
  // destructive case worth one prompt.)
  const formDirty = (
    form.reviewPolicy !== project.config.reviewPolicy
    || form.verificationPolicy !== project.config.verificationPolicy
    || form.gitPolicy !== project.config.gitPolicy
    || form.maxContinuations !== project.config.maxContinuations
    || form.maxReviews !== project.config.maxReviews
    || form.maxExecutionFailures !== project.config.maxExecutionFailures
    || form.continuationPrompt !== (project.config.continuationPrompt ?? '')
    || form.reviewPrompt !== (project.config.reviewPrompt ?? '')
    || form.maintenancePrompt !== (project.config.maintenancePrompt ?? '')
    || form.agent !== (project.config.agent ?? '')
    || form.stageAgents?.continue !== (project.config.stageAgents?.continue ?? '')
    || form.stageAgents?.review !== (project.config.stageAgents?.review ?? '')
    || form.stageAgents?.maintenance !== (project.config.stageAgents?.maintenance ?? '')
  );
  useEffect(() => {
    if (!formDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [formDirty]);

  // Two tabs editing the same workflow would silently last-save-wins:
  // if the saved config changes under a dirty form, say so before saving.
  const [conflict, setConflict] = useState(false);
  const baselineRef = useRef(settingsKey(project.config));
  const formDirtyRef = useRef(formDirty);
  formDirtyRef.current = formDirty;
  useEffect(() => {
    if (settingsKey(project.config) !== baselineRef.current && formDirtyRef.current) {
      setConflict(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.config]);



  const setStageAgent = (stage: 'continue' | 'review' | 'maintenance', value: string) => {
    setForm({ ...form, stageAgents: { ...(form.stageAgents ?? {}), [stage]: value } });
  };

  const showPreview = async (template: string, prompt: string, fieldKey: string) => {
    setPreviewFor(fieldKey);
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId: project.id,
        template,
        ...(prompt.trim() ? { prompt } : {}),
      });
      setPreview(result.prompt);
      setPreviewUnknown(result.unknown);
    } catch (failure) {
      setPreview(`Preview failed: ${failure instanceof Error ? failure.message : String(failure)}`);
      setPreviewUnknown([]);
    }
  };

  return (
    <div className="stack">
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          setSaved(false);
          const stageAgents = Object.fromEntries(
            Object.entries(form.stageAgents ?? {}).filter(([, value]) => value.trim()),
          );
          void action.run(() => call('project.update', {
            id: project.id,
            config: {
              ...form,
              agent: form.agent?.trim() || undefined,
              stageAgents: Object.keys(stageAgents).length > 0 ? stageAgents : undefined,
            },
          })).then((ok) => {
            if (ok) {
              setSaved(true);
              baselineRef.current = settingsKey({ ...project.config, ...form });
              setConflict(false);
            }
          });
        }}
      >
        <section className="panel form">
          <h2>Prompts</h2>
          <p className="muted small">
            Stage order: Work → Review → Verification → Commit check → Next in queue.
          </p>
          {promptFields.map((field) => (
            <div className="stack" key={field.key} style={{ gap: 6 }}>
              <label>
                {field.label}
                <textarea
                  rows={field.key === 'continuationPrompt' ? 8 : 5}
                  value={form[field.key]}
                  placeholder="Empty = built-in prompt."
                  onFocus={() => setActiveField(field.key)}
                  onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}
                />
              </label>
              <div className="row spread">
                <span className="muted small">{field.hint}</span>
                <span className="row">
                  <button
                    type="button"
                    disabled={!defaults.data}
                    onClick={() => setForm({
                      ...form, [field.key]: defaults.data?.[field.template] ?? form[field.key],
                    })}
                  >
                    Load built-in
                  </button>
                  <button type="button" onClick={() => setForm({ ...form, [field.key]: '' })}>
                    Clear
                  </button>
                  <button type="button" onClick={() => void showPreview(field.template, form[field.key], field.key)}>
                    Preview
                  </button>
                </span>
              </div>
              {preview && previewFor === field.key ? (
                <div>
                  <div className="muted small">
                    Preview (example task){previewUnknown.length > 0
                      ? ` — unknown variables render blank: ${previewUnknown.map((name) => `{{${name}}}`).join(', ')}`
                      : ''}
                  </div>
                  <pre className="output">{preview}</pre>
                </div>
              ) : null}
            </div>
          ))}
          <details>
            <summary className="small muted">
              Insert a variable into the focused prompt (now:{' '}
              {promptFields.find((field) => field.key === activeField)?.label})
            </summary>
            <div className="row" style={{ marginTop: 8 }}>
              {PROMPT_VARIABLES.map((variable) => (
                <button
                  key={variable}
                  type="button"
                  className="small"
                  onClick={() => setForm({
                    ...form,
                    [activeField]: `${form[activeField]} {{{{${variable}}}}}`,
                  })}
                >
                  {`{{${variable}}}`}
                </button>
              ))}
            </div>
          </details>
        </section>

        <section className="panel form">
          <h2>Stages</h2>
          <div className="field-grid">
            <label>
              Review
              <select
                value={form.reviewPolicy}
                onChange={(event) => setForm({
                  ...form,
                  reviewPolicy: event.target.value as typeof form.reviewPolicy,
                })}
              >
                <option value="disabled">Off</option>
                <option value="always">On — after every completed task</option>
              </select>
            </label>
            <label>
              Verification
              <select
                value={form.verificationPolicy}
                onChange={(event) => setForm({
                  ...form,
                  verificationPolicy: event.target.value as typeof form.verificationPolicy,
                })}
              >
                <option value="none">Off</option>
                <option value="advisory">Advisory — warn, still commit</option>
                <option value="required">Required — block on failure</option>
              </select>
            </label>
            <label>
              Commit policy
              <select
                value={form.gitPolicy}
                onChange={(event) => setForm({
                  ...form,
                  gitPolicy: event.target.value as typeof form.gitPolicy,
                })}
              >
                <option value="opencode_managed">Agent commits (checked for you)</option>
                <option value="factory_managed">Auto-commit leftovers</option>
                <option value="human_approval">Ask me before completing</option>
              </select>
            </label>
          </div>
        </section>

        <section className="panel form">
          <h2>Agents</h2>
          <p className="muted small">
            OpenCode agent per stage. Empty = OpenCode default. Composer per-run
            pins and prompt-job agents override these. Read-only agents (e.g. plan)
            cannot edit files — best for Review and quick prompts.
          </p>
          <datalist id="agent-options">
            {(agents.data ?? []).map((agent) => (
              <option key={agent.id} value={agent.id}>{agent.description || agent.name}</option>
            ))}
          </datalist>
          <div className="field-grid">
            <label>
              Default agent (all stages)
              <input
                list="agent-options"
                value={form.agent ?? ''}
                onChange={(event) => setForm({ ...form, agent: event.target.value })}
                placeholder="OpenCode default"
              />
            </label>
            <label>
              Work agent
              <input
                list="agent-options"
                value={form.stageAgents?.continue ?? ''}
                onChange={(event) => setStageAgent('continue', event.target.value)}
                placeholder="Default agent"
              />
            </label>
            <label>
              Review agent
              <input
                list="agent-options"
                value={form.stageAgents?.review ?? ''}
                onChange={(event) => setStageAgent('review', event.target.value)}
                placeholder="Default agent"
              />
            </label>
            <label>
              Prompt-job agent
              <input
                list="agent-options"
                value={form.stageAgents?.maintenance ?? ''}
                onChange={(event) => setStageAgent('maintenance', event.target.value)}
                placeholder="Default agent"
              />
            </label>
          </div>
        </section>

        <section className="panel form">
          <h2>Limits</h2>
          <div className="field-grid">
            <label>
              Max continuations per task
              <input
                type="number"
                min={1}
                max={100}
                value={Number.isNaN(form.maxContinuations) ? '' : form.maxContinuations}
                onChange={(event) => setForm({
                  ...form,
                  maxContinuations: event.target.value.trim() === '' ? Number.NaN : Number(event.target.value),
                })}
              />
            </label>
            <label>
              Max reviews per task
              <input
                type="number"
                min={0}
                max={20}
                value={Number.isNaN(form.maxReviews) ? '' : form.maxReviews}
                onChange={(event) => setForm({
                  ...form,
                  maxReviews: event.target.value.trim() === '' ? Number.NaN : Number(event.target.value),
                })}
              />
            </label>
            <label>
              Max execution failures
              <input
                type="number"
                min={1}
                max={50}
                value={Number.isNaN(form.maxExecutionFailures) ? '' : form.maxExecutionFailures}
                onChange={(event) => setForm({
                  ...form,
                  maxExecutionFailures: event.target.value.trim() === '' ? Number.NaN : Number(event.target.value),
                })}
              />
            </label>
          </div>
          <p className="muted small">Retry on a blocked task resets these counters.</p>
        </section>

        <ErrorNote when={conflict}>            Settings were saved elsewhere (another tab or window) while you were editing.
            Saving below overwrites those values.{' '}
            <button
              type="button"
              onClick={() => {
                setForm({
                  reviewPolicy: project.config.reviewPolicy,
                  verificationPolicy: project.config.verificationPolicy,
                  gitPolicy: project.config.gitPolicy,
                  maxContinuations: project.config.maxContinuations,
                  maxReviews: project.config.maxReviews,
                  maxExecutionFailures: project.config.maxExecutionFailures,
                  continuationPrompt: project.config.continuationPrompt ?? '',
                  reviewPrompt: project.config.reviewPrompt ?? '',
                  maintenancePrompt: project.config.maintenancePrompt ?? '',
                  agent: project.config.agent ?? '',
                  stageAgents: {
                    continue: project.config.stageAgents?.continue ?? '',
                    review: project.config.stageAgents?.review ?? '',
                    maintenance: project.config.stageAgents?.maintenance ?? '',
                  },
                });
                baselineRef.current = settingsKey(project.config);
                setConflict(false);
              }}
            >
              Reload saved values
            </button>
        </ErrorNote>
        <div className="save-bar">
          <ErrorNote when={action.error}>{action.error}</ErrorNote>
          {limitsInvalid ? (
            <span className="error small">Fill in every limit (empty fields cannot be saved).</span>
          ) : null}
          <StatusNote when={saved && !action.error}>Saved.</StatusNote>
          <button type="submit" className="primary" disabled={action.busy || limitsInvalid}>Save workflow</button>
        </div>
      </form>

      <UnregisterSection projectId={project.id} />
    </div>
  );
}
