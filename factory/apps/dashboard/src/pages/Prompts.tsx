import { useEffect, useRef, useState } from 'react';
import type { MaintenanceJob, Model, Project, Snapshot } from '@factory/shared';
import { useAction, useRequest } from '../hooks';
import { call } from '../realtime';
import { Badge, formatTime, type BuiltInTemplate } from '../lib';

interface JobFormValues {
  name: string;
  description: string;
  prompt: string;
  schedule: string;
  cooldownMinutes: number;
  requireCommit: boolean;
  modelId: string;
}

const EMPTY_JOB: JobFormValues = {
  name: '',
  description: '',
  prompt: '',
  schedule: 'manual',
  cooldownMinutes: 1440,
  requireCommit: true,
  modelId: '',
};

function JobEditor({
  title,
  initial,
  models,
  submitLabel,
  busy,
  onSave,
  onCancel,
}: {
  title: string;
  initial: JobFormValues;
  models: Model[];
  submitLabel: string;
  busy: boolean;
  onSave: (values: JobFormValues) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const set = (patch: Partial<JobFormValues>) => setValues((current) => ({ ...current, ...patch }));

  return (
    <form
      className="editor form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(values);
      }}
    >
      <h3>{title}</h3>
      <div className="field-grid">
        <label>
          Name
          <input required value={values.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Refactor and clean up" />
        </label>
        <label>
          Schedule
          <select value={values.schedule} onChange={(e) => set({ schedule: e.target.value })}>
            <option value="manual">Manual — runs when you click Run</option>
            <option value="on_idle">When idle — fallback when queue is empty</option>
          </select>
        </label>
        <label>
          Preferred model
          <select value={values.modelId} onChange={(e) => set({ modelId: e.target.value })}>
            <option value="">Auto (queue order)</option>
            {models.map((model) => (
              <option key={model.id} value={model.id}>{model.identifier}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Description (optional)
        <input value={values.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <label>
        Prompt
        <textarea
          required
          rows={9}
          value={values.prompt}
          onChange={(e) => set({ prompt: e.target.value })}
          placeholder={'Use {{task.plan}} for the queued plan file, {{project.name}} {{git.branch}} …'}
        />
      </label>
      <div className="row">
        <label className="row">
          <input
            type="checkbox"
            checked={values.requireCommit}
            onChange={(e) => set({ requireCommit: e.target.checked })}
          />
          Require a commit when files change
        </label>
        {values.schedule === 'on_idle' ? (
          <label className="row">
            Cooldown (minutes)
            <input
              type="number"
              min={1}
              value={Number.isNaN(values.cooldownMinutes) ? '' : values.cooldownMinutes}
              onChange={(e) => set({ cooldownMinutes: Number(e.target.value) })}
              onBlur={(e) => {
                const value = Number(e.target.value);
                if (!Number.isInteger(value) || value < 1) set({ cooldownMinutes: 1440 });
              }}
            />
          </label>
        ) : null}
      </div>
      <div className="row">
        <button type="submit" className="primary" disabled={busy || Number.isNaN(values.cooldownMinutes)}>{submitLabel}</button>
        <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function PromptJobs({
  project,
  jobs,
  models,
}: {
  project: Project;
  jobs: MaintenanceJob[];
  models: Model[];
}) {
  const action = useAction();
  const [runPlan, setRunPlan] = useState('');
  const [runRepeat, setRunRepeat] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string>();
  const [preview, setPreview] = useState<{ jobId: string; title: string; text: string; unknown: string[] }>();
  const [notice, setNotice] = useState('');
  const [armedJobId, setArmedJobId] = useState<string>();

  const modelName = (job: MaintenanceJob) => {
    const modelId = typeof job.meta.modelId === 'string' ? job.meta.modelId : null;
    return models.find((model) => model.id === modelId)?.identifier ?? 'auto';
  };

  const runJob = (job: MaintenanceJob) => {
    void action.run(() => call('promptJob.run', {
      id: job.id,
      ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      repeat: runRepeat,
    })).then((ok) => {
      if (ok) {
        setNotice(
          `Queued “${job.name}”${runRepeat > 1 ? ` ×${runRepeat}` : ''}`
          + `${runPlan.trim() ? ` with plan ${runPlan.trim()}` : ''} in ${project.name}.`,
        );
      }
    });
  };

  const showPreview = async (job: MaintenanceJob) => {
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId: project.id,
        template: 'maintenance',
        prompt: job.prompt,
        maintenanceJobId: job.id,
        ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      });
      setPreview({ jobId: job.id, title: job.name, text: result.prompt, unknown: result.unknown });
    } catch (failure) {
      setPreview({
        jobId: job.id,
        title: job.name,
        text: `Preview failed: ${failure instanceof Error ? failure.message : String(failure)}`,
        unknown: [],
      });
    }
  };

  const toValues = (job: MaintenanceJob): JobFormValues => ({
    name: job.name,
    description: job.description ?? '',
    prompt: job.prompt,
    schedule: job.schedule,
    cooldownMinutes: job.cooldownMinutes,
    requireCommit: job.meta.requireCommit !== false,
    modelId: typeof job.meta.modelId === 'string' ? job.meta.modelId : '',
  });

  return (
    <div className="stack">
      <section className="panel">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Prompt jobs</h2>
          <div className="row">
            <button className="primary" onClick={() => { setCreating((value) => !value); setEditingId(undefined); }}>
              {creating ? 'Close new job' : 'New prompt job'}
            </button>
          </div>
        </div>
        <p className="muted small">
          A prompt job is a terminal tab, saved: name it once, then Run it any time.
          Runs join this project’s queue in order.
        </p>
        <div className="run-bar">
          <label>
            Plan file for runs (optional)
            <input
              value={runPlan}
              onChange={(e) => setRunPlan(e.target.value)}
              placeholder="TODO.md"
            />
          </label>
          <label>
            Repeat
            <input
              type="number"
              min={1}
              max={20}
              value={runRepeat}
              onChange={(e) => setRunRepeat(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
            />
          </label>
        </div>
        {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
        {notice ? (
          <p className="small" role="status">
            {notice}{' '}
            <a href={`#/projects/${project.id}`}>Open the lane to watch</a>
          </p>
        ) : null}
      </section>

      {creating ? (
        <JobEditor
          key="new"
          title="New prompt job"
          initial={EMPTY_JOB}
          models={models}
          submitLabel="Create job"
          busy={action.busy}
          onCancel={() => setCreating(false)}
          onSave={(values) => {
            void action.run(() => call('promptJob.create', {
              projectId: project.id,
              ...values,
              description: values.description || undefined,
              modelId: values.modelId || null,
            })).then((ok) => { if (ok) setCreating(false); });
          }}
        />
      ) : null}

      {jobs.length === 0 && !creating ? (
        <div className="empty panel">No prompt jobs yet for this project. Add a built-in above or create your own.</div>
      ) : (
        jobs.map((job) => (
          <article className="panel job-card" key={job.id}>
            <div className="spread">
              <div className="row">
                <h3>{job.name}</h3>
                <Badge value={job.enabled ? (job.schedule === 'on_idle' ? 'when idle' : 'manual') : 'paused'} />
              </div>
              <span className="small muted">{modelName(job)}</span>
            </div>
            {job.description ? <p className="muted small">{job.description}</p> : null}
            <p className="small muted">
              {job.executionCount} run{job.executionCount === 1 ? '' : 's'}
              {job.lastRunAt ? ` · last ${formatTime(job.lastRunAt)}` : ' · never run'}
              {' · '}{job.meta.requireCommit === false ? 'commit optional' : 'commit required if files change'}
            </p>
            {editingId === job.id ? (
              <JobEditor
                key={job.id}
                title={`Edit ${job.name}`}
                initial={toValues(job)}
                models={models}
                submitLabel="Save job"
                busy={action.busy}
                onCancel={() => setEditingId(undefined)}
                onSave={(values) => {
                  void action.run(() => call('promptJob.update', {
                    id: job.id, ...values, modelId: values.modelId || null,
                  })).then((ok) => { if (ok) setEditingId(undefined); });
                }}
              />
            ) : (
              <div className="row">
                <button className="primary" disabled={action.busy || !job.enabled} onClick={() => runJob(job)}>
                  ▶ Run{runRepeat > 1 ? ` ×${runRepeat}` : ''}
                </button>
                <button disabled={action.busy} onClick={() => void showPreview(job)}>Preview</button>
                <button disabled={action.busy} onClick={() => { setEditingId(job.id); setCreating(false); }}>Edit</button>
                <button
                  disabled={action.busy}
                  onClick={() => void action.run(() => call('promptJob.update', { id: job.id, enabled: !job.enabled }))}
                >
                  {job.enabled ? 'Pause' : 'Enable'}
                </button>
                <button
                  className="danger"
                  disabled={action.busy}
                  title={armedJobId === job.id
                    ? 'Click again to delete this prompt job'
                    : 'Delete this prompt job'}
                  onClick={() => {
                    if (armedJobId !== job.id) {
                      setArmedJobId(job.id);
                      return;
                    }
                    setArmedJobId(undefined);
                    void action.run(() => call('promptJob.delete', { id: job.id }));
                  }}
                >
                  {armedJobId === job.id ? 'Confirm delete' : 'Delete'}
                </button>
              </div>
            )}
            {preview && preview.jobId === job.id ? (
              <div className="job-preview">
                <div className="spread">
                  <h4 style={{ margin: '0.5rem 0' }}>Preview — {preview.title}</h4>
                  <button onClick={() => setPreview(undefined)}>Close</button>
                </div>
                {preview.unknown.length > 0 ? (
                  <p className="error small">
                    Unknown variables render blank: {preview.unknown.map((name) => `{{${name}}}`).join(', ')}
                  </p>
                ) : null}
                <pre className="output">{preview.text}</pre>
              </div>
            ) : null}
          </article>
        ))
      )}

    </div>
  );
}


export function PromptsPage({
  snapshot,
  initialProjectId,
}: {
  snapshot: Snapshot;
  initialProjectId?: string;
}) {
  const [projectId, setProjectId] = useState(initialProjectId ?? '');
  const action = useAction();
  const [preview, setPreview] = useState<{ title: string; text: string; unknown: string[] }>();
  const previewSeq = useRef(0);
  const builtins = useRequest<BuiltInTemplate[]>('promptJobs.builtins', {});
  const project = snapshot.projects.find((candidate) => candidate.id === projectId)
    ?? snapshot.projects[0];

  // A preview rendered for project A must not linger under project B;
  // the sequence guard also drops preview responses that land after a
  // switch (rapid project hopping raced setPreview).
  const resolvedProjectId = project?.id;
  useEffect(() => {
    previewSeq.current += 1;
    setPreview(undefined);
  }, [resolvedProjectId]);

  if (snapshot.projects.length === 0) {
    return <div className="empty">No projects yet. Register one from the Overview flow first.</div>;
  }
  if (!project) return <div className="empty">No project selected.</div>;

  const jobs = snapshot.maintenanceJobs.filter((job) => job.projectId === project.id);
  const jobNames = new Set(jobs.map((job) => job.name));
  const addTemplate = (template: BuiltInTemplate) => {
    void action.run(() => call('promptJob.create', {
      projectId: project.id,
      name: template.name,
      description: template.description,
      prompt: template.prompt,
      schedule: 'manual',
      cooldownMinutes: 1440,
      requireCommit: true,
      enabled: true,
    }));
  };
  const showPreview = async (template: BuiltInTemplate) => {
    const seq = (previewSeq.current += 1);
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId: project.id,
        template: 'maintenance',
        prompt: template.prompt,
      });
      if (seq === previewSeq.current) {
        setPreview({ title: template.name, text: result.prompt, unknown: result.unknown });
      }
    } catch (failure) {
      if (seq === previewSeq.current) {
        setPreview({
          title: template.name,
          text: `Preview failed: ${failure instanceof Error ? failure.message : String(failure)}`,
          unknown: [],
        });
      }
    }
  };

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <h1>Prompt library</h1>
          <p className="muted small">
            Your saved terminal prompts, ready to add to a project and run from its lane.
          </p>
        </div>
        <div className="row head-controls">
          <label>
            Project
            <select
              value={project.id}
              aria-label="Project"
              onChange={(event) => {
                setProjectId(event.target.value);
                window.history.replaceState(
                  {}, '', `#/prompts?project=${encodeURIComponent(event.target.value)}`,
                );
              }}
            >
              {snapshot.projects.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
              ))}
            </select>
          </label>
          <button
            disabled={action.busy}
            onClick={() => void action.run(() => call('promptJob.seed', { id: project.id }))}
          >
            Add all built-ins to {project.name}
          </button>
        </div>
      </header>
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}

      <section className="panel">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Built-in templates</h2>
          <span className="muted small">From your terminal prompts — add one, then run it from the lane composer.</span>
        </div>
        {builtins.error ? <div className="error small" role="alert">{builtins.error}</div> : null}
        {builtins.data ? (
          <div className="template-grid">
            {builtins.data.map((template) => {
              const added = jobNames.has(template.name);
              return (
                <article className="template-card" key={template.name}>
                  <h3>{template.name}</h3>
                  <p className="muted small">{template.description}</p>
                  <div className="row">
                    <button disabled={action.busy || added} onClick={() => addTemplate(template)}>
                      {added ? '✓ Added' : '＋ Add to project'}
                    </button>
                    <button disabled={action.busy} onClick={() => void showPreview(template)}>Preview</button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : <div className="empty">Loading templates…</div>}
        {preview ? (
          <div className="stack" style={{ marginTop: 12 }}>
            <div className="spread">
              <h3 style={{ margin: 0 }}>Preview — {preview.title}</h3>
              <button onClick={() => setPreview(undefined)}>Close</button>
            </div>
            {preview.unknown.length > 0 ? (
              <p className="error small">
                Unknown variables render blank: {preview.unknown.map((name) => `{{${name}}}`).join(', ')}
              </p>
            ) : null}
            <pre className="output template-preview">{preview.text}</pre>
          </div>
        ) : null}
      </section>

      <PromptJobs project={project} jobs={jobs} models={snapshot.models} />
    </div>
  );
}
