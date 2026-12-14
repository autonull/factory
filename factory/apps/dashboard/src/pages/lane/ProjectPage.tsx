import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ACTIVE_TASK_STATUSES, type Execution } from '@factory/shared';
import { useAction, useRequest } from '../../hooks';
import { call } from '../../realtime';
import { useFactoryStore } from '../../store';
import { Badge, formatTime, statusTone, taskLabel, type QuickPrompt } from '../../lib';
import { hasCapacityWait } from '../../capacity';
import { Interventions } from '../../components/Interventions';
import { Settings } from '../Settings';
import { OutputPanel } from './OutputPanel';
import { Composer } from './Composer';
import { QueuePanel } from './QueuePanel';
import { CommitsPanel, VerificationPanel } from './panels';

type GitStatus = {
  branch: string | null;
  dirty: boolean;
  dirtyFiles: string[];
  head: { shortSha: string | null; subject: string | null; committedAt: string | null };
};

type LanePanelId = 'terminal' | 'composer' | 'queue' | 'secondary' | 'tabdetails' | 'settings';

const LANE_PANEL_IDS: LanePanelId[] = ['terminal', 'composer', 'queue', 'secondary', 'tabdetails', 'settings'];

const LANE_PANEL_LABELS: Record<LanePanelId, string> = {
  terminal: 'Terminal',
  composer: 'Composer',
  queue: 'Queue',
  secondary: 'Commits & Verification',
  tabdetails: 'Tab details',
  settings: 'Workflow settings',
};

function loadLaneOrder(): LanePanelId[] {
  try {
    const raw = localStorage.getItem('factory-lane-order');
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter((id): id is LanePanelId => LANE_PANEL_IDS.includes(id as LanePanelId));
        return [...valid, ...LANE_PANEL_IDS.filter((id) => !valid.includes(id))];
      }
    }
  } catch { /* storage unavailable (private mode) — use default order */ }
  return [...LANE_PANEL_IDS];
}

export function ProjectPage({ projectId, initialExecutionId }: { projectId: string; initialExecutionId?: string }) {
  const snapshot = useFactoryStore((state) => state.snapshot);
  const action = useAction();
  // Stop gets its own busy flag: a slow quick-prompt/queue action must
  // never disable the one button that halts a runaway agent.
  const stopAction = useAction();
  const [quickNotice, setQuickNotice] = useState<{ text: string; tone: 'error' | 'info' }>();
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | undefined>(initialExecutionId);
  const [panelOrder, setPanelOrder] = useState<LanePanelId[]>(loadLaneOrder);
  const [layoutMode, setLayoutMode] = useState(false);
  const [dragPanel, setDragPanel] = useState<LanePanelId>();
  useEffect(() => {
    try { localStorage.setItem('factory-lane-order', JSON.stringify(panelOrder)); } catch { /* ignore */ }
  }, [panelOrder]);
  const movePanel = (id: LanePanelId, dir: -1 | 1) => {
    setPanelOrder((current) => {
      const next = [...current];
      const from = next.indexOf(id);
      const to = from + dir;
      if (from < 0 || to < 0 || to >= next.length) return current;
      [next[from], next[to]] = [next[to]!, next[from]!];
      return next;
    });
  };
  const dropPanel = (target: LanePanelId) => {
    if (!dragPanel || dragPanel === target) return;
    setPanelOrder((current) => {
      const next = current.filter((id) => id !== dragPanel);
      next.splice(next.indexOf(target), 0, dragPanel);
      return next;
    });
    setDragPanel(undefined);
  };
  const project = snapshot?.projects.find((candidate) => candidate.id === projectId);
  const tasks = useMemo(
    () => (snapshot?.tasksByProject[projectId] ?? [])
      .toSorted((left, right) => left.queuePosition - right.queuePosition),
    [snapshot, projectId],
  );
  const snapshotExecutions = (snapshot?.executions ?? [])
    .filter((execution) => execution.projectId === projectId);
  // The snapshot carries only the newest 100 executions across ALL lanes;
  // on a busy night another lane's runs push this lane's history out of
  // the picker. Fetch this project's own history (bounded server-side)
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
  const runningExecution = executions.find((execution) => (
    execution.status === 'running' || execution.status === 'starting'
  ));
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
  const pickerExecutions = fetchedLinked && !executions.some((candidate) => candidate.id === fetchedLinked.id)
    ? [fetchedLinked, ...executions]
    : executions;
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

  const done = tasks.filter((task) => task.status === 'completed').length;
  const currentTask = tasks.find((task) => task.id === project.currentTaskId);
  const selectedTask = tasks.find((task) => task.id === selectedExecution?.taskId);
  const currentModel = snapshot.models.find(
    (model) => model.id === selectedExecution?.modelId,
  );
  const projectInterventions = snapshot.interventions.filter(
    (intervention) => intervention.projectId === projectId,
  );
  const blocked = project.state === 'blocked' || projectInterventions.length > 0;
  const planCandidates = (inspect.data?.todoFiles ?? []).filter(
    (file) => !tasks.some((task) => task.path === file && task.status === 'pending'),
  );
  const pendingTasks = tasks.filter((task) => task.status === 'pending')
    .toSorted((a, b) => a.queuePosition - b.queuePosition);
  const nextTask = pendingTasks[0];
  const quickList = quickPrompts.data ?? [{ name: 'Summarize status', prompt: '', requireCommit: false }];
  const runQuickPrompt = (quick: QuickPrompt) => {
    if (!quick.prompt) return;
    setSelectedExecutionId(undefined);
    setQuickNotice(undefined);
    // Run-now semantics (P1-1 decision): a quick prompt deliberately
    // resumes a paused system and starts the lane — unlike the composer
    // queue path, which only hints. The notice must say so when it
    // resumed the system, and name the real remedy per failure branch.
    const wasSystemPaused = snapshot.system.paused;
    void action.run(async () => {
      await call('task.createPrompt', {
        projectId: project.id,
        prompt: quick.prompt,
        name: quick.name,
        requireCommit: quick.requireCommit,
        front: true,
      });
      let resumedSystem = false;
      try {
        await call('system.resume');
        resumedSystem = wasSystemPaused;
        await call('project.start', { id: project.id });
        if (!project.enabled) {
          setQuickNotice({
            tone: 'error',
            text: `“${quick.name}” is queued at the front — but this lane is off (⏻), `
              + 'so it will not run until you turn the lane on and press Start.'
              + (resumedSystem ? ' System resumed.' : ''),
          });
        } else if (resumedSystem) {
          setQuickNotice({
            tone: 'info',
            text: `“${quick.name}” is queued at the front — system resumed to run it now.`,
          });
        }
      } catch (failure) {
        // The prompt IS queued (front of queue); only the start failed.
        // Say so instead of inviting a duplicate re-click.
        const message = failure instanceof Error ? failure.message : String(failure);
        const resumedNote = resumedSystem ? ' The system was resumed.' : '';
        setQuickNotice({
          tone: 'error',
          text: blocked
            ? `“${quick.name}” is queued at the front, but this lane is blocked: ${message} `
              + `Resolve the open intervention and it will run — do not click the quick prompt again.${resumedNote}`
            : `“${quick.name}” is queued at the front, but starting it failed: ${message} `
              + `Fix the cause, then press Start — do not click the quick prompt again.${resumedNote}`,
        });
      }
    });
  };
  const executionPicker = pickerExecutions.length > 0 ? (
    <>
    <select
      className="execution-picker"
      aria-label="Viewing execution"
      title="Viewing execution"
      value={selectedExecution?.id ?? ''}
      onChange={(event) => {
        setSelectedExecutionId(event.target.value);
        // Keep the viewed execution in the URL (refresh/share/deep-link
        // safe) without firing hashchange — replaceState is silent.
        const next = event.target.value
          ? `#/projects/${projectId}?execution=${encodeURIComponent(event.target.value)}`
          : `#/projects/${projectId}`;
        window.history.replaceState({}, '', next);
      }}
    >
      {pickerExecutions.map((execution) => {
        const task = tasks.find((candidate) => candidate.id === execution.taskId);
        return (
          <option key={execution.id} value={execution.id}>
            {formatTime(execution.startedAt)} · {task ? taskLabel(task) : execution.template} · {execution.status === 'completed' ? 'done' : execution.status}
          </option>
        );
      })}
    </select>
    {history.error ? (
      <span className="error small" role="alert">Execution history failed to load: {history.error}</span>
    ) : null}
    {linkedExecution.error && initialExecutionId ? (
      <span className="error small" role="alert">
        Linked execution could not be loaded ({linkedExecution.error}) — showing the current run instead.
      </span>
    ) : null}
    </>
  ) : undefined;

  const lanePanels: Record<LanePanelId, ReactNode> = {
    terminal: (
      <OutputPanel
        running={selectedExecution?.status === 'running' || selectedExecution?.status === 'starting'}
        startedAt={selectedExecution?.startedAt}
        durationMs={selectedExecution?.durationMs}
        executionId={selectedExecution?.id}
        title={selectedTask ? taskLabel(selectedTask) : 'Terminal'}
        modelLabel={currentModel?.identifier}
        picker={executionPicker}
      />
    ),
    composer: (
      <Composer
        key={project.id}
        project={project}
        jobs={jobs}
        planCandidates={planCandidates}
        modelsAvailable={snapshot.models.some((model) => (
          model.enabled && !['unavailable', 'cooldown'].includes(model.availability)
        ))}
        quickPrompts={quickList}
        quickBlocked={blocked}
        quickBusy={action.busy}
        quickNotice={quickNotice}
        quickError={quickPrompts.error}
        onQuickPrompt={runQuickPrompt}
      />
    ),
    queue: (
      <details className="panel lane-details">
        <summary>
          <span>
            {nextTask
              ? <>Up next: <strong>{taskLabel(nextTask)}</strong> · {pendingTasks.length} queued · {done} done</>
              : <>Up next: nothing queued · {done} done</>}
          </span>
          <span className="muted small">expand</span>
        </summary>
        <QueuePanel key={project.id} project={project} tasks={tasks} candidates={planCandidates} candidatesError={inspect.error} />
      </details>
    ),
    secondary: (
      <div className="split">
        <CommitsPanel
          subject={git.data?.head.subject}
          error={commits.error}
          loading={commits.loading}
          commits={commits.data}
          runCommits={selectedExecution?.meta.commits ?? selectedTask?.meta.commits}
          selectedCompleted={Boolean(selectedExecution && selectedExecution.status === 'completed')}
        />
        <VerificationPanel
          verification={verification}
          busy={action.busy}
          onRunNow={() => control('project.verification.run', { force: true })}
          viewedTaskId={selectedExecution?.taskId}
        />
      </div>
    ),
    tabdetails: (
      <details className="panel lane-details">
        <summary>▤ Tab details</summary>
        <div className="kv"><span>Progress</span><span>{done}/{tasks.length} tasks done</span></div>
        <div className="kv"><span>Now</span><span>{currentTask ? taskLabel(currentTask) : '—'}</span></div>
        <div className="kv"><span>Model</span><span>{currentModel?.identifier ?? '—'}</span></div>
        {selectedExecution?.opencodeSessionId ? (
          <div className="kv"><span>OpenCode session</span><span title="Continue this exact session in a terminal tab">{selectedExecution.opencodeSessionId}</span></div>
        ) : null}
        <div className="kv">
          <span>Branch</span>
          <span title={git.data?.dirtyFiles.join('\n') || undefined}>{git.data ? `${git.data.branch ?? '(detached)'} · ${git.data.dirty ? `${git.data.dirtyFiles.length} dirty files` : 'clean'}` : '—'}</span>
        </div>
        {git.error ? <div className="kv"><span>Git status error</span><span className="error">{git.error}</span></div> : null}
        <div className="kv">
          <span>Last commit</span>
          <span>{git.data?.head.shortSha ? `${git.data.head.shortSha} ${git.data.head.subject ?? ''}` : '—'}</span>
        </div>
        <div className="kv">
          <span>Tests</span>
          <span>{verification ? `${verification.status} · ${formatTime(verification.endedAt ?? verification.startedAt)}` : 'no run yet'}</span>
        </div>
        {project.lastError ? <div className="kv"><span>Last error</span><span className="error">{project.lastError}</span></div> : null}
        <div className="kv"><span>Language</span><span>{project.language ?? 'unknown'} · {project.packageManager ?? 'no pkg mgr'}</span></div>
        <div className="kv"><span>Repository</span><span title={project.repoPath}>{project.repoPath}</span></div>
        <div className="kv"><span>Created</span><span>{formatTime(project.createdAt)}</span></div>
        <div className="kv"><span>Updated</span><span>{formatTime(project.updatedAt)}</span></div>
      </details>
    ),
    settings: (
      <details className="settings-details">
        <summary>⚙ Workflow settings — prompts, stages, limits</summary>
        <Settings project={project} />
      </details>
    ),
  };

  const renderPanel = (id: LanePanelId, node: ReactNode) => (
    <div
      key={id}
      className={`dock-panel${layoutMode ? ' dock-editing' : ''}`}
      data-panel={id}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); dropPanel(id); }}
    >
      {layoutMode ? (
        <div className="dock-bar">
          <span
            className="dock-grip"
            draggable
            title="Drag to reorder"
            aria-label={`Drag ${LANE_PANEL_LABELS[id]}`}
            onDragStart={(event) => { setDragPanel(id); event.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => setDragPanel(undefined)}
          >
            ⤢
          </span>
          <span>{LANE_PANEL_LABELS[id]}</span>
          <button type="button" aria-label={`Move ${LANE_PANEL_LABELS[id]} up`} disabled={panelOrder[0] === id} onClick={() => movePanel(id, -1)}>↑</button>
          <button type="button" aria-label={`Move ${LANE_PANEL_LABELS[id]} down`} disabled={panelOrder[panelOrder.length - 1] === id} onClick={() => movePanel(id, 1)}>↓</button>
        </div>
      ) : null}
      {node}
    </div>
  );

  return (
    <div className="stack lane">
      <header className="lane-head">
        <div className="row lane-head-main">
          <span className="crumbs"><a href="#/">Overview</a> /</span>
          <h1>{project.name}</h1>
          <Badge value={project.state} />
          {git.data?.branch ? <span className="badge">{git.data.branch}</span> : null}
          {git.data ? (
            <span className={`badge ${statusTone(git.data.dirty ? 'error' : 'passed')}`}>
              {git.data.dirty ? `${git.data.dirtyFiles.length} dirty` : 'clean'}
            </span>
          ) : null}
          {verification ? (
            <span className={`badge ${statusTone(verification.status)}`}>
              tests {verification.status}
            </span>
          ) : null}
        </div>
        <div className="row lane-controls">
          <button
            type="button"
            aria-pressed={layoutMode}
            title="Customize panel layout on this device"
            onClick={() => setLayoutMode((value) => !value)}
          >
            ⛶ Layout
          </button>
          {['idle', 'finished', 'error'].includes(project.state) ? (
            <button disabled={action.busy} title="Start the lane (also resumes a paused or finished lane)" onClick={() => control('project.start')}>▷ Start</button>
          ) : null}
          <button
            aria-pressed={project.enabled}
            title={project.enabled
              ? 'Disable this lane (master switch): stops its current run and parks it until re-enabled'
              : 'Enable this lane (master switch): allows runs again once the lane is resumed/started'}
            onClick={() => control('project.setEnabled', { enabled: !project.enabled })}
          >
            {project.enabled ? '⏻ Lane on' : '⏻ Lane off'}
          </button>
          {project.state === 'paused' ? (
            <button disabled={action.busy} title="Resume this lane" onClick={() => control('project.resume')}>▶ Resume</button>
          ) : ['idle', 'finished', 'blocked', 'error'].includes(project.state) ? null : (
            /* One halting button: Pause and Stop were the same backend
               call (stopProjectExecution delegates to pauseProject).
               It keeps the independent stopAction busy flag so a slow
               queue action can never disable the halt button. */
            <button disabled={stopAction.busy} title="Pause this lane (stops the current execution; Resume continues the same task)" onClick={() => void stopAction.run(() => call('project.pause', { id: project.id }))}>⏸ Pause</button>
          )}
        </div>
        {blocked ? (
          <p className="muted small lane-blocked-note">
            Lane is blocked — quick prompts queue at the front and run once the intervention above is resolved.
          </p>
        ) : null}
        {waitingForSlot ? (
          <p className="muted small lane-slot-note">
            Waiting for a provider slot — retries automatically when one frees. Raise Slots in Models to run same-provider lanes in parallel.
          </p>
        ) : null}
        {stopAction.error ? <p className="error small" role="alert">Pause failed: {stopAction.error}</p> : null}
      </header>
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
        <div className="panel row execution-failed-banner" role="alert">
          <span className="error small">
            Execution {selectedExecution.status}{selectedExecution.error ? `: ${selectedExecution.error}` : ''}
          </span>
          {selectedTask && !ACTIVE_TASK_STATUSES.includes(selectedTask.status) ? (
            <button
              type="button"
              disabled={action.busy}
              onClick={() => control('task.retry', { id: selectedTask.id })}
            >
              Retry task
            </button>
          ) : null}
        </div>
      ) : null}
      {action.error ? <div className="error small" role="alert">{action.error}</div> : null}
      <Interventions items={projectInterventions} />

      {layoutMode ? (
        <div className="panel dock-hint row">
          <span className="muted small">⤢ Drag panels by their grip, or use ↑ ↓ — order is saved on this device.</span>
          <button type="button" onClick={() => setPanelOrder([...LANE_PANEL_IDS])}>Reset layout</button>
          <button type="button" className="primary" onClick={() => setLayoutMode(false)}>Done</button>
        </div>
      ) : null}
      {panelOrder.map((id) => renderPanel(id, lanePanels[id]))}
    </div>
  );
}
