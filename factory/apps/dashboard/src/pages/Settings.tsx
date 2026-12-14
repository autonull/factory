import { useEffect, useState } from 'react';
import type { Project } from '@factory/shared';
import { useAction, useRequest } from '../hooks';
import { call } from '../realtime';
import { PROMPT_VARIABLE_LIST } from '../lib';

export function Settings({ project }: { project: Project }) {
  const action = useAction();
  const defaults = useRequest<Record<string, string>>('prompt.defaults', {});
  const [preview, setPreview] = useState<string>();
  const [previewUnknown, setPreviewUnknown] = useState<string[]>([]);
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
  });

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
    });
  }, [project.id]);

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

  const showPreview = async (template: string, prompt: string) => {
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
          void action.run(() => call('project.update', {
            id: project.id,
            config: form,
          }));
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
                  <button type="button" onClick={() => void showPreview(field.template, form[field.key])}>
                    Preview
                  </button>
                </span>
              </div>
            </div>
          ))}
          <details>
            <summary className="small muted">Insert a variable into the focused prompt</summary>
            <div className="row" style={{ marginTop: 8 }}>
              {PROMPT_VARIABLE_LIST.map((variable) => (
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
          {preview ? (
            <div>
              <div className="muted small">
                Preview (example task){previewUnknown.length > 0
                  ? ` — unknown variables render blank: ${previewUnknown.map((name) => `{{${name}}}`).join(', ')}`
                  : ''}
              </div>
              <pre className="output">{preview}</pre>
            </div>
          ) : null}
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
          <h2>Limits</h2>
          <div className="field-grid">
            <label>
              Max continuations per task
              <input
                type="number"
                min={1}
                value={form.maxContinuations}
                onChange={(event) => setForm({
                  ...form,
                  maxContinuations: Number(event.target.value),
                })}
              />
            </label>
            <label>
              Max reviews per task
              <input
                type="number"
                min={0}
                value={form.maxReviews}
                onChange={(event) => setForm({
                  ...form,
                  maxReviews: Number(event.target.value),
                })}
              />
            </label>
            <label>
              Max execution failures
              <input
                type="number"
                min={1}
                value={form.maxExecutionFailures}
                onChange={(event) => setForm({
                  ...form,
                  maxExecutionFailures: Number(event.target.value),
                })}
              />
            </label>
          </div>
          <p className="muted small">Retry on a blocked task resets these counters.</p>
        </section>

        <div className="save-bar">
          {action.error ? <span className="error small">{action.error}</span> : null}
          <button type="submit" className="primary" disabled={action.busy}>Save workflow</button>
        </div>
      </form>

      <section className="panel">
        <h2>Unregister</h2>
        <p className="muted small">
          Remove this project. Tasks, executions, and history are deleted.
          The repository and its branches are not touched.
        </p>
        <button
          className="danger"
          disabled={action.busy}
          onClick={() => {
            if (!confirm(`Unregister ${project.name}?`)) return;
            void action.run(() => call('project.delete', { id: project.id }))
              .then((ok) => {
                if (ok) window.location.hash = '#/';
              });
          }}
        >
          Unregister project
        </button>
      </section>
    </div>
  );
}
