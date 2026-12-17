export const PROJECT_STATES = [
  'idle', 'selecting', 'preparing', 'executing', 'checking', 'reviewing',
  'verifying', 'committing', 'advancing', 'blocked', 'paused', 'finished', 'error',
] as const;
export type ProjectState = (typeof PROJECT_STATES)[number];

export const TURN_STATUSES = [
  'pending', 'active', 'checking', 'reviewing', 'verifying',
  'completed', 'blocked', 'paused', 'skipped', 'failed',
] as const;
export type TurnStatus = (typeof TURN_STATUSES)[number];

export const TURN_KINDS = ['todo', 'maintenance', 'handoff', 'review', 'verification'] as const;
export type TurnKind = (typeof TURN_KINDS)[number];

export const EXEC_STATUSES = ['starting', 'running', 'completed', 'failed', 'stopped', 'crashed'] as const;
export type ExecStatus = (typeof EXEC_STATUSES)[number];

export const EXEC_TEMPLATES = ['continue', 'review', 'maintenance', 'verification', 'synthetic'] as const;
export type ExecTemplate = (typeof EXEC_TEMPLATES)[number];

/** Per-turn session dispatch (`.8` §2.1): continue the lane thread,
 * start fresh, or fork it. Requested per prompt; the resolved value
 * recorded on the execution may differ (no session yet, model-change
 * rule §2.7) — `sessions/` owns resolution. */
export const DISPATCH_KINDS = ['continue', 'fresh', 'fork'] as const;
export type DispatchKind = (typeof DISPATCH_KINDS)[number];

/** Turn flavors (`.8` §2.5): same lifecycle, different template +
 * gate profile + dispatch defaults. Stored on the task when the
 * creator knows it (quick prompts = `summarize`); the rest derive. */
export const TURN_FLAVORS = ['directive', 'continue-plan', 'review', 'summarize', 'wrap-up', 'feedback'] as const;
export type TurnFlavor = (typeof TURN_FLAVORS)[number];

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

/** Commit strategy. `trunk` works directly on the checked-out branch:
 * the agent commits, and the factory auto-commits leftovers (no branch
 * creation). The rest keep their existing ownership rules. */
export const GIT_POLICIES = ['trunk', 'opencode_managed', 'factory_managed', 'human_approval'] as const;
export type GitPolicy = (typeof GIT_POLICIES)[number];

export const ACTIVE_EXEC_STATUSES: readonly ExecStatus[] = ['starting', 'running'];

/** Turn statuses with an execution in flight (not pending/terminal).
 * Mutable-typed (not `readonly`) so drizzle `inArray` accepts the list. */
export const ACTIVE_TURN_STATUSES: TurnStatus[] = ['active', 'checking', 'reviewing', 'verifying'];

/** Turn statuses that never run again (snapshot shows only a capped tail). */
export const TERMINAL_TURN_STATUSES: TurnStatus[] = ['completed', 'skipped', 'failed'];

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
  'project.name', 'project.repoPath', 'project.maxTurnsPerRun', 'project.maxTurnsPerItem',
  'task.path', 'task.plan', 'task.planSequence', 'task.kind', 'task.content',
  'task.continuationCount', 'task.turnsThisRun', 'task.lastProgress', 'task.commits',
  'task.feedback', 'git.branch', 'git.status', 'git.recent', 'git.since',
  'session.id', 'work.next', 'work.remaining', 'work.nextFile',
  'maintenance.name', 'maintenance.description', 'maintenance.prompt',
] as const;
