export const PROJECT_STATES = [
  'idle', 'selecting', 'preparing', 'executing', 'checking', 'reviewing',
  'verifying', 'committing', 'advancing', 'blocked', 'paused', 'finished', 'error',
] as const;
export type ProjectState = (typeof PROJECT_STATES)[number];

export const TASK_STATUSES = [
  'pending', 'active', 'checking', 'reviewing', 'verifying',
  'completed', 'blocked', 'paused', 'skipped', 'failed',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_KINDS = ['todo', 'maintenance'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const EXEC_STATUSES = ['starting', 'running', 'completed', 'failed', 'stopped', 'crashed'] as const;
export type ExecStatus = (typeof EXEC_STATUSES)[number];

export const EXEC_TEMPLATES = ['continue', 'review', 'maintenance'] as const;
export type ExecTemplate = (typeof EXEC_TEMPLATES)[number];

export const AVAILABILITY = ['unknown', 'available', 'degraded', 'unavailable', 'cooldown'] as const;
export type Availability = (typeof AVAILABILITY)[number];

export const PROVIDER_HEALTH = ['unknown', 'healthy', 'degraded', 'down'] as const;
export type ProviderHealth = (typeof PROVIDER_HEALTH)[number];

export const VERIFICATION_STATUS = ['running', 'passed', 'failed', 'partial', 'skipped', 'error'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUS)[number];

export const INTERVENTION_STATUS = ['open', 'resolved', 'dismissed'] as const;
export type InterventionStatus = (typeof INTERVENTION_STATUS)[number];

export const INTERVENTION_DECISIONS = ['resolved', 'dismissed'] as const;
export type InterventionDecision = (typeof INTERVENTION_DECISIONS)[number];

export const VERIFICATION_TRIGGERS = ['initial', 'gate', 'manual'] as const;
export type VerificationTrigger = (typeof VERIFICATION_TRIGGERS)[number];

export const PROVIDER_TYPES = ['api', 'local', 'openrouter', 'custom'] as const;
export type ProviderType = (typeof PROVIDER_TYPES)[number];

export const REVIEW_POLICIES = ['disabled', 'always'] as const;
export type ReviewPolicy = (typeof REVIEW_POLICIES)[number];

export const VERIFICATION_POLICIES = ['required', 'advisory', 'none'] as const;
export type VerificationPolicy = (typeof VERIFICATION_POLICIES)[number];

export const GIT_POLICIES = ['opencode_managed', 'factory_managed', 'human_approval'] as const;
export type GitPolicy = (typeof GIT_POLICIES)[number];

export const ACTIVE_EXEC_STATUSES: readonly ExecStatus[] = ['starting', 'running'];

/** Task statuses with an execution in flight (not pending/terminal).
 * Mutable-typed (not `readonly`) so drizzle `inArray` accepts the list. */
export const ACTIVE_TASK_STATUSES: TaskStatus[] = ['active', 'checking', 'reviewing', 'verifying'];

/** Task statuses that never run again (snapshot shows only a capped tail). */
export const TERMINAL_TASK_STATUSES: TaskStatus[] = ['completed', 'skipped', 'failed'];

/** Execution statuses after which the row is immutable history. */
export const TERMINAL_EXEC_STATUSES: readonly ExecStatus[] = ['completed', 'failed', 'crashed', 'stopped'];

/** Model availabilities excluded from selection until they recover. */
export const BLOCKED_AVAILABILITY: readonly Availability[] = ['cooldown', 'unavailable'];

export const EVENT_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type EventLevel = (typeof EVENT_LEVELS)[number];

export const PROJECT_TOPICS = [
  'projects', 'executions', 'verification', 'models', 'interventions', 'system',
] as const;
export type Topic = (typeof PROJECT_TOPICS)[number];

export const PROMPT_VARIABLES = [
  'project.name', 'project.repoPath', 'project.maxContinuations',
  'task.path', 'task.plan', 'task.kind', 'task.content',
  'task.continuationCount', 'task.lastProgress', 'task.commits',
  'task.feedback', 'git.branch', 'git.status', 'git.recent',
  'maintenance.name', 'maintenance.description', 'maintenance.prompt',
] as const;
