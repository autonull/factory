import { useEffect, useRef, useState } from 'react';
import type { AgentInfo, DispatchKind, MaintenanceJob, Project, QuickPrompt } from '@factory/shared';
import { useAction, useRequest } from '../../hooks';
import { call } from '../../realtime';
import { useFactoryStore } from '../../store';
import {
  AgentOptions, CONTEXT_BLOCK_PERCENT, CONTEXT_WARN_PERCENT, ErrorNote, PlanChips, StatusNote, blurInt,
  gaugePercent, gaugeText, readJSON, removeLocal, writeLocal,
} from '../../lib';
import type { QuickNotice } from '../../notices';

/**
 * Prompt line (`.9` R3, `.10` R7 essentials-first): plan starters,
 * the prompt textarea, and Send stay visible. Dispatch, quick
 * prompts, prompt jobs, plan file, repeat, agent, and require-commit
 * live behind one Options disclosure whose summary names the active
 * choices. Drafts stay per lane; `.8` §2.4 quick-prompt semantics
 * and `{{task.plan}}` warning behavior are unchanged.
 */
export function PromptLine({
  project,
  jobs,
  planCandidates,
  planCandidatesError,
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
  planCandidatesError?: string;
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
  // Drafts are keyed by project (the prompt line must never leak across
  // lanes) and persisted locally so a lane switch cannot destroy a
  // long pasted prompt.
  const draftKey = `promptline:${project.id}`;
  const [draft] = useState(() => readJSON<{
    promptText?: string;
    planPath?: string;
    repeat?: number;
    requireCommit?: boolean;
    agent?: string;
    dispatch?: DispatchKind;
  }>(draftKey));
  const [promptText, setPromptText] = useState(draft?.promptText ?? '');
  const [planPath, setPlanPath] = useState(draft?.planPath ?? planCandidates[0] ?? '');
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
  const [jobLabel, setJobLabel] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const loadedJobPrompt = useRef('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      writeLocal(draftKey, JSON.stringify({
        promptText, planPath, repeat, requireCommit, agent: agentText, dispatch,
      }));
    }, 300);
    return () => window.clearTimeout(timer);
    // draftKey is stable per mount (PromptLine is keyed by project.id).
  }, [promptText, planPath, repeat, requireCommit, agentText, dispatch, draftKey]);

  // planCandidates arrive async (project.inspect); adopt the first real
  // candidate until the operator edits the field themselves.
  const planTouched = useRef(Boolean(draft?.planPath));
  useEffect(() => {
    if (!planTouched.current && planCandidates.length > 0
      && !planCandidates.includes(planPath)) {
      setPlanPath(planCandidates[0]!);
    }
  }, [planCandidates, planPath]);

  // Global '/' shortcut: focus the prompt textarea.
  useEffect(() => {
    const onFocus = () => {
      window.setTimeout(() => document.getElementById('prompt-line-input')?.focus(), 50);
    };
    window.addEventListener('factory:focus-prompt-line', onFocus);
    return () => window.removeEventListener('factory:focus-prompt-line', onFocus);
  }, []);

  const pickJob = (id: string) => {
    const job = jobs.find((candidate) => candidate.id === id);
    if (!job) return;
    loadedJobPrompt.current = job.prompt;
    setJobLabel(job.name);
    setPromptText(job.prompt);
    const jobAgent = (job.meta as { agent?: unknown } | null)?.agent;
    setAgentText(typeof jobAgent === 'string' ? jobAgent : '');
  };

  // Queueing alone does not start anything on a paused/blocked lane or
  // a paused system: say so in the confirmation instead of letting the
  // queued prompt sit silently. (A finished lane needs no hint:
  // creating a turn un-finishes it and the reconciler picks the work
  // up on its own.)
  const startHint = !project.enabled
    ? ' Turn the lane on first — a disabled lane cannot run queued work.'
    : project.state === 'blocked'
      ? ' Resolve the open intervention first — a blocked lane cannot run it.'
      : systemPaused && project.state === 'paused'
        ? ' Resume the system and Resume this lane to run it.'
        : systemPaused
          ? ' Resume the system to run it.'
          : project.state === 'paused'
            ? ' Press Resume to run it now.'
            : '';

  const queuePlan = (path: string) => {
    setNotice('');
    void action.run(() => call('turn.create', { projectId: project.id, path, dispatch }))
      .then((ok) => {
        if (ok) {
          setOptionsOpen(false);
          setNotice(`Queued plan ${path} — it runs in queue order.${startHint}`);
        }
      });
  };

  const send = () => {
    const prompt = promptText.trim();
    if (!prompt) return;
    const label = jobLabel && prompt === loadedJobPrompt.current ? jobLabel : 'One-off prompt';
    setNotice('');
    void action.run(() => call('turn.createPrompt', {
      projectId: project.id,
      prompt,
      ...(planPath.trim() ? { planPath: planPath.trim() } : {}),
      ...(agentText.trim() ? { agent: agentText.trim() } : {}),
      repeat,
      requireCommit,
      dispatch,
      name: label,
    })).then((ok) => {
      if (!ok) return;
      setOptionsOpen(false);
      setNotice(`Queued ${label === 'One-off prompt' ? 'your prompt' : label}${repeat > 1 ? ` ×${repeat}` : ''} — runs after whatever is already queued.${startHint}`);
      setPromptText('');
      setJobLabel('');
      loadedJobPrompt.current = '';
      removeLocal(draftKey);
    });
  };

  const gauge = gaugeText(laneSession);
  const percent = gaugePercent(laneSession);
  const nearlyFull = percent !== undefined && percent >= CONTEXT_BLOCK_PERCENT
    && (dispatch === 'continue' || dispatch === 'fork');
  const dispatchDescription: Record<DispatchKind, string> = {
    continue: 'Continue in this session — keeps everything it already knows.',
    fresh: 'Start a new session, seeded from the plan file.',
    fork: 'Branch the session — experiment without changing the thread.',
  };
  const dispatchLabel = dispatch === 'continue'
    ? `Continue${laneSession?.currentSessionId ? ` ${laneSession.currentSessionId.slice(0, 12)}…` : ' session'}`
    : dispatch === 'fork'
      ? 'Fork session'
      : 'Fresh session';
  const optionsSummary = [
    dispatchLabel,
    planPath.trim() ? `plan ${planPath.trim()}` : null,
    repeat > 1 ? `×${repeat}` : null,
    agentText.trim() ? `agent ${agentText.trim()}` : null,
    !requireCommit ? 'no commit required' : null,
    gauge ?? null,
  ].filter(Boolean).join(' · ');

  return (
    <section
      className="prompt-line"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          send();
        }
      }}
    >
      <PlanChips
        candidates={planCandidates}
        label="Queue a plan:"
        onPick={queuePlan}
      />
      <textarea
        id="prompt-line-input"
        aria-label="Prompt"
        rows={2}
        value={promptText}
        onChange={(event) => {
          setPromptText(event.target.value);
          if (jobLabel && event.target.value !== loadedJobPrompt.current) setJobLabel('');
        }}
        placeholder="Type the next prompt…"
      />
      <div className="row prompt-dispatch-row">
        <details
          className="prompt-disclosure"
          open={optionsOpen}
          onToggle={(event) => setOptionsOpen(event.currentTarget.open)}
        >
          <summary className="small muted">Options · {optionsSummary}</summary>
          <div className="stack prompt-disclosure-body">
            <div>
              <div className="segmented" role="group" aria-label="Session dispatch">
                {([
                  ['continue', `Continue${laneSession?.currentSessionId ? ` ${laneSession.currentSessionId.slice(0, 12)}…` : ''}`],
                  ['fresh', 'Fresh'],
                  ['fork', 'Fork'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={dispatch === id}
                    className={dispatch === id ? 'active' : ''}
                    onClick={() => setDispatch(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="muted small prompt-dispatch-desc">{dispatchDescription[dispatch]}</p>
            </div>
            <div className="row prompt-starters">
              <span className="muted small">Run now:</span>
              {quickPrompts.map((quick) => (
                <button
                  key={quick.name}
                  type="button"
                  disabled={quickBusy || !quick.prompt}
                  title={quickBlocked
                    ? 'Queues at the front; runs after you resolve the open intervention.'
                    : `Run “${quick.name}” now — resumes a paused system or lane.`}
                  onClick={() => {
                    setOptionsOpen(false);
                    onQuickPrompt(quick);
                  }}
                >
                  {quick.name}
                </button>
              ))}
            </div>
            <label className="row prompt-job-field">
              Prompt job
              <select
                aria-label="Prompt job starter"
                title="Load a saved prompt job into the prompt line"
                value=""
                disabled={jobs.length === 0}
                onChange={(event) => pickJob(event.target.value)}
              >
                <option value="">{jobs.length === 0 ? 'No prompt jobs' : 'Prompt job…'}</option>
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>{job.name}</option>
                ))}
              </select>
            </label>
            <div className="field-grid two prompt-fields">
              <label>
                Plan file (optional)
                <input
                  list="prompt-plans"
                  value={planPath}
                  onChange={(event) => {
                    planTouched.current = true;
                    setPlanPath(event.target.value);
                  }}
                  placeholder="None"
                />
                <datalist id="prompt-plans">
                  {planCandidates.map((file) => <option key={file} value={file} />)}
                </datalist>
                {planPath.trim() ? (
                  <button
                    type="button"
                    disabled={action.busy}
                    title="Queue this plan file as a turn (any path, not just detected ones)"
                    onClick={() => queuePlan(planPath.trim())}
                  >
                    Queue this plan
                  </button>
                ) : null}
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
                Agent
                <input
                  style={{ width: '100%' }}
                  list="prompt-agents"
                  value={agentText}
                  onChange={(event) => setAgentText(event.target.value)}
                  placeholder="OpenCode default"
                  aria-label="Agent"
                />
                <AgentOptions agents={agents.data} id="prompt-agents" />
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={requireCommit}
                  onChange={(event) => setRequireCommit(event.target.checked)}
                />
                Require commit if files change
              </label>
              {planCandidates.length > 1 ? (
                <button
                  type="button"
                  disabled={action.busy}
                  title={`Queue every detected plan: ${planCandidates.join(', ')}`}
                  onClick={() => {
                    setNotice('');
                    void action.run(() => call('turn.createMany', { projectId: project.id, paths: planCandidates }))
                      .then((ok) => {
                        if (ok) {
                          setOptionsOpen(false);
                          setNotice(`Queued all ${planCandidates.length} detected plans — they run in queue order.${startHint}`);
                        }
                      });
                  }}
                >
                  Queue all {planCandidates.length} plans
                </button>
              ) : null}
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Plan starters loop until the plan is complete; typed prompts run after whatever is already queued.
            </p>
          </div>
        </details>
        <button
          type="button"
          className="primary prompt-send"
          disabled={action.busy || !promptText.trim() || Number.isNaN(repeat)}
          onClick={send}
        >
          Send{repeat > 1 ? ` ×${repeat}` : ''} ⌘↵
        </button>
      </div>

      <ErrorNote when={planCandidatesError}>
        Plan detection failed ({planCandidatesError}) — type a plan path in Options.
      </ErrorNote>
      <ErrorNote when={quickError}>Quick prompts failed to load: {quickError}</ErrorNote>
      <ErrorNote when={quickNotice?.tone === 'error'}>{quickNotice?.text}</ErrorNote>
      <StatusNote when={quickNotice?.tone === 'info'}>{quickNotice?.text}</StatusNote>

      {nearlyFull ? (
        <div className="warn-text small row" role="status">
          <span>
            Session nearly full ({percent}%) — a Continue/Fork dispatch will be blocked by
            the context gate. Fresh seeded from the plan file is recommended, or wrap up first.
          </span>
          <button
            type="button"
            className="small-btn"
            title="Switch this prompt to a Fresh session seeded from the plan file (nothing switches silently — your call)"
            onClick={() => setDispatch('fresh')}
          >
            Use Fresh seeded
          </button>
        </div>
      ) : percent !== undefined && percent >= CONTEXT_WARN_PERCENT ? (
        <div className="muted small" role="status">
          Context {percent}% — consider Wrap up &amp; hand off after this task (in Details below).
        </div>
      ) : null}

      <ErrorNote when={action.error}>{action.error}</ErrorNote>
      <StatusNote when={notice && !action.error}>{notice}</StatusNote>
      <ErrorNote when={!modelsAvailable}>
        No enabled, available model — queued runs will block until one is enabled on the Models page.
      </ErrorNote>
      {promptText.includes('{{task.plan}}') && !planPath.trim() ? (
        <div className="warn-text small" role="status">
          This prompt uses {'{{task.plan}}'} but no plan file is set in Options — it renders blank. Set one, or remove the variable.
        </div>
      ) : null}
    </section>
  );
}
