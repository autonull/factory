import { useEffect, useMemo, useRef, useState } from 'react';
import { ACTIVE_EXEC_STATUSES, ACTIVE_TURN_STATUSES, type Execution, type QuickPrompt } from '@factory/shared';
import { useAction, useRequest } from '../../hooks';
import { call } from '../../realtime';
import { useFactoryStore } from '../../store';
import { ErrorNote, errorMessage, gaugeText, laneHref, modelForExecution, turnLabel } from '../../lib';
import { hasCapacityWait, hasSelectableModel } from '../../capacity';
import { quickNoticeFor, type QuickNotice } from '../../notices';
import { Interventions } from '../../components/Interventions';
import { Settings } from '../Settings';
import { Transcript } from './Transcript';
import { PromptLine } from './PromptLine';
import { TurnChips } from './TurnChips';
import { CommitsPanel, PanelSection, ProjectPanel, SessionPanel, VerificationPanel, type GitStatus } from './panels';

/**
 * Transcript lane screen (`.8` §3): status strip, transcript
 * scrollback, progressive disclosures (Checks / Session / Lane
 * details / Workflow), and the prompt line sticky at the bottom of
 * the lane column. No dock, no Layout mode — one column at any width.
 */
export function ProjectPage({ projectId, initialExecutionId }: { projectId: string; initialExecutionId?: string }) {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const action = useAction();
  // Stop gets its own busy flag: a slow quick-prompt/queue action must
  // never disable the one button that halts a runaway agent.
  const stopAction = useAction();
  const [quickNotice, setQuickNotice] = useState<QuickNotice>();
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | undefined>(initialExecutionId);
  const project = snapshot?.projects.find((candidate) => candidate.id === projectId);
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
  // Priority: lane off > blocked > system paused > lane paused >
  // running > slot wait > error > finished > queued/idle.
  const pendingCount = turns.filter((turn) => turn.status === 'pending').length;
  let statusSentence: string;
  if (!project.enabled) {
    statusSentence = 'Lane off — queued turns will not run until you turn the lane on.';
  } else if (blocked) {
    statusSentence = 'Blocked — resolve the intervention below, then resume.';
  } else if (snapshot.system.paused) {
    statusSentence = 'System paused — nothing runs until the system is resumed.';
  } else if (project.state === 'paused') {
    statusSentence = 'Paused — resume to run queued turns.';
  } else if (runningExecution) {
    statusSentence = currentTurn ? `Running: ${turnLabel(currentTurn)}` : 'Running…';
  } else if (waitingForSlot) {
    statusSentence = 'Waiting for a free provider slot — retries automatically when one frees.';
  } else if (project.state === 'error') {
    statusSentence = project.lastError ? `Error — ${project.lastError}` : 'Error — see Lane details below.';
  } else if (project.state === 'finished') {
    statusSentence = pendingCount > 0
      ? 'Finished — press Start to run the queued turns.'
      : 'Finished — all queued turns are done.';
  } else if (pendingCount > 0) {
    statusSentence = `${pendingCount} turn${pendingCount === 1 ? '' : 's'} queued — will run in order.`;
  } else {
    statusSentence = 'Ready — queue a turn below to begin.';
  }
  const laneFacts = [
    git.data?.branch ?? null,
    git.data ? (git.data.dirty ? `${git.data.dirtyFiles.length} dirty files` : 'clean tree') : null,
    verification ? `tests ${verification.status}` : null,
    gauge,
  ].filter(Boolean).join(' · ');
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
            {['idle', 'finished', 'error'].includes(project.state) ? (
              <button className="primary" disabled={action.busy} title="Start the lane (also resumes a paused or finished lane)" onClick={() => control('project.start')}>Start</button>
            ) : null}
            <button
              className={project.enabled ? 'switch-on' : undefined}
              aria-pressed={project.enabled}
              title={project.enabled
                ? 'Disable this lane (master switch): stops its current run and parks it until re-enabled'
                : 'Enable this lane (master switch): allows runs again once the lane is resumed/started'}
              onClick={() => control('project.setEnabled', { enabled: !project.enabled })}
            >
              {project.enabled ? 'Turn lane off' : 'Turn lane on'}
            </button>
            {project.state === 'paused' ? (
              <button className="primary" disabled={action.busy} title="Resume this lane" onClick={() => control('project.resume')}>Resume</button>
            ) : ['idle', 'finished', 'blocked', 'error'].includes(project.state) ? null : (
              /* One halting button: Pause and Stop were the same backend
                 call (stopProjectExecution delegates to pauseProject).
                 It keeps the independent stopAction busy flag so a slow
                 queue action can never disable the halt button. */
              <button className="halt" disabled={stopAction.busy} title="Pause this lane (stops the current execution; Resume continues the same turn)" onClick={() => void stopAction.run(() => call('project.pause', { id: project.id }))}>Pause</button>
            )}
          </div>
        </div>
        {laneFacts ? <p className="muted small lane-facts" title="Branch · working tree · tests · lane session context">{laneFacts}</p> : null}
        <ErrorNote when={stopAction.error}>Pause failed: {stopAction.error}</ErrorNote>
      </header>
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

      <Transcript
        executions={transcriptExecutions}
        turns={turns}
        models={snapshot.models}
        selectedId={selectedExecution?.id}
        currentId={currentExecution?.id}
        verificationTurnId={verification?.turnId}
        verificationStatus={verification?.status}
        onSelect={selectExecution}
        historyError={history.error}
        linkedError={linkedExecution.error}
        linkedId={initialExecutionId}
      />

      <details className="panel lane-details consolidated-details">
        <summary>
          <span>
            Details — tests {verification?.status ?? 'none'} · {commits.data?.length ?? 0} commit{(commits.data?.length ?? 0) === 1 ? '' : 's'}
            {project.meta.session?.currentSessionId ? <> · session {project.meta.session.currentSessionId.slice(0, 12)}…</> : null}
            {gauge ? <> · {gauge}</> : null}
          </span>
        </summary>
        <PanelSection title="Checks">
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
        <PanelSection title="Session">
          <SessionPanel
            project={project}
            modelIdentifier={currentModel?.identifier}
            agentLabel={selectedExecution?.agent ?? project.config.agent}
            allowModelChangeInSession={snapshot.system.allowModelChangeInSession}
          />
        </PanelSection>
        <PanelSection title="Project">
          <ProjectPanel
            project={project}
            git={git.data}
            gitError={git.error}
            verification={verification}
            done={done}
            total={turns.length}
            currentTurn={currentTurn}
            modelIdentifier={currentModel?.identifier}
            sessionId={project.meta.session?.currentSessionId}
          />
        </PanelSection>
        <PanelSection title="Run settings">
          <Settings key={project.id} project={project} />
        </PanelSection>
      </details>

      <div className="lane-bottom">
        <TurnChips project={project} turns={turns} />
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
        />
      </div>
    </div>
  );
}
