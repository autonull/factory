import { useEffect, useMemo, useRef, useState } from 'react';
import { ACTIVE_EXEC_STATUSES, ACTIVE_TURN_STATUSES, type Execution, type QuickPrompt } from '@factory/shared';
import { useAction, useRequest } from '../../hooks';
import { call } from '../../realtime';
import { useFactoryStore } from '../../store';
import { Badge, ErrorNote, errorMessage, formatDurationMs, formatTime, gaugeText, isCyclingState, laneHref, modelForExecution, turnLabel, turnProgressText } from '../../lib';
import { hasCapacityWait, hasSelectableModel, nextAvailableModel } from '../../capacity';
import { quickNoticeFor, type QuickNotice } from '../../notices';
import { Interventions } from '../../components/Interventions';
import { Modal } from '../../components/Modal';
import { Settings } from '../Settings';
import { OutputPanel } from './OutputPanel';
import { PromptLine } from './PromptLine';
import { PlanGroups } from './PlanGroups';
import { CommitsPanel, PanelSection, ProjectPanel, SessionPanel, VerificationPanel, type GitStatus } from './panels';
import { showToast } from '../../components/Toast';

const STAGE_WORDS: Record<string, string> = {
  selecting: 'picking the next task',
  preparing: 'preparing',
  executing: 'agent is working',
  checking: 'checking the result',
  reviewing: 'reviewing',
  verifying: 'running tests',
  committing: 'committing changes',
  advancing: 'finishing up',
};

/**
 * Lane screen (`.10` R8 task + model): one card shows the task
 * (running, else the queue head) and the next available model, with
 * the viewed run's output. One Stop/Start control. Queue management
 * lists queued tasks and adds new ones. History, checks, session,
 * project facts, and run settings live behind the Details disclosure.
 */
export function ProjectPage({ projectId, initialExecutionId }: { projectId: string; initialExecutionId?: string }) {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const action = useAction();
  // Stop gets its own busy flag: a slow quick-prompt/queue action must
  // never disable the one button that halts a runaway agent.
  const stopAction = useAction();
  const [quickNotice, setQuickNotice] = useState<QuickNotice>();
  const [modal, setModal] = useState<'history' | 'details'>();
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | undefined>(initialExecutionId);
  const project = snapshot?.projects.find((candidate) => candidate.id === projectId);

  // Toast on project state changes
  const prevStateRef = useRef(project?.state);
  useEffect(() => {
    if (project && prevStateRef.current !== project.state) {
      const prev = prevStateRef.current;
      const curr = project.state;
      if (curr === 'paused' && prev !== 'paused') showToast(`Project paused`, 'warn');
      else if (prev === 'paused' && curr !== 'paused') showToast(`Project resumed`, 'success');
      else if (curr === 'blocked') showToast(`Project blocked — check interventions`, 'error');
      else if (curr === 'error') showToast(`Project error: ${project.lastError ?? 'unknown'}`, 'error');
      else if (curr === 'executing' && prev === 'preparing') showToast(`Execution started`, 'info');
      prevStateRef.current = project.state;
    }
  }, [project?.state]);

  const turns = useMemo(
    () => (snapshot?.turnsByProject[projectId] ?? [])
      .toSorted((left, right) => left.queuePosition - right.queuePosition),
    [snapshot, projectId],
  );
  const snapshotExecutions = (snapshot?.executions ?? [])
    .filter((execution) => execution.projectId === projectId);
  // The snapshot carries only the newest 100 executions across ALL lanes;
  // on a busy night another lane's runs push this lane's history out of
  // the transcript. Fetch this project's own history (bounded server-side)
  // and merge, snapshot rows winning on freshness.
  const history = useRequest<Execution[]>('execution.list', {
    projectId,
    limit: 100,
    refreshKey: snapshotExecutions.length,
  });
  const executions = useMemo(() => {
    const byId = new Map<string, Execution>();
    for (const execution of history.data ?? []) byId.set(execution.id, execution);
    for (const execution of snapshotExecutions) byId.set(execution.id, execution);
    return [...byId.values()]
      // startedAt arrives as a JSON string over the socket, not a Date:
      // normalize through `new Date` (crashes the lane on the 2nd run).
      .sort((a, b) => (new Date(b.startedAt ?? 0).getTime() || 0) - (new Date(a.startedAt ?? 0).getTime() || 0));
  }, [history.data, snapshotExecutions]);
  const runningExecution = executions.find((execution) => ACTIVE_EXEC_STATUSES.includes(execution.status));
  const waitingForSlot = project?.state === 'preparing'
    && !runningExecution
    && snapshot !== undefined
    && hasCapacityWait(snapshot);
  const runningExecutionId = runningExecution?.id;
  // A newly running execution beats a previously viewed one; a manual
  // pick made while it runs still sticks until the next run starts. The
  // execution running at mount does not count as "newly" — otherwise an
  // Activity deep link (?execution=) to an older execution would be
  // overridden by whatever happens to be running when the lane opens.
  const prevRunningRef = useRef(runningExecutionId);
  useEffect(() => {
    const previous = prevRunningRef.current;
    prevRunningRef.current = runningExecutionId;
    if (runningExecutionId && runningExecutionId !== previous) {
      setSelectedExecutionId(runningExecutionId);
    }
  }, [runningExecutionId]);

  // Toast when capacity wait resolves (slot freed)
  const prevWaitingRef = useRef(waitingForSlot);
  useEffect(() => {
    if (prevWaitingRef.current && !waitingForSlot) {
      showToast('Provider slot freed — retrying', 'success');
    }
    prevWaitingRef.current = waitingForSlot;
  }, [waitingForSlot]);

  // In-place navigation (already on the lane when a deep link changes).
  useEffect(() => {
    if (initialExecutionId) setSelectedExecutionId(initialExecutionId);
  }, [initialExecutionId]);
  const currentExecution = runningExecution
    ?? executions.find((execution) => execution.id === project?.currentExecutionId)
    ?? executions[0];
  // Deep links can name an execution older than the snapshot's recent-100:
  // fetch it directly instead of silently landing on a different run.
  const linkedExecution = useRequest<Execution>(
    'execution.get',
    { id: initialExecutionId ?? '' },
    Boolean(initialExecutionId)
      && !executions.some((execution) => execution.id === initialExecutionId),
  );
  const fetchedLinked = linkedExecution.data?.id === initialExecutionId
    ? linkedExecution.data
    : undefined;
  const transcriptExecutions = useMemo(() => {
    const merged = fetchedLinked && !executions.some((candidate) => candidate.id === fetchedLinked.id)
      ? [fetchedLinked, ...executions]
      : executions;
    return [...merged].reverse();
  }, [executions, fetchedLinked]);
  const selectedExecution = executions.find((execution) => execution.id === selectedExecutionId)
    ?? fetchedLinked
    ?? currentExecution;
  const jobs = (snapshot?.maintenanceJobs ?? []).filter((job) => job.projectId === projectId);
  const verification = snapshot?.latestVerificationByProject[projectId];
  const git = useRequest<GitStatus>('project.git', {
    id: projectId,
    refreshKey: `${project?.state ?? ''}:${executions.length}`,
  });
  const commits = useRequest<string[]>('project.commits', {
    id: projectId,
    head: git.data?.head.shortSha ?? '',
  }, Boolean(git.data?.head.shortSha));
  const inspect = useRequest<{ todoFiles: string[] }>('project.inspect', { id: projectId });
  const quickPrompts = useRequest<QuickPrompt[]>('prompt.quickList', {});
  const control = (method: string, params: Record<string, unknown> = {}) => {
    void action.run(() => call(method, { id: project!.id, ...params }));
  };
  if (!snapshot) return <div className="empty">Connecting…</div>;
  if (!project) return <div className="empty">Project not found.</div>;

  const done = turns.filter((turn) => turn.status === 'completed').length;
  const currentTurn = turns.find((turn) => turn.id === project.currentTurnId);
  const selectedTurn = turns.find((turn) => turn.id === selectedExecution?.turnId);
  const currentModel = modelForExecution(snapshot.models, selectedExecution);
  const projectInterventions = snapshot.interventions.filter(
    (intervention) => intervention.projectId === projectId,
  );
  const blocked = project.state === 'blocked' || projectInterventions.length > 0;
  const planCandidates = (inspect.data?.todoFiles ?? []).filter(
    (file) => !turns.some((turn) => turn.path === file && turn.status === 'pending'),
  );
  const gauge = gaugeText(project.meta.session);
  // One plain-language status sentence (`.9` R1): the header's first
  // job is answering "what is happening / what do I do" in words.
  // Priority: lane off > blocked > system paused > stopped >
  // running > slot wait > error > finished > queued/idle.
  const pendingTurns = turns.filter((turn) => turn.status === 'pending');
  const pendingCount = pendingTurns.length;
  const laneActive = Boolean(runningExecution) || isCyclingState(project.state);
  const activeTask = laneActive || project.state === 'paused' ? currentTurn : undefined;
  const attentionTurn = turns.find((turn) =>
    ['blocked', 'failed', 'skipped', 'paused'].includes(turn.status));
  const headTurn = activeTask ?? pendingTurns[0] ?? attentionTurn;
  // "Executing TODO.md — 42% complete (refactoring auth)" (Phase 0.7):
  // the header names the task, the agent's progress, and its feedback.
  const progressText = turnProgressText(currentTurn);
  let statusSentence: string;
  if (!project.enabled) {
    statusSentence = 'Lane off — queued tasks will not run until you turn the lane on.';
  } else if (blocked) {
    statusSentence = 'Blocked — resolve the intervention below, then resume.';
  } else if (snapshot.system.paused) {
    statusSentence = 'System paused — nothing runs until the system is resumed.';
  } else if (project.state === 'paused') {
    statusSentence = currentTurn
      ? `Stopped — press Resume to continue ${progressText}.`
      : 'Stopped — press Resume to continue the current task.';
  } else if (runningExecution) {
    statusSentence = currentTurn ? `Executing ${progressText}` : 'Executing…';
  } else if (waitingForSlot) {
    statusSentence = 'Waiting for a free provider slot — retries automatically when one frees.';
  } else if (isCyclingState(project.state)) {
    const finishing = ['checking', 'reviewing', 'verifying', 'committing', 'advancing'].includes(project.state);
    const stage = STAGE_WORDS[project.state] ?? project.state;
    statusSentence = currentTurn
      ? `${finishing ? 'Finishing' : 'Executing'} ${progressText} — ${stage}`
      : `${finishing ? 'Finishing' : 'Executing'} — ${stage}`;
  } else if (project.state === 'error') {
    statusSentence = project.lastError ? `Error — ${project.lastError}` : 'Error — see Details below.';
  } else if (project.state === 'finished') {
    statusSentence = pendingCount > 0
      ? 'Finished — press Start to run the queued tasks.'
      : 'Finished — all queued tasks are done.';
  } else if (pendingCount > 0) {
    statusSentence = `${pendingCount} task${pendingCount === 1 ? '' : 's'} queued${pendingTurns[0] ? ` — next: ${turnProgressText(pendingTurns[0])}` : ''}.`;
  } else {
    statusSentence = 'Ready — add a task below to begin.';
  }
  const taskHint = headTurn
    ? (activeTask
      ? (project.state === 'paused'
        ? 'current task — stopped'
        : runningExecution ? 'running now' : 'finishing up')
      : headTurn.status === 'pending'
        ? 'next in queue'
        : headTurn.status === 'blocked'
          ? 'blocked — resolve the intervention'
          : `${headTurn.status} — retry or remove in Queue`)
    : 'add one below';
  const headProgress = headTurn?.meta.progress;
  const headFeedback = headTurn?.meta.feedback;
  const commitCount = commits.data?.length ?? 0;
  const sessionId = project.meta.session?.currentSessionId;
  const detailsSummary = [
    `tests ${verification?.status ?? 'none'}`,
    `${commitCount} commit${commitCount === 1 ? '' : 's'}`,
    sessionId ? `session ${sessionId.slice(0, 12)}…` : null,
    gauge,
  ].filter(Boolean).join(' · ');
  const sessionSummary = [
    sessionId ? `session ${sessionId.slice(0, 12)}…` : 'no session',
    gauge ?? null,
  ].filter(Boolean).join(' · ');
  const projectSummary = [
    git.data?.branch ?? 'no branch',
    `${done}/${turns.length} task${turns.length === 1 ? '' : 's'} done`,
  ].join(' · ');
  const runSettingsSummary = `review ${project.config.reviewPolicy} · tests ${project.config.verificationPolicy} · commit ${project.config.gitPolicy}`;
  const preferredJobMeta = headTurn?.maintenanceJobId
    ? jobs.find((job) => job.id === headTurn.maintenanceJobId)?.meta
    : undefined;
  const preferredModel = typeof preferredJobMeta?.modelId === 'string' ? preferredJobMeta.modelId : null;
  const nextPick = nextAvailableModel(snapshot, project, preferredModel);
  const modelHint = !nextPick.model
    ? 'no available model — open Models'
    : nextPick.waitingForSlot
      ? 'waiting for a free provider slot'
      : `next available · ${nextPick.provider?.name ?? nextPick.provider?.id ?? 'provider'}`;

  const providersById = useMemo(() => new Map(snapshot?.providers?.map((p) => [p.id, p]) ?? []), [snapshot?.providers]);
  const modelDiagnostics = useMemo(() => {
    const models = snapshot?.models ?? [];
    return models.map((model) => {
      const provider = providersById.get(model.providerId);
      const selectable = model.enabled
        && provider
        && provider.health !== 'down'
        && (!model.cooldownUntil || new Date(model.cooldownUntil).getTime() <= Date.now())
        && model.availability !== 'cooldown'
        && model.availability !== 'unavailable';
      return { model, provider, selectable };
    });
  }, [snapshot?.models, snapshot?.providers]);
  const showDiagnostics = !nextPick.model || nextPick.waitingForSlot;

  const turnById = new Map(turns.map((turn) => [turn.id, turn]));
  const runFacts: Array<[string, string]> = [];
  if (selectedExecution) {
    const commitsOfRun = selectedExecution.meta.commits ?? selectedTurn?.meta.commits;
    if (selectedExecution.durationMs != null) {
      runFacts.push(['Duration', formatDurationMs(selectedExecution.durationMs)]);
    }
    if (commitsOfRun?.length) runFacts.push(['Commits', String(commitsOfRun.length)]);
    if (verification?.turnId === selectedExecution.turnId && verification.status) {
      runFacts.push(['Tests', verification.status]);
    }
    if (currentModel?.identifier) runFacts.push(['Model', currentModel.identifier]);
    if (selectedExecution.agent) runFacts.push(['Agent', selectedExecution.agent]);
    if (selectedExecution.meta.dispatch) runFacts.push(['Session', selectedExecution.meta.dispatch]);
    if (selectedExecution.meta.flavor) runFacts.push(['Type', selectedExecution.meta.flavor]);
  }
  const quickList = quickPrompts.data ?? [{ name: 'Summarize status', prompt: '', requireCommit: false }];
  const runQuickPrompt = (quick: QuickPrompt) => {
    if (!quick.prompt) return;
    setSelectedExecutionId(undefined);
    setQuickNotice(undefined);
    // Run-now semantics (P1-1 decision): a quick prompt deliberately
    // resumes a paused system and starts the lane — unlike the prompt-line
    // queue path, which only hints. The notice must say so when it
    // resumed the system, and name the real remedy per failure branch.
    const wasSystemPaused = snapshot.system.paused;
    void action.run(async () => {
      await call('turn.createPrompt', {
        projectId: project.id,
        prompt: quick.prompt,
        name: quick.name,
        requireCommit: quick.requireCommit,
        // Quick turns are always Fresh read-only (`.8` §2.4) — never
        // inherit the lane thread's possibly-poisoned context.
        dispatch: 'fresh',
        flavor: 'summarize',
        ...(quick.agent ? { agent: quick.agent } : {}),
        front: true,
      });
      let resumedSystem = false;
      try {
        await call('system.resume');
        resumedSystem = wasSystemPaused;
        await call('project.start', { id: project.id });
        setQuickNotice(quickNoticeFor(quick.name, {
          laneOff: !project.enabled,
          resumedSystem,
        }));
      } catch (failure) {
        // The prompt IS queued (front of queue); only the start failed.
        // Say so instead of inviting a duplicate re-click.
        setQuickNotice(quickNoticeFor(quick.name, {
          blocked,
          resumedSystem,
          failureMessage: errorMessage(failure),
        }));
      }
    });
  };
  const selectExecution = (id: string) => {
    setSelectedExecutionId(id);
    // Keep the viewed execution in the URL (refresh/share/deep-link
    // safe) without firing hashchange — replaceState is silent.
    const next = laneHref(projectId, id);
    window.history.replaceState({}, '', next);
  };

  return (
    <div className="stack lane-screen">
      <header className="lane-head">
        <div className="row lane-head-main">
          <span className="crumbs"><a href="#/">Overview</a> /</span>
          <h1>{project.name}</h1>
        </div>
        <div className="row lane-status-row">
          <p className="lane-status" role="status">{statusSentence}</p>
          <div className="row lane-controls">
            {!project.enabled ? (
              <button
                className="primary"
                disabled={action.busy}
                title="Enable this lane (master switch): allows runs again once the lane is resumed or started"
                onClick={() => control('project.setEnabled', { enabled: true })}
              >
                Turn lane on
              </button>
            ) : project.state === 'paused' ? (
              <button className="primary" disabled={action.busy} title="Resume this lane" onClick={() => control('project.resume')}>Resume</button>
            ) : laneActive ? (
              /* One halting button: Stop and the old Pause were the same
                 backend call (stopProjectExecution delegates to
                 pauseProject). It keeps the independent stopAction busy
                 flag so a slow queue action can never disable it. */
              <button
                className="halt"
                disabled={stopAction.busy}
                title="Stop this lane (stops the current task; Resume continues it)"
                onClick={() => void stopAction.run(() => call('project.pause', { id: project.id }))}
              >
                Stop
              </button>
            ) : pendingCount > 0 && ['idle', 'finished', 'error'].includes(project.state) ? (
              <button
                className="primary"
                disabled={action.busy}
                title="Start the lane to run the queued tasks"
                onClick={() => control('project.start')}
              >
                Start
              </button>
            ) : null}
          </div>
        </div>
        <ErrorNote when={stopAction.error}>Stop failed: {stopAction.error}</ErrorNote>
      </header>
      {project.state === 'paused' && (
        <div className="pause-banner" role="alert">
          <span className="pause-banner-icon">⏸</span>
          <span>Project is paused — press <strong>Resume</strong> to continue</span>
        </div>
      )}
      {(snapshot.system.paused
        || (selectedExecution && ['failed', 'crashed'].includes(selectedExecution.status))
        || action.error
        || projectInterventions.length > 0) ? (
        <div className="stack lane-attention" role="region" aria-label="Needs attention">
          {snapshot.system.paused ? (
            <div className="panel row paused-banner" role="status">
              <span>System paused — queued work will not run until resumed.</span>
              <button
                type="button"
                disabled={action.busy}
                onClick={() => void action.run(() => call('system.resume'))}
              >
                Resume system
              </button>
            </div>
          ) : null}
          {selectedExecution && ['failed', 'crashed'].includes(selectedExecution.status) ? (
            <div className="panel row" role="alert">
              <span className="error small">
                Execution {selectedExecution.status}{selectedExecution.error ? `: ${selectedExecution.error}` : ''}
              </span>
              {selectedTurn && !ACTIVE_TURN_STATUSES.includes(selectedTurn.status) ? (
                <button
                  type="button"
                  disabled={action.busy}
                  onClick={() => control('turn.retry', { id: selectedTurn.id })}
                >
                  Retry turn
                </button>
              ) : null}
            </div>
          ) : null}
          <ErrorNote when={action.error}>{action.error}</ErrorNote>
          <Interventions items={projectInterventions} />
        </div>
      ) : null}

      <div className="lane-main">
        <section className="panel lane-queue">
          <h2>Queue</h2>
          <PlanGroups project={project} turns={turns} />
          <PromptLine
            key={project.id}
            project={project}
            jobs={jobs}
            planCandidates={planCandidates}
            planCandidatesError={inspect.error}
            modelsAvailable={hasSelectableModel(snapshot)}
            quickPrompts={quickList}
            quickBlocked={blocked}
            quickBusy={action.busy}
            quickNotice={quickNotice}
            quickError={quickPrompts.error}
            onQuickPrompt={runQuickPrompt}
            turns={turns}
          />
        </section>

        <section className="panel lane-run">
          <div className="lane-run-grid">
            <div className="lane-run-field">
              <span className="lane-run-k">Task</span>
              <strong className="lane-run-v">{headTurn ? turnLabel(headTurn) : 'No task queued'}</strong>
              <span className="muted small">
                {taskHint}{headProgress !== undefined ? ` · ${headProgress}% complete` : ''}
              </span>
            </div>
            {runningExecution && currentModel ? (
              <div className="lane-run-field">
                <span className="lane-run-k">Current model</span>
                <strong className="lane-run-v">{currentModel.identifier}</strong>
                <span className="muted small">
                  {providersById.get(currentModel.providerId) ? `${providersById.get(currentModel.providerId)!.name} (${providersById.get(currentModel.providerId)!.currentConcurrency}/${providersById.get(currentModel.providerId)!.maxConcurrency})` : ''}
                </span>
              </div>
            ) : null}
            <div className="lane-run-field">
              <span className="lane-run-k">Next model</span>
              <strong className={nextPick.model ? 'lane-run-v' : 'lane-run-v muted'}>
                {nextPick.model?.identifier ?? 'No available model'}
              </strong>
              <span className={nextPick.model ? 'muted small' : 'warn-text small'}>{modelHint}</span>
            </div>
          </div>
          {(headTurn && (headTurn.status === 'blocked' || headTurn.status === 'failed')) ? (
            <div className="lane-run-retry">
              <button
                className="small primary"
                disabled={action.busy}
                onClick={() => control('turn.retry', { id: headTurn.id })}
              >
                Retry turn
              </button>
              <span className="muted small">Turn is {headTurn.status} — click to retry</span>
            </div>
          ) : null}
          {showDiagnostics && modelDiagnostics.length > 0 ? (
            <details className="model-diagnostics">
              <summary className="small muted">Model diagnostics</summary>
              <div className="model-diagnostics-grid">
                <div className="diag-header diag-name">Model</div>
                <div className="diag-header">Enabled</div>
                <div className="diag-header">Availability</div>
                <div className="diag-header">Provider (slots)</div>
                <div className="diag-header">Quick action</div>
                {modelDiagnostics.map(({ model, provider, selectable }) => (
                  <div key={model.id} className={`model-diag-row ${selectable ? '' : 'unselectable'}`}>
                    <span className="diag-name" title={model.identifier}>
                      {model.displayName || model.identifier}
                    </span>
                    <span className={`diag-badge ${model.enabled ? 'enabled' : 'disabled'}`}>
                      {model.enabled ? 'enabled' : 'disabled'}
                    </span>
                    <span className={`diag-badge ${model.availability}`}>
                      {model.availability}
                      {model.cooldownUntil && new Date(model.cooldownUntil).getTime() > Date.now()
                        ? ` (${formatDurationMs(new Date(model.cooldownUntil).getTime() - Date.now())} left)`
                        : ''}
                    </span>
                    <span className={`diag-badge provider-${provider?.health ?? 'unknown'}`}>
                      {provider?.name ?? 'no provider'}
                      {provider ? ` (${provider.currentConcurrency}/${provider.maxConcurrency})` : ''}
                    </span>
                    <div className="diag-actions">
                      {!model.enabled && (
                        <button
                          className="small primary"
                          disabled={action.busy}
                          onClick={() => void action.run(() => call('model.update', { id: model.id, enabled: true }))}
                        >
                          Enable
                        </button>
                      )}
                      {provider && provider.currentConcurrency >= provider.maxConcurrency && (
                        <button
                          className="small"
                          disabled={action.busy}
                          onClick={() => void action.run(() => call('provider.update', { id: provider.id, maxConcurrency: provider.maxConcurrency + 1 }))}
                        >
                          +1 slot
                        </button>
                      )}
                      {model.cooldownUntil && new Date(model.cooldownUntil).getTime() > Date.now() && (
                        <button
                          className="small"
                          disabled={action.busy}
                          onClick={() => void action.run(() => call('model.update', { id: model.id, availability: 'available', cooldownUntil: null }))}
                        >
                          Clear cooldown
                        </button>
                      )}
                      {!provider || provider.health === 'down' ? (
                        <button
                          className="small"
                          disabled={action.busy}
                          onClick={() => void action.run(() => call('provider.probe', {}))}
                        >
                          Probe provider
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
          {headFeedback ? (
            <p className="muted small lane-run-feedback" title={headFeedback}>
              Feedback: {headFeedback}
            </p>
          ) : null}
          {selectedExecution ? (
            <div className="lane-run-output">
              <div className="row lane-run-output-head">
                <span className="muted small">
                  Output{selectedTurn ? ` — ${turnLabel(selectedTurn)}` : ''}
                </span>
                <Badge value={selectedExecution.status} />
                <span className="muted small">{formatTime(selectedExecution.startedAt)}</span>
              </div>
              <OutputPanel
                bare
                executionId={selectedExecution.id}
                running={selectedExecution.id === runningExecution?.id
                  || ACTIVE_EXEC_STATUSES.includes(selectedExecution.status)}
                historical={currentExecution !== undefined && selectedExecution.id !== currentExecution.id}
                startedAt={selectedExecution.startedAt}
                durationMs={selectedExecution.durationMs}
              />
              {runFacts.length > 0 ? (
                <details className="turn-details">
                  <summary className="small muted">Run details</summary>
                  <div className="turn-facts">
                    {runFacts.map(([label, value]) => (
                      <span className="fact" key={label}>
                        <span className="fact-k">{label}</span>{' '}{value}
                      </span>
                    ))}
                  </div>
                </details>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      <div className="row lane-more-actions">
        {transcriptExecutions.length > 0 || history.error ? (
          <button type="button" onClick={() => setModal('history')}>
            History ({transcriptExecutions.length})
          </button>
        ) : null}
        <button type="button" onClick={() => setModal('details')}>Details &amp; settings</button>
      </div>

      {modal === 'history' ? (
        <Modal title="History" onClose={() => setModal(undefined)}>
          <ErrorNote when={history.error}>Execution history failed to load: {history.error}</ErrorNote>
          <ErrorNote when={linkedExecution.error && initialExecutionId}>
            Linked run could not be loaded ({linkedExecution.error}) — showing the current run instead.
          </ErrorNote>
          <div className="stack transcript-history-list">
            {transcriptExecutions.map((execution) => {
              const turn = execution.turnId ? turnById.get(execution.turnId) : undefined;
              return (
                <button
                  key={execution.id}
                  type="button"
                  className="turn-history-item"
                  aria-current={execution.id === selectedExecution?.id ? 'true' : undefined}
                  title="View this run's output"
                  onClick={() => {
                    selectExecution(execution.id);
                    setModal(undefined);
                  }}
                >
                  <span className="turn-prompt">{turn ? turnLabel(turn) : execution.template}</span>
                  <span className="turn-history-meta muted small">
                    {execution.status} · {formatTime(execution.startedAt)}
                  </span>
                </button>
              );
            })}
          </div>
        </Modal>
      ) : null}

      {modal === 'details' ? (
        <Modal title={`Details — ${detailsSummary}`} onClose={() => setModal(undefined)}>
          <div className="stack">
            <PanelSection
              title="Checks"
              summary={`tests ${verification?.status ?? 'none'} · ${commitCount} commit${commitCount === 1 ? '' : 's'}`}
            >
              <CommitsPanel
                subject={git.data?.head.subject}
                error={commits.error}
                loading={commits.loading}
                commits={commits.data}
                runCommits={currentExecution?.meta.commits ?? currentTurn?.meta.commits}
                selectedCompleted={Boolean(currentExecution && currentExecution.status === 'completed')}
              />
              <VerificationPanel
                verification={verification}
                busy={action.busy}
                onRunNow={() => control('project.verification.run', { force: true })}
                viewedTurnId={currentExecution?.turnId}
              />
            </PanelSection>
            <PanelSection title="Session" summary={sessionSummary}>
              <SessionPanel
                project={project}
                modelIdentifier={currentModel?.identifier}
                agentLabel={selectedExecution?.agent ?? project.config.agent}
                allowModelChangeInSession={snapshot.system.allowModelChangeInSession}
              />
            </PanelSection>
            <PanelSection title="Project" summary={projectSummary}>
              <ProjectPanel
                project={project}
                git={git.data}
                gitError={git.error}
                verification={verification}
                done={done}
                total={turns.length}
                currentTurn={currentTurn}
                modelIdentifier={currentModel?.identifier}
                sessionId={sessionId}
                snapshot={snapshot}
              />
            </PanelSection>
            <PanelSection title="Run settings" summary={runSettingsSummary}>
              <Settings key={project.id} project={project} />
            </PanelSection>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
