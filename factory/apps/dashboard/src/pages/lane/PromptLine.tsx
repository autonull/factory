import { useEffect, useRef, useState, useMemo } from 'react';
import { ACTIVE_TURN_STATUSES } from '@factory/shared';
import type { AgentInfo, DispatchKind, MaintenanceJob, Project, QuickPrompt, Turn } from '@factory/shared';
import { useAction, useRequest } from '../../hooks';
import { call } from '../../realtime';
import { useFactoryStore } from '../../store';
import {
  AgentOptions, Badge, CONTEXT_BLOCK_PERCENT, CONTEXT_WARN_PERCENT, ErrorNote, StatusNote, blurInt,
  gaugePercent, gaugeText, readJSON, removeLocal, writeLocal,
} from '../../lib';
import { Modal } from '../../components/Modal';
import type { QuickNotice } from '../../notices';

interface OperationDraft {
  mode: 'existing' | 'template' | 'custom';
  jobId?: string;
  name: string;
  description: string;
  prompt: string;
  originalPrompt: string;
  templateName?: string;
}

interface PlanStatus {
  path: string;
  status: 'pending' | 'active' | 'attention' | 'completed';
  progress?: number;
  feedback?: string;
}

/**
 * Prompt line (`.10` R8/R9): plan and operation combo boxes sit in
 * separate dropdowns above the prompt editor. Selecting a plan queues
 * it; selecting an operation opens the prompt editor (customize then
 * queue), and the Add operation… / Add customized… entries save new
 * prompt jobs. Options keeps dispatch, quick prompts, plan file,
 * repeat, agent and commit behind its summary.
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
  turns = [],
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
  turns?: Turn[];
}) {
  const action = useAction();
  const systemPaused = useFactoryStore((state) => state.snapshot?.system.paused);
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
  const laneSession = project.meta.session;
  const [dispatch, setDispatch] = useState<DispatchKind>(
    draft?.dispatch ?? (laneSession?.currentSessionId ? 'continue' : 'fresh'),
  );
  const agents = useRequest<AgentInfo[]>('agent.list', {});
  const builtins = useRequest<Array<{ name: string; description: string; prompt: string }>>(
    'promptJob.builtins',
    {},
  );
  const [jobsVersion, setJobsVersion] = useState(0);
  const jobList = useRequest<MaintenanceJob[]>(
    'promptJob.list',
    { projectId: project.id, refreshKey: jobsVersion },
    true,
    true,
  );
  const jobsNow = jobList.data ?? jobs;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [editor, setEditor] = useState<OperationDraft>();
  const [notice, setNotice] = useState('');

  // Compute plan status from turns
  const planStatuses = useMemo((): Map<string, PlanStatus> => {
    const statuses = new Map<string, PlanStatus>();
    const groups = new Map<string, Turn[]>();

    for (const turn of turns) {
      if (!groups.has(turn.path)) groups.set(turn.path, []);
      groups.get(turn.path)!.push(turn);
    }

    for (const [path, groupTurns] of groups) {
      const sortedTurns = groupTurns.toSorted((a, b) => {
        if (a.status === 'pending' && b.status === 'pending') {
          return a.queuePosition - b.queuePosition;
        }
        if (a.status === 'pending') return -1;
        if (b.status === 'pending') return 1;
        return (new Date(a.createdAt ?? 0).getTime() || 0) - (new Date(b.createdAt ?? 0).getTime() || 0);
      });

      const activeTurn = sortedTurns.find(t => ACTIVE_TURN_STATUSES.includes(t.status));
      const pendingTurns = sortedTurns.filter(t => t.status === 'pending');
      const attentionTurns = sortedTurns.filter(t =>
        ['blocked', 'failed', 'paused', 'skipped'].includes(t.status));

      let status: PlanStatus['status'] = 'completed';
      if (activeTurn) status = 'active';
      else if (pendingTurns.length > 0) status = 'pending';
      else if (attentionTurns.length > 0) status = 'attention';

      const progressTurn = activeTurn ?? pendingTurns[0] ?? sortedTurns[sortedTurns.length - 1];
      const progress = progressTurn?.meta?.progress;
      const feedback = progressTurn?.meta?.feedback;

      statuses.set(path, { path, status, progress, feedback });
    }

    return statuses;
  }, [turns]);

  const getPlanStatusBadge = (path: string) => {
    const status = planStatuses.get(path);
    if (!status) return null;
    const labels: Record<PlanStatus['status'], string> = {
      pending: 'Queued',
      active: 'Running',
      attention: 'Attention',
      completed: 'Done',
    };
    return <Badge key={path} value={status.status} label={labels[status.status]} />;
  };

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

  // Queueing alone does not start anything on a paused/blocked lane or
  // a paused system: say so in the confirmation instead of letting the
  // queued prompt sit silently.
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
          setPlanPath(path);
          planTouched.current = true;
          setOptionsOpen(false);
          setNotice(`Queued plan ${path} — it runs in queue order.${startHint}`);
        }
      });
  };

  const queueAllPlans = () => {
    setNotice('');
    void action.run(() => call('turn.createMany', { projectId: project.id, paths: planCandidates }))
      .then((ok) => {
        if (ok) {
          setOptionsOpen(false);
          setNotice(`Queued all ${planCandidates.length} detected plans — they run in queue order.${startHint}`);
        }
      });
  };

  const queuePromptWith = (name: string, prompt: string, after?: () => void) => {
    setNotice('');
    void action.run(() => call('turn.createPrompt', {
      projectId: project.id,
      prompt,
      ...(planPath.trim() ? { planPath: planPath.trim() } : {}),
      ...(agentText.trim() ? { agent: agentText.trim() } : {}),
      repeat,
      requireCommit,
      dispatch,
      name,
    })).then((ok) => {
      if (!ok) return;
      setOptionsOpen(false);
      setEditor(undefined);
      after?.();
      setNotice(`Queued ${name === 'One-off prompt' ? 'your prompt' : name}${repeat > 1 ? ` ×${repeat}` : ''} — runs after whatever is already queued.${startHint}`);
    });
  };

  const send = () => {
    const prompt = promptText.trim();
    if (!prompt) return;
    queuePromptWith('One-off prompt', prompt, () => {
      setPromptText('');
      removeLocal(draftKey);
    });
  };

  const pickPlan = (value: string) => {
    if (!value) return;
    if (value === '__all__') {
      queueAllPlans();
      return;
    }
    if (value === '__sequence__') {
      queuePlanSequence();
      return;
    }
    queuePlan(value);
  };

  const queuePlanSequence = () => {
    setNotice('');
    void action.run(() => call('turn.createMany', { projectId: project.id, paths: planCandidates }))
      .then((ok) => {
        if (ok) {
          setOptionsOpen(false);
          setNotice(`Queued plan sequence (${planCandidates.length} plans) — they run in order.${startHint}`);
        }
      });
  };

  const pickOperation = (value: string) => {
    if (!value) return;
    if (value === '__add__') {
      setEditor({
        mode: 'template', name: '', description: '', prompt: '', originalPrompt: '',
      });
      return;
    }
    if (value === '__custom__') {
      setEditor({
        mode: 'custom', name: '', description: '', prompt: '', originalPrompt: '',
      });
      return;
    }
    const job = jobsNow.find((candidate) => candidate.id === value);
    if (!job) return;
    const jobAgent = (job.meta as { agent?: unknown } | null)?.agent;
    if (typeof jobAgent === 'string' && jobAgent) setAgentText(jobAgent);
    setEditor({
      mode: 'existing',
      jobId: job.id,
      name: job.name,
      description: job.description ?? '',
      prompt: job.prompt,
      originalPrompt: job.prompt,
    });
  };

  const chooseTemplate = (name: string) => {
    const template = (builtins.data ?? []).find((candidate) => candidate.name === name);
    setEditor((current) => current ? {
      ...current,
      templateName: name,
      name: name,
      description: template?.description ?? '',
      prompt: template?.prompt ?? '',
    } : current);
  };

  const saveOperation = (queueAfter: boolean) => {
    if (!editor) return;
    const name = editor.name.trim();
    const prompt = editor.prompt.trim();
    if (!name || !prompt) return;
    setNotice('');
    void action.run(async () => {
      const created = await call<MaintenanceJob>('promptJob.create', {
        projectId: project.id,
        name,
        ...(editor.description.trim() ? { description: editor.description.trim() } : {}),
        prompt,
        schedule: 'manual',
        enabled: true,
      });
      setJobsVersion((value) => value + 1);
      if (queueAfter) {
        await call('promptJob.run', {
          id: created.id,
          ...(planPath.trim() ? { planPath: planPath.trim() } : {}),
          repeat,
        });
        setNotice(`Added and queued operation ${name}${repeat > 1 ? ` ×${repeat}` : ''}.${startHint}`);
      } else {
        setNotice(`Added operation ${name} — pick it from the Operation dropdown to queue it.`);
      }
      setEditor(undefined);
    });
  };

  const queueEditor = () => {
    if (!editor) return;
    const name = editor.name.trim();
    const prompt = editor.prompt.trim();
    if (!name || !prompt) return;
    if (editor.mode === 'existing' && editor.jobId && prompt === editor.originalPrompt) {
      setNotice('');
      void action.run(() => call('promptJob.run', {
        id: editor.jobId,
        ...(planPath.trim() ? { planPath: planPath.trim() } : {}),
        repeat,
      })).then((ok) => {
        if (!ok) return;
        setEditor(undefined);
        setNotice(`Queued operation ${name}${repeat > 1 ? ` ×${repeat}` : ''}.${startHint}`);
      });
      return;
    }
    queuePromptWith(name, prompt);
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
      <div className="row queue-combos">
        <label className="queue-combo">
          <span className="muted small">Plan</span>
          <select
            aria-label="Queue a plan"
            title="Queue a detected TODO*.md plan file"
            value=""
            onChange={(event) => pickPlan(event.target.value)}
          >
            <option value="">
              {planCandidates.length === 0 ? 'No plans detected' : 'Queue a plan…'}
            </option>
            {planCandidates.map((file) => {
              const badge = getPlanStatusBadge(file);
              return (
                <option key={file} value={file}>
                  {file} {badge ? ` (${badge.props.label})` : ''}
                </option>
              );
            })}
            {planCandidates.length > 1 ? (
              <>
                <option value="__all__">Queue all {planCandidates.length} plans</option>
                <option value="__sequence__">Run plan sequence</option>
              </>
            ) : null}
          </select>
        </label>
        <label className="queue-combo">
          <span className="muted small">Operation</span>
          <select
            aria-label="Queue an operation"
            title="Open an operation prompt in the editor, or add a new one"
            value=""
            onChange={(event) => pickOperation(event.target.value)}
          >
            <option value="">{jobsNow.length === 0 ? 'No operations' : 'Queue an operation…'}</option>
            {jobsNow.map((job) => (
              <option key={job.id} value={job.id}>{job.name}</option>
            ))}
            <option value="__add__">Add operation…</option>
            <option value="__custom__">Add customized…</option>
          </select>
        </label>
      </div>
      <ErrorNote when={planCandidatesError}>
        Plan detection failed ({planCandidatesError}) — type a plan path in Options.
      </ErrorNote>
      <textarea
        id="prompt-line-input"
        aria-label="Prompt"
        rows={2}
        value={promptText}
        onChange={(event) => setPromptText(event.target.value)}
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
                    title="Queue this plan file as a task (any path, not just detected ones)"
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

      {editor ? (
        <Modal
          title={editor.mode === 'existing'
            ? 'Operation — customize and queue'
            : editor.mode === 'template'
              ? 'Add operation'
              : 'Add customized operation'}
          onClose={() => setEditor(undefined)}
        >
          <div className="stack">
            {editor.mode === 'template' ? (
              <label>
                Template
                <select
                  aria-label="Operation template"
                  value={editor.templateName ?? ''}
                  onChange={(event) => chooseTemplate(event.target.value)}
                >
                  <option value="">Choose a built-in operation…</option>
                  {(builtins.data ?? []).map((template) => (
                    <option key={template.name} value={template.name}>{template.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              Name
              <input
                aria-label="Operation name"
                value={editor.name}
                readOnly={editor.mode === 'existing'}
                onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                placeholder="Operation name"
              />
            </label>
            {editor.mode !== 'existing' ? (
              <label>
                Description (optional)
                <input
                  aria-label="Operation description"
                  value={editor.description}
                  onChange={(event) => setEditor({ ...editor, description: event.target.value })}
                  placeholder="Short description"
                />
              </label>
            ) : null}
            <label>
              Prompt
              <textarea
                aria-label="Operation prompt"
                rows={10}
                value={editor.prompt}
                onChange={(event) => setEditor({ ...editor, prompt: event.target.value })}
                placeholder="Write the operation prompt…"
              />
            </label>
            <div className="row">
              <button
                type="button"
                className="primary"
                disabled={action.busy || !editor.name.trim() || !editor.prompt.trim()}
                onClick={queueEditor}
              >
                {editor.mode === 'existing' ? 'Queue operation' : 'Queue edited prompt'}
              </button>
              {editor.mode !== 'existing' ? (
                <>
                  <button
                    type="button"
                    disabled={action.busy || !editor.name.trim() || !editor.prompt.trim()}
                    onClick={() => saveOperation(false)}
                  >
                    Add operation
                  </button>
                  <button
                    type="button"
                    disabled={action.busy || !editor.name.trim() || !editor.prompt.trim()}
                    onClick={() => saveOperation(true)}
                  >
                    Add &amp; queue
                  </button>
                </>
              ) : null}
            </div>
            <ErrorNote when={action.error}>{action.error}</ErrorNote>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
