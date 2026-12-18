import type {
  Availability, DispatchKind, ExecStatus, ExecTemplate, GitPolicy, InterventionStatus, ProjectState,
  ProviderHealth, ProviderType, ReviewPolicy, TurnKind, TurnStatus, TurnFlavor,
  VerificationPolicy, VerificationStatus, VerificationTrigger,
} from './enums';

export interface ProjectConfig {
  todoDir: string;
  continuationPrompt?: string;
  reviewPrompt?: string;
  maintenancePrompt?: string;
  verificationPrompt?: string;
  reviewPolicy: ReviewPolicy;
  /** Continue-plan generator guardrail: max turns per run (`.8` S3). */
  maxTurnsPerRun: number;
  /** Continue-plan generator guardrail: max turns on one plan item. */
  maxTurnsPerItem: number;
  maxReviews: number;
  maxExecutionFailures: number;
  verificationPolicy: VerificationPolicy;
  verificationRequiredSuites: string[];
  gitPolicy: GitPolicy;
  requireCleanWorktree: boolean;
  streamingEnabled: boolean;
  executionTimeoutMs: number;
  verificationTimeoutMs: number;
  modelPreferences: string[];
  /** Default OpenCode agent (`opencode run --agent`) for every stage. */
  agent?: string;
  /** Per-stage agent overrides keyed by execution template. */
  stageAgents?: Partial<Record<ExecTemplate, string>>;
  env: Record<string, string>;
}

export interface TurnMeta {
  /** Per-run OpenCode agent pin (prompt line / turn.createPrompt). */
  agent?: string;
  commits?: string[];
  promptJobName?: string;
  promptOverride?: string;
  promptPreview?: string;
  commitWarning?: string;
  requireCommit?: boolean;
  lastProgress?: string;
  /** Agent-signalled plan progress (0–100) from the plan file's
   * `factory:progress` line, else the checked-box ratio; absent when
   * unknown. Stamped on each check so Overview can render it. */
  progress?: number;
  /** Optional agent feedback about the project (`factory:feedback`). */
  feedback?: string;
  review?: {
    outcome: 'pending' | 'approved' | 'changes_requested' | 'error';
    feedback?: string;
    cycle: number;
    executionId?: string;
  };
  verification?: {
    status: 'pending' | 'passed' | 'failed' | 'skipped' | 'error';
    runId?: string;
  };
  error?: { message: string; at: string };
  /** Requested session dispatch for this turn (`.8` §2.1); resolved
   * against the lane session at execution start. */
  dispatch?: DispatchKind;
  /** Turn flavor when the creator knows it (`.8` §2.5). */
  flavor?: TurnFlavor;
  /** Continue-plan generator counters (`.8` S3; `gates/` owns them). */
  generator?: {
    turnsThisRun: number;
    itemOrdinal?: number;
    turnsForItem: number;
  };
}

export interface ExecutionMeta {
  commits?: string[];
  /** Latest-step token usage normalized by the adapter (`.8` S1). */
  usage?: {
    input: number;
    output: number;
    reasoning: number;
    cacheRead: number;
    cacheWrite: number;
    cost?: number;
  };
  /** Latest-step occupancy: `usage.input + usage.cacheRead`. */
  contextTokens?: number;
  /** Resolved dispatch actually used for this execution (`.8` S2). */
  dispatch?: DispatchKind;
  /** Lane session id this execution continued/forked (when any). */
  requestedSessionId?: string;
  /** Previous execution in this lane's thread (turn link, `.8` §2.5). */
  continuesExecutionId?: string;
  /** Creator-pinned dispatch override (fork-for-review, `.8` S3);
   * wins over the task's requested dispatch at start resolution. */
  dispatchOverride?: DispatchKind;
  /** Resolved turn flavor stamped at start (`.8` §2.5). */
  flavor?: TurnFlavor;
}

export interface AgentInfo {
  id: string;
  name: string;
  description: string;
  mode: string;
}

export interface QuickPrompt {
  name: string;
  prompt: string;
  requireCommit: boolean;
  /** OpenCode agent the quick prompt runs as (e.g. read-only `plan`). */
  agent?: string;
}

/** Lane session thread state (`.8` §2.5 axis 1, S2): the current
 * branch pointer plus the latest gauge reading. Stored in
 * `projects.meta` — no migration, cleared with the project row. */
export interface LaneSession {
  /** Session id Continue dispatches against by default. */
  currentSessionId?: string;
  /** Branch identity of the current session (starts as its own id). */
  branchId?: string;
  lastModelIdentifier?: string;
  /** Latest-step occupancy of the current session (tokens). */
  contextTokens?: number;
  /** models.dev `limit.context` for `lastModelIdentifier`, captured
   * with the reading; absent = unknown limit, gauge is absolute. */
  contextLimit?: number;
  branches?: Array<{
    sessionId: string;
    parentSessionId?: string;
    modelIdentifier?: string;
    at: string;
  }>;
  /** Session orphaned by a repo-path move (§2.8.3) — surfaced for
   * re-pointing via adoption (S4 Session disclosure). */
  orphanedSessionId?: string;
  orphanedAt?: string;
  updatedAt?: string;
}

export interface ProjectMeta {
  detected?: Record<string, unknown>;
  session?: LaneSession;
}

export interface Suite {
  name: string;
  tool: string;
  type: 'test' | 'build' | 'lint' | 'typecheck';
  command: string;
  args: string[];
  filePatterns: string[];
  timeoutMs: number;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  repoPath: string;
  remoteUrl: string | null;
  defaultBranch: string;
  language: string | null;
  packageManager: string | null;
  config: ProjectConfig;
  meta: ProjectMeta;
  state: ProjectState;
  enabled: boolean;
  currentTurnId: string | null;
  currentExecutionId: string | null;
  currentVerificationRunId: string | null;
  lastError: string | null;
  stateEnteredAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Turn {
  id: string;
  projectId: string;
  kind: TurnKind;
  path: string;
  maintenanceJobId: string | null;
  queuePosition: number;
  status: TurnStatus;
  continuationCount: number;
  reviewCount: number;
  failureCount: number;
  executionCount: number;
  currentExecutionId: string | null;
  meta: TurnMeta;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Execution {
  id: string;
  projectId: string;
  turnId: string | null;
  modelId: string;
  providerId: string;
  /** OpenCode agent this execution ran as (null = OpenCode default). */
  agent: string | null;
  template: ExecTemplate;
  reviewOfExecutionId: string | null;
  status: ExecStatus;
  opencodeSessionId: string | null;
  pid: number | null;
  slotReleased: boolean;
  streamingEnabled: boolean;
  baseSha: string | null;
  headSha: string | null;
  promptDigest: string | null;
  exitCode: number | null;
  error: string | null;
  outputRef: string | null;
  meta: ExecutionMeta;
  startedAt: Date | null;
  endedAt: Date | null;
  durationMs: number | null;
}

export interface Provider {
  id: string;
  name: string;
  connection: string;
  type: ProviderType;
  maxConcurrency: number;
  currentConcurrency: number;
  health: ProviderHealth;
  meta: Record<string, unknown>;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Model {
  id: string;
  providerId: string;
  identifier: string;
  displayName: string;
  enabled: boolean;
  priority: number;
  availability: Availability;
  cooldownUntil: Date | null;
  meta: Record<string, unknown>;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface VerificationRun {
  id: string;
  projectId: string;
  turnId: string | null;
  trigger: VerificationTrigger;
  baseSha: string | null;
  inputHash: string;
  status: VerificationStatus;
  summary: VerificationSummary | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationMs: number | null;
}

export interface VerificationSummary {
  v: 1;
  suites: Array<{
    name: string;
    tool: string;
    type: Suite['type'];
    status?: 'passed' | 'failed' | 'skipped' | 'error';
    passed: number;
    failed: number;
    skipped: number;
    durationMs: number;
    note?: string;
  }>;
  note?: string;
}

export interface MaintenanceJob {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  prompt: string;
  schedule: string;
  cooldownMinutes: number;
  maxExecutions: number | null;
  executionCount: number;
  lastRunAt: Date | null;
  enabled: boolean;
  meta: Record<string, unknown>;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Intervention {
  id: string;
  projectId: string;
  turnId: string | null;
  executionId: string | null;
  reason: string;
  status: InterventionStatus;
  details: Record<string, unknown> | null;
  resolution: string | null;
  createdAt: Date | null;
  resolvedAt: Date | null;
}

export interface EventRecord {
  id: number;
  projectId: string | null;
  executionId: string | null;
  type: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  payload: unknown;
  ts: Date | null;
}

export interface BackupInfo {
  name: string;
  path: string;
  bytes: number;
  createdAt: number;
}

export interface Snapshot {
  seq: number;
  system: {
    running: boolean;
    paused: boolean;
    /** Global model-change-in-session option (`.8` §2.7, default true). */
    allowModelChangeInSession: boolean;
    preflight?: { ok: boolean; at: string; failed: string[] } | null;
  };
  projects: Project[];
  turnsByProject: Record<string, Turn[]>;
  executions: Execution[];
  latestVerificationByProject: Record<string, VerificationRun>;
  models: Model[];
  providers: Provider[];
  interventions: Intervention[];
  maintenanceJobs: MaintenanceJob[];
}

