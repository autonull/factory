import { useEffect, useState } from 'react';
import {
  GIT_POLICIES, REVIEW_POLICIES, VERIFICATION_POLICIES,
  type AgentInfo, type GitPolicy, type Project, type ReviewPolicy, type VerificationPolicy,
} from '@factory/shared';
import { useAction, useArmed, useRequest } from '../hooks';
import { call } from '../realtime';
import { AgentOptions, ArmedButton, ErrorNote, StatusNote } from '../lib';
import { PromptFields } from './PromptFields';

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
  const [saved, setSaved] = useState(false);
  // Bumped by the adopt-effect below; PromptFields clears its
  // preview state on change (was: inline clears here, pre-extraction).
  const [adoptKey, setAdoptKey] = useState(0);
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
    setAdoptKey((k) => k + 1);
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
        <PromptFields
          projectId={project.id}
          values={{
            continuationPrompt: form.continuationPrompt,
            reviewPrompt: form.reviewPrompt,
            maintenancePrompt: form.maintenancePrompt,
          }}
          onChange={(key, value) => updateForm(key, value)}
          defaults={defaults.data}
          armed={armed}
          busy={action.busy}
          adoptKey={adoptKey}
        />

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
