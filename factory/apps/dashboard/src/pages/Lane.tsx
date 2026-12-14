import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MaintenanceJob, Project, Task } from '@factory/shared';
import { useAction, useRequest } from '../hooks';
import { call, realtime } from '../realtime';
import { useFactoryStore } from '../store';
import { Badge, formatDurationMs, formatTime, statusTone, taskLabel, type QuickPrompt } from '../lib';
import { Interventions } from '../components/Interventions';
import { Settings } from './Settings';

function OutputPanel({
  executionId,
  title = 'Live output',
  modelLabel,
  picker,
  follow = false,
  startedAt,
  running = false,
  durationMs,
}: {
  executionId?: string;
  title?: string;
  modelLabel?: string;
  picker?: ReactNode;
  follow?: boolean;
  startedAt?: Date | string | null;
  running?: boolean;
  durationMs?: number | null;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const [wrap, setWrap] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  const elapsedLabel = running && startedAt
    ? `⏱ ${formatDurationMs(now - new Date(startedAt).getTime())}`
    : durationMs != null
      ? `⏱ ${formatDurationMs(durationMs)}`
      : '';
  const output = useFactoryStore((state) => (
    executionId ? state.outputs[executionId] ?? '' : ''
  ));
  const clear = useFactoryStore((state) => state.clearOutput);
  const append = useFactoryStore((state) => state.appendOutput);

  useEffect(() => {
    if (!executionId) {
      realtime.subscribeExecution(undefined);
      return;
    }
    realtime.subscribeExecution(executionId);
    clear(executionId);
    void call<{ output: string }>('execution.output', { id: executionId })
      .then((result) => append(executionId, result.output))
      .catch(() => undefined);
  }, [executionId, clear, append]);

  useEffect(() => {
    if (follow && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [output, follow]);

  return (
    <section className="panel output-panel">
      <div className="spread terminal-head">
        <div className="row">
          <h2 style={{ margin: 0, textTransform: 'none' }}>{title}</h2>
          {modelLabel ? <span className="muted small">{modelLabel}</span> : null}
          {elapsedLabel ? <span className="muted small elapsed">{elapsedLabel}</span> : null}
        </div>
        <div className="row terminal-tools">
          <button
            type="button"
            className="small-btn"
            aria-pressed={wrap}
            title={wrap ? 'Wrapped lines — click for horizontal scroll' : 'Horizontal scroll — click to wrap'}
            onClick={() => setWrap((value) => !value)}
          >
            {wrap ? '↩ wrap' : '↔ scroll'}
          </button>
          {picker ?? <span className="muted small">{executionId ?? 'no execution'}</span>}
        </div>
      </div>
      <pre ref={preRef} className={`output${wrap ? '' : ' nowrap'}`}>{output || 'No output yet.'}</pre>
    </section>
  );
}


type GitStatus = {
  branch: string | null;
  dirty: boolean;
  dirtyFiles: string[];
  head: { shortSha: string | null; subject: string | null; committedAt: string | null };
};

function Composer({
  project,
  jobs,
  planCandidates,
}: {
  project: Project;
  jobs: MaintenanceJob[];
  planCandidates: string[];
}) {
  const action = useAction();
  const [mode, setMode] = useState<'plan' | 'job' | 'custom'>('plan');
  const [planPath, setPlanPath] = useState(planCandidates[0] ?? 'TODO.md');
  const [jobId, setJobId] = useState('');
  const [promptText, setPromptText] = useState('');
  const [runPlan, setRunPlan] = useState('');
  const [repeat, setRepeat] = useState(1);
  const [requireCommit, setRequireCommit] = useState(true);

  const selectedJob = jobs.find((job) => job.id === jobId) ?? jobs[0];

  const pickJob = (id: string) => {
    setJobId(id);
    const job = jobs.find((candidate) => candidate.id === id);
    if (job) setPromptText(job.prompt);
  };

  const run = () => {
    if (mode === 'plan') {
      const path = planPath.trim();
      if (!path) return;
      void action.run(() => call('task.create', { projectId: project.id, path }));
      return;
    }
    const prompt = promptText.trim();
    if (!prompt) return;
    void action.run(() => call('task.createPrompt', {
      projectId: project.id,
      prompt,
      ...(runPlan.trim() ? { planPath: runPlan.trim() } : {}),
      repeat,
      requireCommit,
      name: mode === 'job' && selectedJob && prompt === selectedJob.prompt
        ? selectedJob.name
        : 'One-off prompt',
    }));
  };

  return (
    <section className="panel form composer composer-bar">
      <div className="segmented" role="tablist" aria-label="Prompt source">
        <button type="button" className={mode === 'plan' ? 'active' : ''} onClick={() => setMode('plan')}>
          ▸ Continue plan
        </button>
        <button type="button" className={mode === 'job' ? 'active' : ''} onClick={() => setMode('job')}>
          ⌘ Prompt job
        </button>
        <button type="button" className={mode === 'custom' ? 'active' : ''} onClick={() => setMode('custom')}>
          ✎ Custom
        </button>
      </div>

      {mode === 'plan' ? (
        <label>
          Plan file
          <input
            list="composer-plans"
            value={planPath}
            onChange={(event) => setPlanPath(event.target.value)}
            id="composer-plan"
            placeholder="TODO.md"
            onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); run(); } }}
          />
          <datalist id="composer-plans">
            {planCandidates.map((file) => <option key={file} value={file} />)}
          </datalist>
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
                {jobs.length === 0 ? <option value="">No jobs — add some on the Prompts page</option> : null}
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
            onChange={(event) => setPromptText(event.target.value)}
            placeholder={'Paste a prompt, like into a terminal tab.\nUse {{task.plan}} for the plan file in Options.'}
            onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); run(); } }}
          />
          <details className="composer-options">
            <summary className="small muted">Options — plan file, repeat, require commit</summary>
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
                  value={repeat}
                  onChange={(event) => setRepeat(Math.min(20, Math.max(1, Number(event.target.value) || 1)))}
                />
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

      {action.error ? <div className="error small">{action.error}</div> : null}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={action.busy || (mode === 'plan' ? !planPath.trim() : !promptText.trim())}
          onClick={run}
        >
          Queue run{mode !== 'plan' && repeat > 1 ? ` ×${repeat}` : ''} ↓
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


function QueuePanel({
  project,
  tasks,
  candidates,
}: {
  project: Project;
  tasks: Task[];
  candidates: string[];
}) {
  const action = useAction();
  const [path, setPath] = useState('');
  const [dragTaskId, setDragTaskId] = useState<string>();
  const [overTaskId, setOverTaskId] = useState<string>();
  const pending = tasks.filter((task) => task.status === 'pending')
    .toSorted((a, b) => a.queuePosition - b.queuePosition);
  const active = tasks.filter((task) => !['pending', 'completed', 'skipped'].includes(task.status));
  const history = tasks.filter((task) => task.status === 'completed')
    .toSorted((a, b) => b.queuePosition - a.queuePosition).slice(0, 5);
  // Backend contracts differ per method: task.reorder wants
  // { projectId, taskId, position }; task.retry/skip/delete read the task
  // id from `id` (see ws/methods.ts). Passing { id: project.id, taskId }
  // here silently broke ↑↓/Retry/Skip/Remove before.
  const control = (method: string, params: Record<string, unknown>) => {
    void action.run(() => call(method, params));
  };
  const reorder = (taskId: string, position: number) => {
    control('task.reorder', { projectId: project.id, taskId, position });
  };
  const add = (value: string) => {
    void action.run(() => call('task.create', { projectId: project.id, path: value }));
  };

  const dropTask = (target: Task, index: number) => {
    if (!dragTaskId || dragTaskId === target.id || index < 0) return;
    // Backend position is the index in the pending list without the dragged
    // task; dropping onto a row takes that row's position (see reorderTasks).
    reorder(dragTaskId, index);
  };
  const clearDrag = () => { setDragTaskId(undefined); setOverTaskId(undefined); };

  const row = (task: Task, index: number) => (
    <tr
      key={task.id}
      className={[
        task.status === 'pending' && dragTaskId === task.id ? 'queue-dragging' : '',
        task.status === 'pending' && overTaskId === task.id && dragTaskId !== task.id ? 'queue-drag-over' : '',
      ].filter(Boolean).join(' ') || undefined}
      onDragOver={task.status === 'pending' && dragTaskId && dragTaskId !== task.id ? (event) => {
        event.preventDefault();
        setOverTaskId(task.id);
      } : undefined}
      onDrop={task.status === 'pending' ? (event) => {
        event.preventDefault();
        dropTask(task, index);
        clearDrag();
      } : undefined}
    >
      <td className="small muted">
        {task.status === 'pending' ? (
          <span
            className="queue-grip"
            draggable={!action.busy}
            title="Drag to reorder"
            aria-label={`Drag ${taskLabel(task)} to reorder`}
            onDragStart={(event) => {
              setDragTaskId(task.id);
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', task.id);
            }}
            onDragEnd={clearDrag}
          >
            ⋮⋮
          </span>
        ) : null}
        {index >= 0 ? index + 1 : '—'}
      </td>
      <td>
        {taskLabel(task)}
        {task.kind === 'maintenance' && task.path !== taskLabel(task) ? (
          <span className="small muted"> · {task.path}</span>
        ) : null}
        <span className="small muted"> · {task.kind === 'todo' ? 'plan' : 'prompt'}</span>
      </td>
      <td><Badge value={task.status} /></td>
      <td className="small muted">{task.continuationCount + task.failureCount} tries</td>
      <td className="small muted">{task.meta.lastProgress ?? '—'}</td>
      <td>
        <div className="row queue-actions">
          {task.status === 'pending' ? (
            <>
              <button disabled={action.busy || index <= 0} title="Move up" onClick={() => reorder(task.id, index - 1)}>↑</button>
              <button disabled={action.busy || index < 0 || index >= pending.length - 1} title="Move down" onClick={() => reorder(task.id, index + 1)}>↓</button>
            </>
          ) : null}
          {['blocked', 'failed'].includes(task.status) ? (
            <button disabled={action.busy} onClick={() => control('task.retry', { id: task.id })}>Retry</button>
          ) : null}
          {!['completed', 'skipped'].includes(task.status) ? (
            <button disabled={action.busy} onClick={() => control('task.skip', { id: task.id })}>Skip</button>
          ) : null}
          {task.status !== 'active' ? (
            <button disabled={action.busy} onClick={() => control('task.delete', { id: task.id })}>Remove</button>
          ) : null}
        </div>
      </td>
    </tr>
  );

  return (
    <div>
      <form
        className="queue-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) add(path.trim());
        }}
      >
        <input
          list="queue-plans"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          placeholder="Add a plan file, e.g. TODO.md"
        />
        <datalist id="queue-plans">
          {candidates.map((file) => <option key={file} value={file} />)}
        </datalist>
        <button disabled={action.busy || !path.trim()}>Add plan</button>
      </form>
      {action.error ? <div className="error small">{action.error}</div> : null}
      {pending.length > 1 ? (
        <div className="muted small queue-hint">Drag ⋮⋮ to reorder, or use ↑ ↓.</div>
      ) : null}
      {pending.length === 0 && active.length === 0 ? (
        <div className="empty">Queue is empty — paste a prompt in the composer above, add a plan file, or press ▶ Summarize status.</div>
      ) : (
        <table>
          <thead><tr><th>#</th><th>Work</th><th>Status</th><th>Attempts</th><th>Progress</th><th /></tr></thead>
          <tbody>
            {active.map((task) => row(task, -1))}
            {pending.map((task, index) => row(task, index))}
          </tbody>
        </table>
      )}
      {history.length > 0 ? (
        <details>
          <summary className="small muted">Recently completed</summary>
          <table>
            <tbody>{history.map((task) => row(task, -1))}</tbody>
          </table>
        </details>
      ) : null}
    </div>
  );
}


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
  const executions = (snapshot?.executions ?? [])
    .filter((execution) => execution.projectId === projectId);
  const runningExecution = executions.find((execution) => (
    execution.status === 'running' || execution.status === 'starting'
  ));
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
  const selectedExecution = executions.find((execution) => execution.id === selectedExecutionId)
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
  });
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
    void action.run(async () => {
      await call('task.createPrompt', {
        projectId: project.id,
        prompt: quick.prompt,
        name: quick.name,
        requireCommit: quick.requireCommit,
        front: true,
      });
      await call('system.resume');
      await call('project.start', { id: project.id });
    });
  };
  const executionPicker = executions.length > 0 ? (
    <select
      className="execution-picker"
      aria-label="Viewing execution"
      title="Viewing execution"
      value={selectedExecution?.id ?? ''}
      onChange={(event) => setSelectedExecutionId(event.target.value)}
    >
      {executions.map((execution) => {
        const task = tasks.find((candidate) => candidate.id === execution.taskId);
        return (
          <option key={execution.id} value={execution.id}>
            {formatTime(execution.startedAt).slice(11)} · {task ? taskLabel(task) : execution.template} · {execution.status === 'completed' ? 'done' : execution.status}
          </option>
        );
      })}
    </select>
  ) : undefined;

  const lanePanels: Record<LanePanelId, ReactNode> = {
    terminal: (
      <OutputPanel
        follow={selectedExecution?.status === 'running' || selectedExecution?.status === 'starting'}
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
      <Composer project={project} jobs={jobs} planCandidates={planCandidates} />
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
        <QueuePanel project={project} tasks={tasks} candidates={planCandidates} />
      </details>
    ),
    secondary: (
      <div className="split">
        <details className="panel lane-details">
          <summary>
            <span>
              ⎇ Commits{git.data?.head.subject ? `: ${git.data.head.subject}` : ''}
            </span>
          </summary>
          {commits.error ? <div className="error small">{commits.error}</div> : null}
          {commits.data?.length ? (
            <table>
              <thead><tr><th>Commit</th><th>Subject</th></tr></thead>
              <tbody>
                {commits.data.map((line, index) => {
                  const split = line.indexOf(' ');
                  return (
                    <tr key={`${line}-${index}`}>
                      <td><code>{split > 0 ? line.slice(0, split) : '—'}</code></td>
                      <td>{split > 0 ? line.slice(split + 1) : line}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : <div className="empty">No commits.</div>}
        </details>
        <details className="panel lane-details">
          <summary>
            <span className="row">
              ✓ Verification
              {verification ? (
                <>
                  <span className={`badge ${statusTone(verification.status)}`}>{verification.status}</span>
                  <span className="muted small">{formatTime(verification.endedAt ?? verification.startedAt)}</span>
                </>
              ) : <span className="muted small">no run yet</span>}
            </span>
            <button
              disabled={action.busy}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                control('project.verification.run', { force: true });
              }}
            >
              Run now
            </button>
          </summary>
          {verification ? (
            <div className="stack">
              <div className="row">
                <Badge value={verification.status} />
                <span className="muted small">
                  {verification.trigger} · {formatTime(verification.endedAt ?? verification.startedAt)}
                </span>
              </div>
              {verification.summary?.suites.length ? (
                <table>
                  <thead><tr><th>Suite</th><th>Status</th><th>Passed</th><th>Failed</th><th>Skipped</th><th>Time</th></tr></thead>
                  <tbody>
                    {verification.summary.suites.map((suite) => (
                      <tr key={suite.name}>
                        <td>{suite.name}</td>
                        <td><Badge value={suite.status ?? (suite.failed > 0 ? 'failed' : 'passed')} /></td>
                        <td>{suite.passed}</td>
                        <td>{suite.failed}</td>
                        <td>{suite.skipped}</td>
                        <td>{Math.round(suite.durationMs / 1000)}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="muted small">{verification.summary?.note ?? 'No suites detected.'}</div>
              )}
            </div>
          ) : <div className="empty">No verification has run.</div>}
        </details>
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
          <span>{git.data ? `${git.data.branch ?? '(detached)'} · ${git.data.dirty ? `${git.data.dirtyFiles.length} dirty files` : 'clean'}` : '—'}</span>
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
        <div className="kv"><span>Repository</span><span>{project.repoPath}</span></div>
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
          {git.data?.head.shortSha ? (
            <span className="badge" title={git.data.head.subject ?? undefined}>
              {git.data.head.shortSha}
            </span>
          ) : null}
        </div>
        <div className="row lane-controls">
          {quickList.map((quick) => (
            <button
              key={quick.name}
              type="button"
              className="primary"
              disabled={action.busy || !quick.prompt}
              title={blocked
                ? 'Queues now; runs after you resolve the open intervention.'
                : `Run “${quick.name}” now — no mode picking, no resume steps.`}
              onClick={() => runQuickPrompt(quick)}
            >
              ▶ {quick.name}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={layoutMode}
            title="Customize panel layout on this device"
            onClick={() => setLayoutMode((value) => !value)}
          >
            ⛶ Layout
          </button>
          {['idle', 'finished'].includes(project.state) ? (
            <button disabled={action.busy} title="Start the lane (also resumes a paused or finished lane)" onClick={() => control('project.start')}>▷ Start</button>
          ) : null}
          {project.state === 'paused' ? (
            <button disabled={action.busy} title="Resume this lane" onClick={() => control('project.resume')}>▶ Resume</button>
          ) : (
            <button disabled={action.busy} title="Pause this lane (stops the current execution)" onClick={() => control('project.pause')}>⏸ Pause</button>
          )}
          {project.currentExecutionId ? (
            <button disabled={action.busy} title="Stop the current execution" onClick={() => control('project.stopExecution')}>
              ⏹ Stop
            </button>
          ) : null}
        </div>
        {blocked ? (
          <p className="muted small lane-blocked-note">
            Lane is blocked — quick prompts queue at the front and run once the intervention above is resolved.
          </p>
        ) : null}
      </header>
      {action.error ? <div className="error small">{action.error}</div> : null}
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
