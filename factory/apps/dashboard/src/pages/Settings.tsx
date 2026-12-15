import { useEffect, useRef, useState } from 'react';
import {
  GIT_POLICIES, PROMPT_VARIABLES, REVIEW_POLICIES, VERIFICATION_POLICIES,
  type AgentInfo, type GitPolicy, type Project, type ReviewPolicy, type VerificationPolicy,
} from '@factory/shared';
import { useAction, useArmed, useRequest } from '../hooks';
import { call } from '../realtime';
import { AgentOptions, ArmedButton, ErrorNote, StatusNote, errorMessage } from '../lib';

type SettingsValues = {
  reviewPolicy: string;
  verificationPolicy: string;
  gitPolicy: string;
  maxTurnsPerRun: number;
  maxTurnsPerItem: number;
  maxReviews: number;
  maxExecutionFailures: number;
  continuationPrompt?: string;
  reviewPrompt?: string;
  maintenancePrompt?: string;
  agent?: string;
  stageAgents?: { continue?: string; review?: string; maintenance?: string };
};

function formFromConfig(config: Project['config']) {
  return {
    reviewPolicy: config.reviewPolicy,
    verificationPolicy: config.verificationPolicy,
    gitPolicy: config.gitPolicy,
    maxTurnsPerRun: config.maxTurnsPerRun,
    maxTurnsPerItem: config.maxTurnsPerItem,
    maxReviews: config.maxReviews,
    maxExecutionFailures: config.maxExecutionFailures,
    continuationPrompt: config.continuationPrompt ?? '',
    reviewPrompt: config.reviewPrompt ?? '',
    maintenancePrompt: config.maintenancePrompt ?? '',
    agent: config.agent ?? '',
    stageAgents: {
      continue: config.stageAgents?.continue ?? '',
      review: config.stageAgents?.review ?? '',
      maintenance: config.stageAgents?.maintenance ?? '',
    },
  };
}

function settingsKey(values: SettingsValues): string {
  return JSON.stringify([
    values.reviewPolicy, values.verificationPolicy, values.gitPolicy,
    values.maxTurnsPerRun, values.maxTurnsPerItem, values.maxReviews, values.maxExecutionFailures,
    values.continuationPrompt ?? '', values.reviewPrompt ?? '', values.maintenancePrompt ?? '',
    values.agent ?? '',
    values.stageAgents?.continue ?? '', values.stageAgents?.review ?? '', values.stageAgents?.maintenance ?? '',
  ]);
}

function UnregisterSection({ projectId }: { projectId: string }) {
  const action = useAction();
  const armed = useArmed();
  return (
  <section className="panel">
    <h2>Unregister</h2>
    <p className="muted small">
      Remove this project. Tasks, executions, and history are deleted.
      The repository and its branches are not touched.
    </p>
    <ArmedButton
      armed={armed}
      busy={action.busy}
      className="danger"
      label="Unregister project"
      confirmLabel="Confirm unregister"
      title="Unregister this project from the factory"
      confirmTitle="Click again to unregister this project (repo files are not touched)"
      onConfirm={() => {
        void action.run(() => call('project.delete', { id: projectId }))
          .then((ok) => {
            if (ok) window.location.hash = '#/';
          });
      }}
    />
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

// Policy options single-source the shared enums: the label records
// are keyed by the policy unions, so a new backend policy fails tsc
// here instead of rendering a select with no matching option.
const REVIEW_LABELS: Record<ReviewPolicy, string> = {
  disabled: 'Off',
  always: 'On — after every completed task',
};
const VERIFICATION_LABELS: Record<VerificationPolicy, string> = {
  required: 'Required — block on failure',
  advisory: 'Advisory — warn, still commit',
  none: 'Off',
};
const GIT_LABELS: Record<GitPolicy, string> = {
  opencode_managed: 'Agent commits (checked for you)',
  factory_managed: 'Auto-commit leftovers',
  human_approval: 'Ask me before completing',
};
const policyFields = [
  { key: 'reviewPolicy', label: 'Review', options: REVIEW_POLICIES.map((value) => [value, REVIEW_LABELS[value]] as const) },
  { key: 'verificationPolicy', label: 'Verification', options: VERIFICATION_POLICIES.map((value) => [value, VERIFICATION_LABELS[value]] as const) },
  { key: 'gitPolicy', label: 'Commit policy', options: GIT_POLICIES.map((value) => [value, GIT_LABELS[value]] as const) },
] as const;
const limitFields = [
  { key: 'maxTurnsPerRun', label: 'Max turns per run (plan generator)', min: 1, max: 100 },
  { key: 'maxTurnsPerItem', label: 'Max turns per plan item', min: 1, max: 100 },
  { key: 'maxReviews', label: 'Max reviews per task', min: 0, max: 20 },
  { key: 'maxExecutionFailures', label: 'Max execution failures', min: 1, max: 50 },
] as const;

export function Settings({ project }: { project: Project }) {
  const action = useAction();
  const armed = useArmed();
  const defaults = useRequest<Record<string, string>>('prompt.defaults', {});
  const agents = useRequest<AgentInfo[]>('agent.list', {});
  const [preview, setPreview] = useState<string>();
  const [previewFor, setPreviewFor] = useState<string>();
  const [previewUnknown, setPreviewUnknown] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [activeField, setActiveField] = useState<'continuationPrompt' | 'reviewPrompt' | 'maintenancePrompt'>('continuationPrompt');
  const [form, setForm] = useState<SettingsValues>(() => formFromConfig(project.config));

  const limitsInvalid = [form.maxTurnsPerRun, form.maxTurnsPerItem, form.maxReviews, form.maxExecutionFailures]
    .some((value) => Number.isNaN(value));

  // Baseline = the config the form last agreed with (mount or own save).
  // Dirtiness and conflicts are measured against it, never against the
  // live snapshot config: an external save must not make a clean form
  // read as edited. Settings is keyed by project.id at the call site,
  // so mount state always starts from the right project's config.
  const [baselineKey, setBaselineKey] = useState(() => settingsKey(project.config));
  const configKey = settingsKey(project.config);
  const formDirty = settingsKey(form) !== baselineKey;
  // Two tabs editing the same workflow would silently last-save-wins:
  // if the saved config moved under a dirty form, say so before saving.
  const conflict = formDirty && configKey !== baselineKey;

  // Saved elsewhere while this form was clean: adopt silently.
  useEffect(() => {
    if (formDirty || configKey === baselineKey) return;
    setBaselineKey(configKey);
    setForm(formFromConfig(project.config));
    setPreview(undefined);
    setPreviewFor(undefined);
    setPreviewUnknown([]);
  }, [project.config, configKey, baselineKey, formDirty]);

  // Warn before losing unsaved workflow edits to a tab close/refresh.
  // (Route changes unmount silently by design; closing the tab is the
  // destructive case worth one prompt.)
  useEffect(() => {
    if (!formDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [formDirty]);


  const updateForm = <K extends keyof SettingsValues>(key: K, value: SettingsValues[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const promptRefs = useRef<Partial<Record<string, HTMLTextAreaElement | null>>>({});
  // Insert at the caret (the old append-at-end buried variables after
  // long built-in prompts), spacing off word characters, then restore
  // focus + caret after the inserted token.
  const insertVariable = (variable: string) => {
    const field = promptRefs.current[activeField];
    const value = form[activeField] ?? '';
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? start;
    const pad = (ch: string | undefined) => (ch && /[\w}]/.test(ch) ? ' ' : '');
    const text = `${pad(value[start - 1])}{{${variable}}}${pad(value[end])}`;
    updateForm(activeField, `${value.slice(0, start)}${text}${value.slice(end)}`);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + text.length, start + text.length);
    });
  };
  const setStageAgent = (stage: 'continue' | 'review' | 'maintenance', value: string) => {
    setForm((f) => ({
      ...f,
      stageAgents: {
        continue: stage === 'continue' ? value : f.stageAgents?.continue ?? '',
        review: stage === 'review' ? value : f.stageAgents?.review ?? '',
        maintenance: stage === 'maintenance' ? value : f.stageAgents?.maintenance ?? '',
      },
    }));
  };

  const agentFields = [
    { label: 'Default agent (all stages)', placeholder: 'OpenCode default', value: form.agent ?? '', onChange: (value: string) => updateForm('agent', value) },
    { label: 'Work agent', placeholder: 'Default agent', value: form.stageAgents?.continue ?? '', onChange: (value: string) => setStageAgent('continue', value) },
    { label: 'Review agent', placeholder: 'Default agent', value: form.stageAgents?.review ?? '', onChange: (value: string) => setStageAgent('review', value) },
    { label: 'Prompt-job agent', placeholder: 'Default agent', value: form.stageAgents?.maintenance ?? '', onChange: (value: string) => setStageAgent('maintenance', value) },
  ];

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
      setPreview(`Preview failed: ${errorMessage(failure)}`);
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
              setBaselineKey(settingsKey({ ...project.config, ...form }));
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
                  ref={(el) => { promptRefs.current[field.key] = el; }}
                  rows={field.key === 'continuationPrompt' ? 8 : 5}
                  value={form[field.key]}
                  placeholder="Empty = built-in prompt."
                  onFocus={() => setActiveField(field.key)}
                  onChange={(event) => updateForm(field.key, event.target.value)}
                />
              </label>
              <div className="row spread">
                <span className="muted small">{field.hint}</span>
                <span className="row">
                  {defaults.data && (form[field.key] ?? '') === defaults.data[field.template] ? (
                    <button type="button" disabled title="Already the built-in prompt">Load built-in</button>
                  ) : (form[field.key] ?? '') ? (
                    <ArmedButton
                      armed={armed}
                      armKey={`load-builtin:${field.key}`}
                      busy={action.busy}
                      label="Load built-in"
                      confirmLabel="Confirm replace"
                      title="Replace this prompt with the built-in (then Save to keep it)"
                      confirmTitle="Click again to replace this prompt with the built-in"
                      onConfirm={() => updateForm(field.key, defaults.data?.[field.template] ?? '')}
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={!defaults.data}
                      onClick={() => updateForm(field.key, defaults.data?.[field.template] ?? form[field.key] ?? '')}
                    >
                      Load built-in
                    </button>
                  )}
                  <button type="button" onClick={() => updateForm(field.key, '')}>
                    Clear
                  </button>
                  <button type="button" onClick={() => void showPreview(field.template, form[field.key] ?? '', field.key)}>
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
                  onClick={() => insertVariable(variable)}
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
            {policyFields.map((field) => (
              <label key={field.key}>
                {field.label}
                <select
                  value={form[field.key]}
                  onChange={(event) => updateForm(field.key, event.target.value)}
                >
                  {field.options.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </section>

        <section className="panel form">
          <h2>Agents</h2>
          <p className="muted small">
            OpenCode agent per stage. Empty = OpenCode default. Prompt-line per-run
            pins and prompt-job agents override these. Read-only agents (e.g. plan)
            cannot edit files — best for Review and quick prompts.
          </p>
          <AgentOptions agents={agents.data} id="agent-options" />
          <div className="field-grid two">
            {agentFields.map((field) => (
              <label key={field.label}>
                {field.label}
                <input
                  list="agent-options"
                  value={field.value}
                  placeholder={field.placeholder}
                  onChange={(event) => field.onChange(event.target.value)}
                />
              </label>
            ))}
          </div>
        </section>

        <section className="panel form">
          <h2>Limits</h2>
          <div className="field-grid">
            {limitFields.map((field) => (
              <label key={field.key}>
                {field.label}
                <input
                  type="number"
                  min={field.min}
                  max={field.max}
                  value={Number.isNaN(form[field.key]) ? '' : form[field.key]}
                  onChange={(event) => updateForm(
                    field.key,
                    event.target.value.trim() === '' ? Number.NaN : Number(event.target.value),
                  )}
                />
              </label>
            ))}
          </div>
          <p className="muted small">Retry on a blocked task resets these counters.</p>
        </section>

        <ErrorNote when={conflict}>            Settings were saved elsewhere (another tab or window) while you were editing.
            Saving below overwrites those values.{' '}
            <button
              type="button"
              onClick={() => {
                setForm(formFromConfig(project.config));
                setBaselineKey(configKey);
              }}
            >
              Reload saved values
            </button>
        </ErrorNote>
        <div className="save-bar">
          <ErrorNote when={action.error}>{action.error}</ErrorNote>
          <ErrorNote when={defaults.error}>Built-in prompts failed to load: {defaults.error}</ErrorNote>
          <ErrorNote when={agents.error}>Agent list failed to load (free text still works): {agents.error}</ErrorNote>
          <ErrorNote when={limitsInvalid}>Fill in every limit (empty fields cannot be saved).</ErrorNote>
          <StatusNote when={saved && !action.error && !formDirty}>Saved.</StatusNote>
          {formDirty ? <span className="warn-text small">● Unsaved changes</span> : null}
          <button type="submit" className="primary" disabled={action.busy || limitsInvalid || !formDirty}>Save workflow</button>
        </div>
      </form>

      <UnregisterSection projectId={project.id} />
    </div>
  );
}
