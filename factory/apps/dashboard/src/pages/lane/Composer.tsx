import { useEffect, useRef, useState } from 'react';
import type { AgentInfo, DispatchKind, MaintenanceJob, Project, QuickPrompt } from '@factory/shared';
import { useAction, useRequest } from '../../hooks';
import { call } from '../../realtime';
import { useFactoryStore } from '../../store';
import { AgentOptions, ErrorNote, PlanChips, StatusNote, blurInt, readJSON, removeLocal, writeLocal } from '../../lib';
import type { QuickNotice } from '../../notices';

export function Composer({
  project,
  jobs,
  planCandidates,
  modelsAvailable,
  quickPrompts,
  quickBlocked,
  quickBusy,
  quickNotice,
  quickError,
  onQuickPrompt,
}: {
  project: Project;
  jobs: MaintenanceJob[];
  planCandidates: string[];
  modelsAvailable: boolean;
  quickPrompts: QuickPrompt[];
  quickBlocked: boolean;
  quickBusy: boolean;
  quickNotice?: QuickNotice;
  quickError?: string;
  onQuickPrompt: (quick: QuickPrompt) => void;
}) {
  const action = useAction();
  const systemPaused = useFactoryStore((state) => state.snapshot?.system.paused);
  // Drafts are keyed by project (the composer must never leak across
  // lanes) and persisted locally so a lane switch — including the
  // Alt+1-9 peek — cannot destroy a long pasted prompt.
  const draftKey = `composer:${project.id}`;
  const [draft] = useState(() => readJSON<{
    mode?: 'plan' | 'job' | 'custom';
    planPath?: string;
    jobId?: string;
    promptText?: string;
    runPlan?: string;
    repeat?: number;
    requireCommit?: boolean;
    agent?: string;
    dispatch?: DispatchKind;
  }>(draftKey));
  const [mode, setMode] = useState<'plan' | 'job' | 'custom'>(draft?.mode ?? 'plan');
  const [planPath, setPlanPath] = useState(draft?.planPath ?? (planCandidates[0] ?? 'TODO.md'));
  const [jobId, setJobId] = useState(draft?.jobId ?? '');
  const [promptText, setPromptText] = useState(draft?.promptText ?? '');
  const [runPlan, setRunPlan] = useState(draft?.runPlan ?? '');
  const [repeat, setRepeat] = useState(draft?.repeat ?? 1);
  const [requireCommit, setRequireCommit] = useState(draft?.requireCommit ?? true);
  const [agentText, setAgentText] = useState(draft?.agent ?? '');
  // Per-prompt session dispatch (`.8` §2.1): persisted per lane;
  // default Continue once a lane session exists, else Fresh.
  // Quick prompts bypass this toggle (always Fresh, §2.4).
  const laneSession = project.meta.session;
  const [dispatch, setDispatch] = useState<DispatchKind>(
    draft?.dispatch ?? (laneSession?.currentSessionId ? 'continue' : 'fresh'),
  );
  const agents = useRequest<AgentInfo[]>('agent.list', {});
  const [notice, setNotice] = useState('');
  const planTouched = useRef(Boolean(draft?.planPath));
  const promptTouched = useRef(Boolean(draft?.promptText));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      writeLocal(draftKey, JSON.stringify({
        mode, planPath, jobId, promptText, runPlan, repeat, requireCommit, agent: agentText, dispatch,
      }));
    }, 300);
    return () => window.clearTimeout(timer);
    // draftKey is stable per mount (Composer is keyed by project.id).
  }, [mode, planPath, jobId, promptText, runPlan, repeat, requireCommit, agentText, dispatch, draftKey]);

  // planCandidates arrive async (project.inspect); adopt the first real
  // candidate until the operator edits the field themselves.
  useEffect(() => {
    if (!planTouched.current && planCandidates.length > 0
      && !planCandidates.includes(planPath)) {
      setPlanPath(planCandidates[0]!);
    }
  }, [planCandidates, planPath]);

  const selectedJob = jobs.find((job) => job.id === jobId) ?? jobs[0];

  // Entering Prompt-job mode (or jobs arriving) loads the selected job's
  // prompt when the textarea is untouched — the select alone did nothing.
  useEffect(() => {
    if (mode === 'job' && selectedJob && !promptTouched.current) {
      setPromptText(selectedJob.prompt);
    }
  }, [mode, selectedJob]);

  // Global '/' shortcut: switch to Custom and focus the textarea.
  useEffect(() => {
    const onFocus = () => {
      setMode('custom');
      window.setTimeout(() => document.getElementById('composer-prompt')?.focus(), 50);
    };
    window.addEventListener('factory:focus-composer', onFocus);
    return () => window.removeEventListener('factory:focus-composer', onFocus);
  }, []);

  const pickJob = (id: string) => {
    setJobId(id);
    promptTouched.current = false;
    const job = jobs.find((candidate) => candidate.id === id);
    if (job) {
      setPromptText(job.prompt);
      const jobAgent = (job.meta as { agent?: unknown } | null)?.agent;
      setAgentText(typeof jobAgent === 'string' ? jobAgent : '');
    }
  };

  const run = () => {
    // Queueing alone does not start anything on a paused/blocked lane or
    // a paused system: say so in the confirmation instead of letting the
    // queued prompt sit silently. (A finished lane needs no hint:
    // creating a task un-finishes it and the reconciler picks the work
    // up on its own — verified live in pass #6.)
    const startHint = !project.enabled
      ? ' Turn the lane on (⏻) first — a disabled lane cannot run queued work.'
      : project.state === 'blocked'
        ? ' Resolve the open intervention first — a blocked lane cannot run it.'
        : systemPaused && project.state === 'paused'
          ? ' Resume the system and Resume this lane to run it.'
          : systemPaused
            ? ' Resume the system to run it.'
            : project.state === 'paused'
              ? ' Press Resume to run it now.'
              : '';
    if (mode === 'plan') {
      const path = planPath.trim();
      if (!path) return;
      void action.run(() => call('task.create', { projectId: project.id, path, dispatch }))
        .then((ok) => {
          if (ok) setNotice(`Queued plan ${path} — it runs in queue order.${startHint}`);
        });
      return;
    }
    const prompt = promptText.trim();
    if (!prompt) return;
    const label = mode === 'job' && selectedJob && prompt === selectedJob.prompt
      ? selectedJob.name
      : 'your prompt';
    void action.run(() => call('task.createPrompt', {
      projectId: project.id,
      prompt,
      ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      ...(agentText.trim() ? { agent: agentText.trim() } : {}),
      repeat,
      requireCommit,
      dispatch,
      name: label === 'your prompt' ? 'One-off prompt' : label,
    })).then((ok) => {
      if (!ok) return;
      setNotice(`Queued ${label}${repeat > 1 ? ` ×${repeat}` : ''} — runs after whatever is already queued.${startHint}`);
      setPromptText('');
      promptTouched.current = false;
      removeLocal(draftKey);
    });
  };

  return (
    <section
      className="panel form composer-bar"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          run();
        }
      }}
    >
      {quickPrompts.length > 0 ? (
        <div className="row">
          <span className="muted small">Quick:</span>
          {quickPrompts.map((quick) => (
            <button
              key={quick.name}
              type="button"
              disabled={quickBusy || !quick.prompt}
              title={quickBlocked
                ? 'Queues at the front; runs after you resolve the open intervention.'
                : `Run “${quick.name}” now — no mode picking, no resume steps.`}
              onClick={() => onQuickPrompt(quick)}
            >
              ▶ {quick.name}
            </button>
          ))}
        </div>
      ) : null}
      <ErrorNote when={quickError}>Quick prompts failed to load: {quickError}</ErrorNote>
      <ErrorNote when={quickNotice?.tone === 'error'}>{quickNotice?.text}</ErrorNote>
      <StatusNote when={quickNotice?.tone === 'info'}>{quickNotice?.text}</StatusNote>
      <div className="segmented" role="group" aria-label="Prompt source">
        {([['plan', '▸ Continue plan'], ['job', '⌘ Prompt job'], ['custom', '✎ Custom']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            className={mode === id ? 'active' : ''}
            onClick={() => setMode(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="segmented" role="group" aria-label="Session dispatch">
        {([
          ['continue', laneSession?.currentSessionId ? `Continue ${laneSession.currentSessionId.slice(0, 12)}…` : 'Continue', 'Continue this lane\'s OpenCode session (keeps its context)'],
          ['fresh', 'Fresh', 'Start a new OpenCode session (becomes the lane session)'],
          ['fork', 'Fork', 'Branch the lane session — experiment without disturbing the thread'],
        ] as const).map(([id, label, title]) => (
          <button
            key={id}
            type="button"
            aria-pressed={dispatch === id}
            className={dispatch === id ? 'active' : ''}
            title={title}
            onClick={() => setDispatch(id)}
          >
            {label}
          </button>
        ))}
        {laneSession?.contextTokens !== undefined ? (
          <span className="muted small" title="Latest-step context occupancy of the lane session">
            ctx {laneSession.contextTokens >= 1000
            ? `${(laneSession.contextTokens / 1000).toFixed(1)}k`
            : laneSession.contextTokens}
            {laneSession.contextLimit
              ? ` / ${(laneSession.contextLimit / 1000).toFixed(0)}k (${Math.round((laneSession.contextTokens / laneSession.contextLimit) * 100)}%)`
              : ''}
          </span>
        ) : null}
      </div>

      {mode === 'plan' ? (
        <label>
          Plan file
          <input
            list="composer-plans"
            value={planPath}
            onChange={(event) => {
              planTouched.current = true;
              setPlanPath(event.target.value);
            }}
            id="composer-plan"
            placeholder="TODO.md"
          />
          <datalist id="composer-plans">
            {planCandidates.map((file) => <option key={file} value={file} />)}
          </datalist>
          {planCandidates.length > 1 ? (
            <PlanChips
              candidates={planCandidates}
              active={planPath}
              onPick={(file) => {
                planTouched.current = true;
                setPlanPath(file);
              }}
            />
          ) : null}
        </label>
      ) : (
        <>
          {mode === 'job' ? (
            <label>
              Saved job (loads its prompt — edit freely before running)
              <select
                value={selectedJob?.id ?? ''}
                onChange={(event) => pickJob(event.target.value)}
              >
                {jobs.length === 0 ? <option value="">No saved jobs for this lane — built-in jobs seed from backend config at registration; use Custom for a one-off</option> : null}
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>{job.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <textarea
            id="composer-prompt"
            aria-label="Prompt"
            rows={3}
            value={promptText}
            onChange={(event) => {
              promptTouched.current = true;
              setPromptText(event.target.value);
            }}
            placeholder={'Paste a prompt, like into a terminal tab.\nUse {{task.plan}} for the plan file in Options.'}
          />
          <details className="composer-options">
            <summary className="small muted">Options — plan file, agent, repeat, require commit</summary>
            <div className="field-grid">
              <label>
                Plan file (optional)
                <input
                  value={runPlan}
                  onChange={(event) => setRunPlan(event.target.value)}
                  placeholder="None"
                />
              </label>
              <label>
                Repeat
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={Number.isNaN(repeat) ? '' : repeat}
                  onChange={(event) => setRepeat(
                    event.target.value.trim() === '' ? Number.NaN : Number(event.target.value),
                  )}
                  onBlur={blurInt(
                    Number.isNaN(repeat) ? 1 : repeat,
                    1,
                    (value) => setRepeat(Math.min(20, value)),
                  )}
                />
              </label>
              <label>
                Agent (optional)
                <input
                  list="composer-agents"
                  value={agentText}
                  onChange={(event) => setAgentText(event.target.value)}
                  placeholder="OpenCode default"
                  aria-label="Agent"
                />
                <AgentOptions agents={agents.data} id="composer-agents" />
              </label>
              <label className="row" style={{ alignSelf: 'end' }}>
                <input
                  type="checkbox"
                  checked={requireCommit}
                  onChange={(event) => setRequireCommit(event.target.checked)}
                />
                Require commit if files change
              </label>
            </div>
          </details>
        </>
      )}

      <ErrorNote when={action.error}>{action.error}</ErrorNote>
      <StatusNote when={notice && !action.error}>{notice}</StatusNote>
      <ErrorNote when={!modelsAvailable}>
        No enabled, available model — queued runs will block until one is enabled on the Models page.
      </ErrorNote>
      {mode !== 'plan' && promptText.includes('{{task.plan}}') && !runPlan.trim() ? (
        <div className="warn-text small" role="status">
          This prompt uses {'{{task.plan}}'} but no plan file is set in Options — it renders blank. Set one, or remove the variable.
        </div>
      ) : null}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={action.busy || (mode === 'plan'
            ? !planPath.trim()
            : !promptText.trim() || Number.isNaN(repeat))}
          onClick={run}
        >
          Queue run{mode !== 'plan' && repeat > 1 ? ` ×${repeat}` : ''}
        </button>
        <span className="muted small">
          {mode === 'plan'
            ? 'Uses the project Work prompt; loops until the plan is complete. ⌘↵ queues.'
            : 'Runs after whatever is already queued in this tab. ⌘↵ queues.'}
        </span>
      </div>
    </section>
  );
}
