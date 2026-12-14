import type {
  Availability, ExecStatus, ExecTemplate, ProjectState, ProviderHealth, ProviderType,
  TaskKind, TaskStatus, VerificationStatus,
} from './enums';

export interface ProjectConfig {
  todoDir: string;
  continuationPrompt?: string;
  reviewPrompt?: string;
  maintenancePrompt?: string;
  reviewPolicy: 'disabled' | 'always';
  maxContinuations: number;
  maxReviews: number;
  maxExecutionFailures: number;
  verificationPolicy: 'required' | 'advisory' | 'none';
  verificationRequiredSuites: string[];
  gitPolicy: 'opencode_managed' | 'factory_managed' | 'human_approval';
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

export interface TaskMeta {
  /** Per-run OpenCode agent pin (Composer / task.createPrompt). */
  agent?: string;
  commits?: string[];
  promptJobName?: string;
  promptOverride?: string;
  promptPreview?: string;
  commitWarning?: string;
  requireCommit?: boolean;
  lastProgress?: string;
  reviewRequested?: boolean;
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
}

export interface ExecutionMeta {
  commits?: string[];
  failoverFrom?: string;
  summary?: string;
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

export interface ProjectMeta {
  detected?: Record<string, unknown>;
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
  currentTaskId: string | null;
  currentExecutionId: string | null;
  currentVerificationRunId: string | null;
  lastError: string | null;
  stateEnteredAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Task {
  id: string;
  projectId: string;
  kind: TaskKind;
  path: string;
  maintenanceJobId: string | null;
  queuePosition: number;
  status: TaskStatus;
  continuationCount: number;
  reviewCount: number;
  failureCount: number;
  executionCount: number;
  currentExecutionId: string | null;
  meta: TaskMeta;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface Execution {
  id: string;
  projectId: string;
  taskId: string | null;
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
  taskId: string | null;
  trigger: 'initial' | 'gate' | 'manual';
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
  taskId: string | null;
  executionId: string | null;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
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
    preflight?: { ok: boolean; at: string; failed: string[] } | null;
  };
  projects: Project[];
  tasksByProject: Record<string, Task[]>;
  executions: Execution[];
  latestVerificationByProject: Record<string, VerificationRun>;
  models: Model[];
  providers: Provider[];
  interventions: Intervention[];
  maintenanceJobs: MaintenanceJob[];
}

export interface CompletionResult {
  complete: boolean;
  signal: 'marker' | 'checkbox' | 'none';
  summary: string;
}
