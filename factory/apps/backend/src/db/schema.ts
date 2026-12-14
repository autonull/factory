import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
  AVAILABILITY, EVENT_LEVELS, EXEC_STATUSES, EXEC_TEMPLATES, INTERVENTION_STATUS,
  PROJECT_STATES, PROVIDER_HEALTH, PROVIDER_TYPES, TASK_KINDS, TASK_STATUSES,
  VERIFICATION_STATUS, VERIFICATION_TRIGGERS,
} from '@factory/shared';
import type {
  ExecutionMeta, ProjectConfig, ProjectMeta, TaskMeta, VerificationSummary,
} from '@factory/shared';

const now = sql`(unixepoch() * 1000)`;
const ts = (name: string) => integer(name, { mode: 'timestamp_ms' });
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: json<unknown>('value'),
  updatedAt: ts('updated_at').default(now),
});

export const providers = sqliteTable('providers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  connection: text('connection').notNull().default('default'),
  type: text('type', { enum: PROVIDER_TYPES }).notNull().default('api'),
  maxConcurrency: integer('max_concurrency').notNull().default(1),
  currentConcurrency: integer('current_concurrency').notNull().default(0),
  health: text('health', { enum: PROVIDER_HEALTH }).notNull().default('unknown'),
  meta: json<Record<string, unknown>>('meta').default({}),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  nameConn: uniqueIndex('providers_name_conn_idx').on(t.name, t.connection),
}));

export const models = sqliteTable('models', {
  id: text('id').primaryKey(),
  providerId: text('provider_id').notNull().references(() => providers.id, { onDelete: 'cascade' }),
  identifier: text('identifier').notNull(),
  displayName: text('display_name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  priority: integer('priority').notNull().default(100),
  availability: text('availability', { enum: AVAILABILITY })
    .notNull().default('unknown'),
  cooldownUntil: ts('cooldown_until'),
  meta: json<Record<string, unknown>>('meta').default({}),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  ident: uniqueIndex('models_ident_idx').on(t.providerId, t.identifier),
  enabledPriority: index('models_enabled_priority_idx').on(t.enabled, t.priority),
}));

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  repoPath: text('repo_path').notNull(),
  remoteUrl: text('remote_url'),
  defaultBranch: text('default_branch').notNull().default('main'),
  language: text('language'),
  packageManager: text('package_manager'),
  config: json<ProjectConfig>('config').notNull(),
  meta: json<ProjectMeta>('meta').notNull().default({}),
  state: text('state', { enum: PROJECT_STATES }).notNull().default('idle'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  currentTaskId: text('current_task_id'),
  currentExecutionId: text('current_execution_id'),
  currentVerificationRunId: text('current_verification_run_id'),
  lastError: text('last_error'),
  stateEnteredAt: ts('state_entered_at').default(now),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  repo: uniqueIndex('projects_repo_idx').on(t.repoPath),
  state: index('projects_state_idx').on(t.state),
}));

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: TASK_KINDS }).notNull().default('todo'),
  path: text('path').notNull(),
  maintenanceJobId: text('maintenance_job_id'),
  queuePosition: integer('queue_position').notNull().default(0),
  status: text('status', { enum: TASK_STATUSES }).notNull().default('pending'),
  continuationCount: integer('continuation_count').notNull().default(0),
  reviewCount: integer('review_count').notNull().default(0),
  failureCount: integer('failure_count').notNull().default(0),
  executionCount: integer('execution_count').notNull().default(0),
  currentExecutionId: text('current_execution_id'),
  meta: json<TaskMeta>('meta').notNull().default({}),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  queue: index('tasks_queue_idx').on(t.projectId, t.kind, t.status, t.queuePosition),
  status: index('tasks_status_idx').on(t.status),
}));

export const executions = sqliteTable('executions', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  modelId: text('model_id').notNull().references(() => models.id),
  providerId: text('provider_id').notNull().references(() => providers.id),
  agent: text('agent'),
  template: text('template', { enum: EXEC_TEMPLATES }).notNull(),
  reviewOfExecutionId: text('review_of_execution_id'),
  status: text('status', { enum: EXEC_STATUSES })
    .notNull().default('starting'),
  opencodeSessionId: text('opencode_session_id'),
  pid: integer('pid'),
  slotReleased: integer('slot_released', { mode: 'boolean' }).notNull().default(false),
  streamingEnabled: integer('streaming_enabled', { mode: 'boolean' }).notNull().default(true),
  baseSha: text('base_sha'),
  headSha: text('head_sha'),
  promptDigest: text('prompt_digest'),
  exitCode: integer('exit_code'),
  error: text('error'),
  outputRef: text('output_ref'),
  meta: json<ExecutionMeta>('meta').notNull().default({}),
  startedAt: ts('started_at').default(now),
  endedAt: ts('ended_at'),
  durationMs: integer('duration_ms'),
}, (t) => ({
  project: index('executions_project_idx').on(t.projectId),
  task: index('executions_task_idx').on(t.taskId),
  status: index('executions_status_idx').on(t.status),
}));

export const events = sqliteTable('events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  projectId: text('project_id'),
  executionId: text('execution_id'),
  type: text('type').notNull(),
  level: text('level', { enum: EVENT_LEVELS }).notNull().default('info'),
  payload: json<unknown>('payload'),
  ts: ts('ts').default(now),
}, (t) => ({
  project: index('events_project_idx').on(t.projectId, t.id),
  execution: index('events_execution_idx').on(t.executionId, t.id),
  type: index('events_type_idx').on(t.type, t.id),
}));

export const verificationRuns = sqliteTable('verification_runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id'),
  trigger: text('trigger', { enum: VERIFICATION_TRIGGERS }).notNull().default('gate'),
  baseSha: text('base_sha'),
  inputHash: text('input_hash').notNull(),
  status: text('status', { enum: VERIFICATION_STATUS })
    .notNull().default('running'),
  summary: json<VerificationSummary>('summary'),
  startedAt: ts('started_at').default(now),
  endedAt: ts('ended_at'),
  durationMs: integer('duration_ms'),
}, (t) => ({
  hash: index('verification_runs_hash_idx').on(t.projectId, t.inputHash, t.status),
}));

export const maintenanceJobs = sqliteTable('maintenance_jobs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  prompt: text('prompt').notNull(),
  schedule: text('schedule').notNull().default('on_idle'),
  cooldownMinutes: integer('cooldown_minutes').notNull().default(1440),
  maxExecutions: integer('max_executions'),
  executionCount: integer('execution_count').notNull().default(0),
  lastRunAt: ts('last_run_at'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  meta: json<Record<string, unknown>>('meta').default({}),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  project: index('maintenance_jobs_project_idx').on(t.projectId, t.enabled),
}));

export const interventions = sqliteTable('interventions', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id'),
  executionId: text('execution_id'),
  reason: text('reason').notNull(),
  status: text('status', { enum: INTERVENTION_STATUS }).notNull().default('open'),
  details: json<Record<string, unknown>>('details'),
  resolution: text('resolution'),
  createdAt: ts('created_at').default(now),
  resolvedAt: ts('resolved_at'),
}, (t) => ({
  open: index('interventions_open_idx').on(t.projectId, t.status, t.reason),
}));
