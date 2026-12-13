# Software Factory — Detailed Implementation Plan (v2)

**Version:** 2.0 — critical path / MVP, revised for functional completion\
**Derived from:** `TODO.factory.md` (specification v1.0)\
**Repo constraints:** Node v26, npm, existing `dashboard/` (3D portfolio viz) and `web/` (static site)\
**Status:** Development blueprint

---

## 0. Revision Summary — What Changed in v2 and Why

The v1 plan was directionally correct but contained structural defects that would block functional completion. v2 fixes them and tightens coherence.

| Area | v1 Problem | v2 Decision |
|------|-----------|-------------|
| Package manager | v1 assumed pnpm; repo uses npm | **npm workspaces** under `factory/`; root scripts extended, nothing existing broken |
| OpenCode integration | SDK-first with unvalidated SDK assumptions | **CLI adapter is the MVP path** (`opencode run`). HTTP (`opencode serve`) is an opt-in adapter behind the same interface |
| Session continuation | Treated as required | **Fresh session per execution by default** (spec §6.4 allows it); context is rebuilt externally. Session reuse is an optimization |
| Task selection | Selected task ID was discarded, leaving `PREPARING` with no target | **Persist `currentTaskId` at selection**; every handler reads it from the DB |
| Execution completion | Fire-and-forget async; project state never advanced | **Internal typed EventBus + ExecutionMonitor**; completion emits `execution.finished`, worker reconciles |
| Model concurrency | Slot reserved but never released | **Release on every terminal path** + startup reconciliation from active executions |
| Verification / review | Ran inline, blocking the scheduler | **Asynchronous runs with polling/events**; project stays in `VERIFYING`/`REVIEWING` |
| Prompt rendering | Naive regex with broken `{{#each}}` | **Handlebars** (compiled + cached); default templates shipped in code |
| Completion detection | Undefined threshold; risk of false completion | **Explicit marker primary**, checkbox heuristic secondary, hard loop caps → `BLOCKED` |
| Timestamps | Ambiguous seconds/ms | **`timestamp_ms`** everywhere (`unixepoch()*1000`) |
| Schema | Listed entities but omitted many used later | **Complete schema + shared Zod enums** defined up front, implemented progressively |
| Dashboard real-time | WS events without ordering/reconciliation | **Snapshot (REST) + sequenced WS deltas**; gap detection forces resync |
| Legacy dashboard | "Absorb" was vague | **Retire `dashboard/` operational role**; new React dashboard owns `npm start`. Domain mismatch documented. `web/` untouched |
| Signals | No handling of the ~6-min process watchdog | **SIGTERM/SIGINT handlers** mark executions crashed, release slots, recover on restart |

**Guiding rule:** each phase leaves `npm start` (factory mode) runnable and testable. Failover, verification intelligence, and the persistent state machine are **not** deferred past Phase 6.

---

## 1. Architecture & Dependency Decisions

### 1.1 Reconsidered dependency choices

| Concern | Choice | Rationale |
|---------|--------|-----------|
| Package manager | **npm workspaces** | Repo already npm; avoids migration friction; workspaces isolate backend/dashboard deps |
| Runtime | Node ≥ 22 (repo: 26) | Native fetch, AbortController, stable child_process |
| Build/run | `tsx` for dev, `tsc` + `node` for prod | Predictable; avoids experimental TS stripping in prod |
| Backend | **Fastify 5** + `@fastify/websocket`, `@fastify/static`, `@fastify/cors` | Mature plugins, schema-based validation, pino built in |
| Validation | **Zod 3** | Single source for env, API bodies, shared enums |
| DB | **SQLite (WAL)** + `better-sqlite3` + **Drizzle ORM** | Synchronous driver is fine for tiny queries; Drizzle gives typed schema + migrations |
| IDs | **`ulid`** (monotonic) | Sortable, stable, fits text PKs |
| Prompt templates | **Handlebars** (precompiled + cached) | Solves `{{#if}}`/`{{#each}}`; established, no custom parser bugs |
| Process control | `node:child_process` `spawn` with process-group kill | Correct timeout/tree-kill; no shell-injection |
| OpenCode | **CLI adapter primary**; HTTP adapter optional | CLI is guaranteed; HTTP adds server lifecycle. Both behind `IOpenCodeAdapter` |
| Git | Git CLI via `spawn` | No library dependency; full fidelity for status/worktree/log |
| Frontend | React 18 + Vite 6 + Tailwind 3 + TanStack Query 5 + Zustand 5 | Established, small, cohesive |
| Glob matching | `picomatch` | Suite file-pattern matching for cache invalidation |
| Charts | Plain SVG / tiny components | Avoid heavy chart deps for MVP |
| Tests | **Vitest** | Fast, TS-native |
| Logging | Fastify/pino + redaction hooks | Structured logs; secrets redacted |

### 1.2 System shape

```
                         ┌────────────────────────────────────┐
                         │        React Dashboard             │
                         │  REST snapshot + WS deltas         │
                         └───────────────┬────────────────────┘
                                         │ /api/*, /ws
                         ┌───────────────▼────────────────────┐
                         │           Fastify 5                │
                         │  routes ── EventBus ── WS broadcast│
                         └───┬───────────┬───────────┬────────┘
                             │           │           │
              ┌──────────────▼──┐  ┌─────▼─────┐  ┌──▼────────────┐
              │ Reconciler      │  │ Execution │  │ Verification  │
              │ (state machine) │  │ Service   │  │ Service       │
              └───────┬─────────┘  └─────┬─────┘  └──┬────────────┘
                      │                  │             │
              ┌───────▼─────────┐  ┌─────▼─────┐  ┌──▼────────────┐
              │ Model Selector  │  │ Adapter   │  │ Tool Detector │
              │ (concurrency)   │  │ CLI/HTTP  │  │ + Runner      │
              └───────┬─────────┘  └─────┬─────┘  └──┬────────────┘
                      │                  │             │
                      └──────────┬───────┴─────────────┘
                                 │
                         ┌───────▼────────┐
                         │ SQLite (WAL)   │
                         │ Drizzle schema │
                         └────────────────┘
```

Single process, modular monolith. All cross-module coordination goes through the **EventBus**; the DB is authoritative. No microservices, no brokers, no premature distribution.

### 1.3 Repository layout

```
factory/
├── package.json                    # npm workspaces: apps/*, packages/*
├── package-lock.json
├── tsconfig.base.json
├── drizzle.config.ts
├── .env.example
├── apps/
│   ├── backend/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── drizzle/                # generated migrations
│   │   └── src/
│   │       ├── main.ts             # bootstrap: migrate → recover → start
│   │       ├── config.ts           # Zod env
│   │       ├── db/{client,schema,migrate,seed}.ts
│   │       ├── events/bus.ts       # typed EventEmitter
│   │       ├── orchestration/
│   │       │   ├── reconciler.ts   # worker loop + state handlers
│   │       │   ├── transitions.ts  # valid transition table + recorder
│   │       │   └── completion.ts   # completion detector
│   │       ├── executions/
│   │       │   ├── service.ts      # start/stop, event fan-out
│   │       │   ├── monitor.ts      # adapter → DB/EventBus
│   │       │   └── adapter/{types,cli,http,factory}.ts
│   │       ├── models/{selector,classify,routes}.ts
│   │       ├── verification/{detector,runner,cache,summary,routes}.ts
│   │       ├── git/{ops,commits,worktrees}.ts
│   │       ├── review/{service,routes}.ts
│   │       ├── maintenance/{scheduler,routes}.ts
│   │       ├── interventions/{service,routes}.ts
│   │       ├── prompts/{builder,templates}.ts
│   │       ├── projects/{inspect,routes}.ts
│   │       ├── tasks/{routes}.ts
│   │       ├── system/{recovery,routes,signals}.ts
│   │       ├── ws/{handler,broadcast}.ts
│   │       └── util/{ids,spawn,redact,files}.ts
│   └── dashboard/
│       ├── package.json
│       ├── vite.config.ts
│       ├── tailwind.config.ts
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── App.tsx
│           ├── styles.css
│           ├── api/{client,queries,events}.ts
│           ├── store/{snapshot,liveOutput,ui}.ts
│           ├── hooks/{useSnapshot,useLiveOutput,useReconnect}.ts
│           ├── components/{...}
│           └── pages/{Overview,Projects,Project,Executions,Models,Verification,Interventions,Settings}.tsx
├── packages/
│   └── shared/
│       ├── package.json
│       └── src/{enums,types,api}.ts # Zod schemas + inferred types
└── scripts/
    ├── probe-opencode.ts            # Phase 0 validation
    └── import-legacy.ts             # optional data import
```

Root `package.json` additions (existing scripts untouched):

```jsonc
{
  "scripts": {
    "factory": "npm --prefix factory/apps/backend run start",
    "factory:dev": "npm --prefix factory/apps/backend run dev",
    "factory:dashboard": "npm --prefix factory/apps/dashboard run dev",
    "factory:build": "npm --prefix factory/apps/dashboard run build && npm --prefix factory/apps/backend run build",
    "factory:test": "npm --prefix factory run test"
  }
}
```

---

## 2. Data Model (complete)

### 2.1 Shared enums and types (`packages/shared/src/enums.ts`)

```ts
export const PROJECT_STATES = [
  'idle','selecting','preparing','executing','checking','reviewing',
  'verifying','committing','advancing','blocked','paused','finished','error',
] as const;
export type ProjectState = typeof PROJECT_STATES[number];

export const TASK_STATUSES = [
  'pending','active','checking','reviewing','verifying',
  'completed','blocked','paused','skipped','failed',
] as const;
export type TaskStatus = typeof TASK_STATUSES[number];

export const TASK_KINDS = ['todo','maintenance'] as const;
export const EXEC_STATUSES = ['starting','running','completed','failed','stopped','crashed'] as const;
export const EXEC_TEMPLATES = ['continue','review','maintenance'] as const;
export const AVAILABILITY = ['unknown','available','degraded','unavailable','cooldown'] as const;
export const PROVIDER_HEALTH = ['unknown','healthy','degraded','down'] as const;
export const VERIFICATION_STATUS = ['running','passed','failed','partial','skipped','error'] as const;
export const INTERVENTION_STATUS = ['open','resolved','dismissed'] as const;
export const GIT_POLICIES = ['opencode_managed','factory_managed','human_approval'] as const;
export const REVIEW_POLICIES = ['disabled','always','selected','labeled','on_request'] as const;
export const VERIFICATION_POLICIES = ['required','advisory','none'] as const;
```

```ts
// packages/shared/src/types.ts
import { z } from 'zod';

export const projectConfigSchema = z.object({
  todoDir: z.string().default('.'),
  queueOrder: z.enum(['alphabetical','manual']).default('alphabetical'),
  promptTemplateId: z.string().optional(),
  reviewPolicy: z.enum(['disabled','always','selected','labeled','on_request']).default('disabled'),
  reviewPromptId: z.string().optional(),
  modelPreferences: z.array(z.string()).default([]),
  maxContinuations: z.number().int().min(1).max(50).default(6),
  maxReviews: z.number().int().min(0).max(20).default(2),
  maxExecutionFailures: z.number().int().min(1).max(20).default(3),
  verificationPolicy: z.enum(['required','advisory','none']).default('advisory'),
  verificationRequiredSuites: z.array(z.string()).default([]),
  gitPolicy: z.enum(['opencode_managed','factory_managed','human_approval']).default('opencode_managed'),
  streamingEnabled: z.boolean().default(true),
  executionTimeoutMs: z.number().int().min(60_000).default(1_800_000),
  verificationTimeoutMs: z.number().int().min(30_000).default(600_000),
  env: z.record(z.string()).default({}),
});
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

export const wsEnvelopeSchema = z.object({
  id: z.string(),
  seq: z.number().int(),
  type: z.string(),
  ts: z.number().int(),
  projectId: z.string().nullable().optional(),
  entityId: z.string().nullable().optional(),
  payload: z.unknown(),
});
export type WsEnvelope = z.infer<typeof wsEnvelopeSchema>;
```

### 2.2 Drizzle schema (`apps/backend/src/db/schema.ts`)

All timestamps use **`timestamp_ms`**. All booleans use integer mode. All enums use Drizzle `text({ enum })`.

> **Naming rule:** import the schema as a namespace (`import * as t from './schema'`) so table names never collide with module names (`projects`, `tasks`, `executions`). Snippets in this plan use short names for readability; production code uses `t.projects`, `t.tasks`, `t.executions`, etc.

```ts
import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import type { ProjectConfig } from '@factory/shared';

const now = sql`(unixepoch() * 1000)`;
const ts = (name: string) => integer(name, { mode: 'timestamp_ms' });

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }),
  updatedAt: ts('updated_at').default(now),
});

export const providers = sqliteTable('providers', {
  id: text('id').primaryKey(),                        // ULID
  name: text('name').notNull(),                        // 'anthropic', 'openrouter', ...
  connection: text('connection').notNull().default('default'),
  type: text('type', { enum: ['api','local','openrouter','custom'] }).notNull().default('api'),
  config: text('config', { mode: 'json' }).$type<Record<string, unknown>>().default({}),
  maxConcurrency: integer('max_concurrency').notNull().default(1),
  currentConcurrency: integer('current_concurrency').notNull().default(0),
  health: text('health', { enum: ['unknown','healthy','degraded','down'] }).notNull().default('unknown'),
  lastHealthCheck: ts('last_health_check'),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({ nameConn: uniqueIndex('providers_name_conn_idx').on(t.name, t.connection) }));

export const models = sqliteTable('models', {
  id: text('id').primaryKey(),
  providerId: text('provider_id').notNull().references(() => providers.id, { onDelete: 'cascade' }),
  identifier: text('identifier').notNull(),             // 'anthropic/claude-sonnet-4'
  displayName: text('display_name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  priority: integer('priority').notNull().default(100), // lower first
  availability: text('availability', { enum: ['unknown','available','degraded','unavailable','cooldown'] })
    .notNull().default('unknown'),
  contextWindow: integer('context_window'),
  pricing: text('pricing', { mode: 'json' }),
  notes: text('notes'),
  lastSuccessAt: ts('last_success_at'),
  lastFailureAt: ts('last_failure_at'),
  cooldownUntil: ts('cooldown_until'),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  providerIdx: index('models_provider_idx').on(t.providerId),
  enabledPriorityIdx: index('models_enabled_priority_idx').on(t.enabled, t.priority),
  identIdx: uniqueIndex('models_identifier_idx').on(t.providerId, t.identifier),
}));

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  repoPath: text('repo_path').notNull(),
  remoteUrl: text('remote_url'),
  defaultBranch: text('default_branch').notNull().default('main'),
  language: text('language'),                          // 'typescript'|'python'|'mixed'|null
  packageManager: text('package_manager'),
  config: text('config', { mode: 'json' }).$type<ProjectConfig>().notNull(),
  state: text('state', { enum: [
    'idle','selecting','preparing','executing','checking','reviewing',
    'verifying','committing','advancing','blocked','paused','finished','error',
  ]}).notNull().default('idle'),
  currentTaskId: text('current_task_id'),
  currentExecutionId: text('current_execution_id'),
  currentVerificationRunId: text('current_verification_run_id'),
  lastError: text('last_error'),
  stateEnteredAt: ts('state_entered_at').default(now),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  stateIdx: index('projects_state_idx').on(t.state),
  repoIdx: uniqueIndex('projects_repo_idx').on(t.repoPath),
}));

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  todoPath: text('todo_path').notNull(),               // relative to repo root
  kind: text('kind', { enum: ['todo','maintenance'] }).notNull().default('todo'),
  maintenanceJobId: text('maintenance_job_id'),
  queuePosition: integer('queue_position').notNull().default(0),
  status: text('status', { enum: [
    'pending','active','checking','reviewing','verifying',
    'completed','blocked','paused','skipped','failed',
  ]}).notNull().default('pending'),
  continuationCount: integer('continuation_count').notNull().default(0),
  reviewCount: integer('review_count').notNull().default(0),
  failureCount: integer('failure_count').notNull().default(0),
  executionCount: integer('execution_count').notNull().default(0),
  currentExecutionId: text('current_execution_id'),
  verificationRunId: text('verification_run_id'),
  associatedCommits: text('associated_commits', { mode: 'json' }).$type<string[]>().default([]),
  reviewStatus: text('review_status', { enum: ['none','pending','approved','changes_requested'] })
    .notNull().default('none'),
  reviewRequested: integer('review_requested', { mode: 'boolean' }).notNull().default(false),
  verificationStatus: text('verification_status', { enum: ['unknown','pending','passed','failed','stale'] })
    .notNull().default('unknown'),
  errorInfo: text('error_info', { mode: 'json' }).$type<Record<string, unknown> | null>(),
  lastProgress: text('last_progress'),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({
  projectQueueIdx: index('tasks_project_queue_idx').on(t.projectId, t.kind, t.status, t.queuePosition),
  statusIdx: index('tasks_status_idx').on(t.status),
  maintIdx: index('tasks_maint_idx').on(t.maintenanceJobId),
}));

export const executions = sqliteTable('executions', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  modelId: text('model_id').notNull().references(() => models.id),
  providerId: text('provider_id').notNull().references(() => providers.id),
  template: text('template', { enum: ['continue','review','maintenance'] }).notNull(),
  reviewOfExecutionId: text('review_of_execution_id'),
  status: text('status', { enum: ['starting','running','completed','failed','stopped','crashed'] })
    .notNull().default('starting'),
  opencodeSessionId: text('opencode_session_id'),
  pid: integer('pid'),
  slotReleased: integer('slot_released', { mode: 'boolean' }).notNull().default(false),
  streamingEnabled: integer('streaming_enabled', { mode: 'boolean' }).notNull().default(true),
  baseSha: text('base_sha'),                            // HEAD before
  headSha: text('head_sha'),                            // HEAD after
  promptDigest: text('prompt_digest'),                  // sha256 of rendered prompt
  exitCode: integer('exit_code'),
  error: text('error'),
  outputRef: text('output_ref'),                        // log file path
  startedAt: ts('started_at').default(now),
  endedAt: ts('ended_at'),
  durationMs: integer('duration_ms'),
}, (t) => ({
  projectIdx: index('executions_project_idx').on(t.projectId),
  taskIdx: index('executions_task_idx').on(t.taskId),
  statusIdx: index('executions_status_idx').on(t.status),
}));

// Structured events + log chunks (`kind` distinguishes them)
export const executionEvents = sqliteTable('execution_events', {
  id: text('id').primaryKey(),
  executionId: text('execution_id').notNull().references(() => executions.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  kind: text('kind', { enum: ['log','stdout','stderr','tool','event','state'] }).notNull(),
  level: text('level', { enum: ['debug','info','warn','error'] }).notNull().default('info'),
  payload: text('payload', { mode: 'json' }),
  ts: ts('ts').default(now),
}, (t) => ({
  execSeqIdx: uniqueIndex('execution_events_exec_seq_idx').on(t.executionId, t.seq),
}));

export const verificationRuns = sqliteTable('verification_runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  trigger: text('trigger', { enum: ['initial','gate','manual'] }).notNull().default('gate'),
  baseSha: text('base_sha'),
  worktreeHash: text('worktree_hash'),
  status: text('status', { enum: ['running','passed','failed','partial','skipped','error'] }).notNull().default('running'),
  summary: text('summary', { mode: 'json' }),
  startedAt: ts('started_at').default(now),
  endedAt: ts('ended_at'),
  durationMs: integer('duration_ms'),
}, (t) => ({ projectIdx: index('verification_runs_project_idx').on(t.projectId) }));

export const verificationResults = sqliteTable('verification_results', {
  id: text('id').primaryKey(),
  runId: text('run_id').notNull().references(() => verificationRuns.id, { onDelete: 'cascade' }),
  suiteName: text('suite_name').notNull(),
  tool: text('tool').notNull(),                         // vitest|jest|playwright|pytest|tsc|eslint|ruff|mypy|...
  type: text('type', { enum: ['test','build','lint','typecheck'] }).notNull(),
  passed: integer('passed').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  skipped: integer('skipped').notNull().default(0),
  durationMs: integer('duration_ms'),
  output: text('output'),                               // truncated tail
  errors: text('errors', { mode: 'json' }).$type<string[]>().default([]),
  filePatterns: text('file_patterns', { mode: 'json' }).$type<string[]>().default([]),
  inputHash: text('input_hash'),
}, (t) => ({ runIdx: index('verification_results_run_idx').on(t.runId) }));

export const verificationCache = sqliteTable('verification_cache', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  suiteName: text('suite_name').notNull(),
  tool: text('tool').notNull(),
  inputHash: text('input_hash').notNull(),
  resultId: text('result_id').notNull().references(() => verificationResults.id, { onDelete: 'cascade' }),
  createdAt: ts('created_at').default(now),
}, (t) => ({
  key: uniqueIndex('verification_cache_key_idx').on(t.projectId, t.suiteName, t.tool, t.inputHash),
}));

export const commits = sqliteTable('commits', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  sha: text('sha').notNull(),
  message: text('message'),
  author: text('author'),
  committedAt: ts('committed_at'),
  taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  executionId: text('execution_id').references(() => executions.id, { onDelete: 'set null' }),
  filesChanged: text('files_changed', { mode: 'json' }).$type<string[]>().default([]),
}, (t) => ({
  projectSha: uniqueIndex('commits_project_sha_idx').on(t.projectId, t.sha),
  taskIdx: index('commits_task_idx').on(t.taskId),
}));

export const reviews = sqliteTable('reviews', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  executionId: text('execution_id').references(() => executions.id, { onDelete: 'set null' }),
  reviewExecutionId: text('review_execution_id').references(() => executions.id, { onDelete: 'set null' }),
  cycle: integer('cycle').notNull().default(1),
  outcome: text('outcome', { enum: ['pending','approved','changes_requested','error'] }).notNull().default('pending'),
  feedback: text('feedback'),
  createdAt: ts('created_at').default(now),
  resolvedAt: ts('resolved_at'),
}, (t) => ({ taskIdx: index('reviews_task_idx').on(t.taskId) }));

export const projectKnowledge = sqliteTable('project_knowledge', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  category: text('category', { enum: ['architecture','convention','decision','issue','discovery','instruction'] })
    .notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  sourceExecutionId: text('source_execution_id').references(() => executions.id, { onDelete: 'set null' }),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({ projectIdx: index('project_knowledge_project_idx').on(t.projectId, t.category) }));

export const maintenanceJobs = sqliteTable('maintenance_jobs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  promptTemplateId: text('prompt_template_id'),
  promptBody: text('prompt_body').notNull(),
  schedule: text('schedule').notNull().default('on_idle'),   // 'on_idle' | cron
  cooldownMinutes: integer('cooldown_minutes').notNull().default(1440),
  maxExecutions: integer('max_executions'),
  executionCount: integer('execution_count').notNull().default(0),
  lastRunAt: ts('last_run_at'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({ projectIdx: index('maintenance_jobs_project_idx').on(t.projectId, t.enabled) }));

export const interventions = sqliteTable('interventions', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  executionId: text('execution_id').references(() => executions.id, { onDelete: 'set null' }),
  reason: text('reason').notNull(),
  details: text('details', { mode: 'json' }),
  status: text('status', { enum: ['open','resolved','dismissed'] }).notNull().default('open'),
  resolution: text('resolution'),
  createdAt: ts('created_at').default(now),
  resolvedAt: ts('resolved_at'),
}, (t) => ({ projectStatusIdx: index('interventions_project_status_idx').on(t.projectId, t.status) }));

export const prompts = sqliteTable('prompts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  template: text('template').notNull(),
  kind: text('kind', { enum: ['continue','review','maintenance','custom'] }).notNull().default('custom'),
  createdAt: ts('created_at').default(now),
  updatedAt: ts('updated_at').default(now),
}, (t) => ({ nameIdx: uniqueIndex('prompts_name_idx').on(t.name) }));

export const auditEvents = sqliteTable('audit_events', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),                        // 'state.transition','execution.start', ...
  projectId: text('project_id'),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  actor: text('actor').notNull().default('system'),    // 'system'|'human'
  data: text('data', { mode: 'json' }),
  ts: ts('ts').default(now),
}, (t) => ({
  projectIdx: index('audit_project_idx').on(t.projectId),
  kindIdx: index('audit_kind_idx').on(t.kind),
}));
```

**Deviation notes (documented, not silent):**
- `repositories` is folded into `projects` (repo fields inline) — one repo per project in v1.
- `queues` is folded into `tasks.queuePosition` — one ordered queue per project.
- `execution_logs` is folded into `execution_events` (`kind` distinguishes log lines from structured events) plus `executions.outputRef` for the full raw log file.
- `provider_health` history is folded into `providers` live fields + `audit_events`; a dedicated history table is a later enhancement.

### 2.3 Migration and seed

- `factory/drizzle.config.ts` points at `apps/backend/src/db/schema.ts` and outputs to `apps/backend/drizzle`; `db:generate`/`db:migrate` scripts live in the backend workspace.
- `drizzle-kit generate` produces SQL migrations in `apps/backend/drizzle/`.
- `db/migrate.ts` runs migrations at startup (idempotent).
- `db/seed.ts` seeds `settings` defaults and ensures at least one provider/model row exists (or leaves catalog empty and surfaces "no models configured" in the dashboard).
- WAL mode + `foreign_keys = ON` + `busy_timeout = 5000`.

---

### 2.4 Project registration and inspection

`POST /api/v1/projects` validates the repo path (absolute, exists, is a git work tree), then runs `inspectProject`:

- **Language:** `package.json` → `typescript`; `pyproject.toml`/`requirements.txt` → `python`; both → `mixed`.
- **Package manager:** lockfile precedence (`pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `package-lock.json`/none → npm; `uv.lock` → uv, `poetry.lock`/`[tool.poetry]` → poetry, else pip).
- **Suites:** test/build/lint/typecheck discovery (same rules as §8.1), stored as argv arrays.
- **TODO files:** find `TODO*.md` under `config.todoDir` (default repo root), sorted by `queueOrder` (alphabetical or manual). Legacy `dashboard/` data is ignored.
- **OpenCode config:** detect `.opencode/` or `opencode.json`.
- **Git:** read `remote.origin.url` and default branch; missing values do not fail registration.

Registration is idempotent per `repoPath` (unique index). Re-inspection (`POST /projects/:id/inspect`) updates detection and **adds only new TODO files as `pending` tasks**, preserving existing task status, order, and history. New tasks receive `queuePosition` values after the current maximum; `POST /tasks/reorder` rewrites positions in one transaction. `DELETE` refuses while an execution is active (409) and requires `?force=true` after confirmation; it never deletes repository files. A missing default config is filled from `projectConfigSchema` defaults.

---

## 3. Orchestration State Machine

### 3.1 Principles

- The DB is authoritative; the reconciler is idempotent and can re-run any handler.
- One active execution per project. Different projects run concurrently.
- Per-project in-memory lock serializes handler execution (single process). DB guards protect against duplicate starts.
- Every transition is validated and written to `audit_events`, then broadcast as `project.state.changed`.
- Async work (`executing`, `reviewing`, `verifying`) is never awaited inside the loop; handlers observe DB/event state.

### 3.2 Transition table (`orchestration/transitions.ts`)

```ts
import type { ProjectState } from '@factory/shared';

export const ALLOWED: Record<ProjectState, ProjectState[]> = {
  idle:        ['selecting','paused'],
  selecting:   ['preparing','finished','paused','blocked'],
  preparing:   ['executing','blocked','error','paused'],
  executing:   ['checking','preparing','blocked','error','paused'],
  checking:    ['preparing','reviewing','verifying','committing','advancing','blocked','error'],
  reviewing:   ['verifying','preparing','committing','advancing','blocked','error'],
  verifying:   ['committing','advancing','preparing','blocked','error'],
  committing:  ['advancing','blocked','error'],
  advancing:   ['selecting','finished'],
  blocked:     ['idle','selecting','paused'],
  paused:      ['idle','selecting'],
  finished:    ['idle'],
  error:       ['idle','blocked'],
};

export async function transition(db, projectId: string, from: ProjectState, to: ProjectState) {
  if (!ALLOWED[from]?.includes(to)) throw new Error(`Invalid transition ${from} -> ${to}`);
  const updated = await db.update(projects)
    .set({ state: to, stateEnteredAt: new Date(), updatedAt: new Date() })
    .where(and(eq(projects.id, projectId), eq(projects.state, from)))
    .returning({ id: projects.id });
  if (updated.length === 0) return false; // lost race; caller re-reads
  await recordAudit(db, { kind: 'state.transition', projectId, data: { from, to } });
  bus.emit('project.state.changed', { projectId, from, to });
  return true;
}
```

### 3.3 Reconciler loop (`orchestration/reconciler.ts`)

```ts
const locks = new Map<string, Promise<void>>();

function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(id) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(id, next.then(() => {}, () => {}));
  return next;
}

export class Reconciler {
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private anyExecutable = false;

  start() { this.schedule(0); }
  kick() { if (!this.stopped) this.schedule(0); }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); }

  private schedule(delay: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick().finally(() => {
      if (!this.stopped) this.schedule(this.nextDelay());
    }), delay);
  }

  private nextDelay() {
    // 1s while any project can make progress, 5s otherwise; events call kick()
    return this.anyExecutable ? 1000 : 5000;
  }

  private async tick() {
    const rows = await db.select({ id: projects.id }).from(projects)
      .where(notInArray(projects.state, ['paused','blocked','error','finished']));
    this.anyExecutable = rows.length > 0;
    for (const { id } of rows) {
      await withLock(id, () => this.step(id)).catch(err => {
        log.error({ err, projectId: id }, 'reconciler step failed');
      });
    }
  }

  private async step(projectId: string) {
    const p = await loadProject(projectId);
    if (!p) return;
    switch (p.state) {
      case 'idle':       return this.onIdle(p);
      case 'selecting':   return this.onSelecting(p);
      case 'preparing':   return this.onPreparing(p);
      case 'executing':   return this.onExecuting(p);
      case 'checking':    return this.onChecking(p);
      case 'reviewing':   return this.onReviewing(p);
      case 'verifying':   return this.onVerifying(p);
      case 'committing':  return this.onCommitting(p);
      case 'advancing':   return this.onAdvancing(p);
      case 'finished':    return this.onFinished(p);
      default:            return; // paused/blocked/error wait for human or events
    }
  }
}
```

### 3.4 State handlers (concrete behavior)

```ts
async onIdle(p) {
  const work = await selectNextWork(p);           // {taskId, kind} | null
  if (!work) return transition(p, 'idle', 'finished');
  await db.update(projects).set({ currentTaskId: work.taskId }).where(eq(projects.id, p.id));
  await transition(p, 'idle', 'selecting');
}

async onSelecting(p) {
  const work = p.currentTaskId
    ? await loadSelectableTask(p.id, p.currentTaskId)
    : await selectNextWork(p);
  if (!work) {
    await clearCurrent(p);
    return transition(p, 'selecting', 'finished');
  }
  await db.update(projects).set({ currentTaskId: work.taskId }).where(eq(projects.id, p.id));
  await transition(p, 'selecting', 'preparing');
}

async onPreparing(p) {
  // Guard: never start a second execution
  const active = await findActiveExecution(p.id);
  if (active) {
    await setCurrentExecution(p.id, active.id);
    return transition(p, 'preparing', 'executing');
  }
  const task = await loadTask(p.currentTaskId);
  if (!task || !['pending','active','checking','reviewing','verifying'].includes(task.status)) {
    await clearCurrent(p);
    return transition(p, 'preparing', 'selecting');
  }
  if (task.kind === 'todo' && !existsSync(path.join(p.repoPath, task.todoPath))) {
    await blockTask(p, task.id, 'todo_missing');
    return transition(p, 'preparing', 'blocked');
  }
  if (task.continuationCount >= p.config.maxContinuations) {
    await blockTask(p, task.id, 'continuation limit reached');
    return transition(p, 'preparing', 'blocked');
  }
  if (task.failureCount >= p.config.maxExecutionFailures) {
    await blockTask(p, task.id, 'execution failure limit reached');
    return transition(p, 'preparing', 'blocked');
  }

  const model = await selector.select(p);
  if (!model) {
    await blockTask(p, task.id, 'no_available_model');
    return transition(p, 'preparing', 'blocked');
  }
  const baseSha = await git.headSha(p.repoPath);
  let execution;
  try {
    execution = await executions.create({
      projectId: p.id, taskId: task.id,
      modelId: model.modelId, providerId: model.providerId,
      template: 'continue', baseSha,
    });
  } catch (err) {
    await selector.releaseReservation(model.providerId);
    throw err;
  }
  await db.update(projects).set({
    currentExecutionId: execution.id, currentVerificationRunId: null,
  }).where(eq(projects.id, p.id));
  await db.update(tasks).set({ status: 'active', currentExecutionId: execution.id })
    .where(eq(tasks.id, task.id));

  await transition(p, 'preparing', 'executing');
  void executions.start(execution.id);           // async; emits execution.finished
}

async onExecuting(p) {
  if (!p.currentExecutionId) return transition(p, 'executing', 'preparing');
  const exec = await loadExecution(p.currentExecutionId);
  if (!exec) {
    await clearCurrent(p);
    return transition(p, 'executing', 'preparing');
  }
  if (exec.status === 'completed') {
    return transition(p, 'executing', 'checking');
  }
  if (exec.status === 'stopped') {
    await selector.releaseForExecution(exec.id);
    await db.update(tasks).set({ status: 'pending', currentExecutionId: null })
      .where(eq(tasks.id, exec.taskId ?? p.currentTaskId));
    await db.update(projects).set({ currentExecutionId: null }).where(eq(projects.id, p.id));
    return transition(p, 'executing', 'preparing');
  }
  if (['failed','crashed'].includes(exec.status)) {
    return this.onExecutionFailure(p, exec);
  }
  const age = Date.now() - exec.startedAt.getTime();
  if (age > p.config.executionTimeoutMs + 60_000) {
    await executions.stop(exec.id, 'watchdog timeout');
    return this.onExecutionFailure(p, { ...exec, status: 'crashed', error: 'watchdog timeout' });
  }
  // still running — no-op
}

async onExecutionFailure(p, exec) {
  if (exec.id) await selector.releaseForExecution(exec.id);
  const task = await loadTask(exec.taskId ?? p.currentTaskId);
  if (!task) { await clearCurrent(p); return transition(p, 'executing', 'selecting'); }
  await db.update(tasks).set({
    failureCount: task.failureCount + 1,
    errorInfo: { message: exec.error ?? 'execution failed', at: new Date().toISOString() },
    status: 'pending', currentExecutionId: null,
  }).where(eq(tasks.id, task.id));
  await db.update(projects).set({ currentExecutionId: null, lastError: exec.error ?? null })
    .where(eq(projects.id, p.id));

  if (task.failureCount + 1 >= p.config.maxExecutionFailures) {
    await blockTask(p, task.id, 'execution failure limit reached');
    return transition(p, 'executing', 'blocked');
  }
  return transition(p, 'executing', 'preparing');
}

async onChecking(p) {
  const exec = await loadExecution(p.currentExecutionId);
  const task = await loadTask(exec?.taskId ?? p.currentTaskId);
  if (!task) { await clearCurrent(p); return transition(p, 'checking', 'advancing'); }

  await selector.releaseForExecution(exec?.id);   // idempotent (slotReleased guard)
  const result = await completion.check(p, task, exec);
  await db.update(tasks).set({ lastProgress: result.summary }).where(eq(tasks.id, task.id));

  if (!result.complete) {
    const next = task.continuationCount + 1;
    await db.update(tasks).set({ continuationCount: next, status: 'pending', currentExecutionId: null })
      .where(eq(tasks.id, task.id));
    await db.update(projects).set({ currentExecutionId: null }).where(eq(projects.id, p.id));
    if (next >= p.config.maxContinuations) {
      await blockTask(p, task.id, 'continuation limit reached');
      return transition(p, 'checking', 'blocked');
    }
    return transition(p, 'checking', 'preparing');
  }

  await db.update(tasks).set({ failureCount: 0 }).where(eq(tasks.id, task.id));

  // Completion gates
  if (needsReview(p, task)) {
    await db.update(tasks).set({ status: 'reviewing' }).where(eq(tasks.id, task.id));
    await review.begin(p, task, exec);
    return transition(p, 'checking', 'reviewing');
  }
  if (needsVerification(p, task)) {
    await db.update(tasks).set({ status: 'verifying', verificationStatus: 'pending' })
      .where(eq(tasks.id, task.id));
    const run = await verification.begin(p, task, exec, 'gate');
    await db.update(projects).set({ currentVerificationRunId: run.id }).where(eq(projects.id, p.id));
    return transition(p, 'checking', 'verifying');
  }
  return transition(p, 'checking', 'committing');
}

async onReviewing(p) {
  const r = await review.latest(p.currentTaskId);
  if (!r) return transition(p, 'reviewing', 'checking');
  if (r.outcome === 'pending') return;             // still running
  const task = await loadTask(p.currentTaskId);
  if (!task) return transition(p, 'reviewing', 'selecting');
  if (r.outcome === 'error') {
    await blockTask(p, task.id, 'review execution failed');
    return transition(p, 'reviewing', 'blocked');
  }
  if (r.outcome === 'approved') {
    await db.update(tasks).set({ reviewStatus: 'approved', status: 'pending' }).where(eq(tasks.id, task.id));
    await db.update(projects).set({ currentExecutionId: null }).where(eq(projects.id, p.id));
    if (needsVerification(p, task)) {
      const run = await verification.begin(p, task, null, 'gate');
      await db.update(projects).set({ currentVerificationRunId: run.id }).where(eq(projects.id, p.id));
      return transition(p, 'reviewing', 'verifying');
    }
    return transition(p, 'reviewing', 'committing');
  }
  // changes requested
  const next = task.reviewCount + 1;
  await db.update(tasks).set({
    reviewCount: next, reviewStatus: 'changes_requested', status: 'pending',
  }).where(eq(tasks.id, task.id));
  if (next >= p.config.maxReviews) {
    await blockTask(p, task.id, 'review limit reached');
    return transition(p, 'reviewing', 'blocked');
  }
  await db.update(projects).set({ currentExecutionId: null }).where(eq(projects.id, p.id));
  return transition(p, 'reviewing', 'preparing');
}

async onVerifying(p) {
  const run = p.currentVerificationRunId
    ? await verification.getRun(p.currentVerificationRunId)
    : await verification.latestRun(p.id);
  if (!run) return transition(p, 'verifying', 'committing');
  if (run.status === 'running') return;
  const task = await loadTask(p.currentTaskId);
  if (!task) {
    await db.update(projects).set({ currentVerificationRunId: null }).where(eq(projects.id, p.id));
    return transition(p, 'verifying', 'advancing');
  }
  if (run.status === 'passed' || run.status === 'partial' || run.status === 'skipped') {
    if (p.config.verificationPolicy === 'required' &&
        !(await verification.requiredSatisfied(p, run))) {
      await blockTask(p, task.id, 'verification_unavailable');
      return transition(p, 'verifying', 'blocked');
    }
    await db.update(tasks).set({ verificationStatus: 'passed', failureCount: 0 })
      .where(eq(tasks.id, task.id));
    await db.update(projects).set({ currentVerificationRunId: null }).where(eq(projects.id, p.id));
    return transition(p, 'verifying', 'committing');
  }
  if (run.status === 'error') {
    if (p.config.verificationPolicy === 'required') {
      await blockTask(p, task.id, 'verification_error');
      return transition(p, 'verifying', 'blocked');
    }
    await db.update(tasks).set({ verificationStatus: 'stale' }).where(eq(tasks.id, task.id));
    await db.update(projects).set({ currentVerificationRunId: null }).where(eq(projects.id, p.id));
    return transition(p, 'verifying', 'committing');
  }
  if (run.status === 'failed') {
    if (p.config.verificationPolicy === 'required') {
      await blockTask(p, task.id, 'required verification failed');
      return transition(p, 'verifying', 'blocked');
    }
    await db.update(tasks).set({ verificationStatus: 'failed' }).where(eq(tasks.id, task.id));
    await db.update(projects).set({ currentVerificationRunId: null }).where(eq(projects.id, p.id));
    return transition(p, 'verifying', 'committing');
  }
  await transition(p, 'verifying', 'committing');
}

async onCommitting(p) {
  const task = await loadTask(p.currentTaskId);
  if (!task) return transition(p, 'committing', 'advancing');
  const exec = await latestContinueExecution(p.id, task?.id);
  const result = await commits.reconcile(p, task, exec);   // verify/create per policy
  if (result.kind === 'intervention') {
    await createIntervention(p, { reason: 'commit_approval_required', details: result });
    return transition(p, 'committing', 'blocked');
  }
  await db.update(tasks).set({ associatedCommits: result.shas }).where(eq(tasks.id, task.id));
  await db.update(projects).set({ currentExecutionId: null }).where(eq(projects.id, p.id));
  return transition(p, 'committing', 'advancing');
}

async onAdvancing(p) {
  const task = await loadTask(p.currentTaskId);
  if (task) {
    await db.update(tasks).set({
      status: 'completed', currentExecutionId: null, verificationRunId: null,
    }).where(eq(tasks.id, task.id));
    await db.update(maintenanceJobs).set({
      lastRunAt: new Date(), executionCount: sql`${maintenanceJobs.executionCount} + 1`,
    }).where(and(eq(maintenanceJobs.projectId, p.id), eq(maintenanceJobs.id, task.maintenanceJobId ?? '')));
  }
  await db.update(projects).set({
    currentTaskId: null, currentExecutionId: null, currentVerificationRunId: null,
  }).where(eq(projects.id, p.id));
  const more = await hasEligibleWork(p);
  return transition(p, 'advancing', more ? 'selecting' : 'finished');
}

async onFinished(p) {
  // Wake is event-driven: task.added → idle; maintenance scheduler → idle.
  // No-op here.
}
```

### 3.5 Selection, wake, and guards

```ts
async function selectNextWork(p) {
  const todo = await db.select().from(tasks)
    .where(and(
      eq(tasks.projectId, p.id), eq(tasks.kind, 'todo'), eq(tasks.status, 'pending'),
    )).orderBy(asc(tasks.queuePosition)).limit(1);
  if (todo[0]) return { taskId: todo[0].id, kind: 'todo' as const };

  const maint = await eligibleMaintenanceTask(p);
  if (maint) return { taskId: maint.id, kind: 'maintenance' as const };
  return null;
}

function needsReview(p, task) {
  if (p.config.reviewPolicy === 'disabled') return false;
  if (task.reviewCount >= p.config.maxReviews) return false;
  if (p.config.reviewPolicy === 'always') return true;
  if (p.config.reviewPolicy === 'selected') return task.reviewRequested;
  if (p.config.reviewPolicy === 'labeled') return /review|critical/i.test(task.todoPath);
  return false; // on_request
}

function needsVerification(p, task) {
  if (p.config.verificationPolicy === 'none') return false;
  if (p.config.verificationPolicy === 'advisory' && task.kind === 'maintenance') return false;
  return true;
}

async function findActiveExecution(projectId: string) {
  return db.select().from(executionsTable)
    .where(and(
      eq(executionsTable.projectId, projectId),
      inArray(executionsTable.status, ['starting','running']),
    )).get();
}

async function latestContinueExecution(projectId: string, taskId?: string) {
  return db.select().from(executionsTable)
    .where(and(
      eq(executionsTable.projectId, projectId),
      taskId ? eq(executionsTable.taskId, taskId) : sql`1 = 1`,
      eq(executionsTable.template, 'continue'),
    )).orderBy(desc(executionsTable.startedAt)).limit(1).get();
}

async function setCurrentExecution(projectId: string, executionId: string) {
  await db.update(projects).set({ currentExecutionId: executionId })
    .where(eq(projects.id, projectId));
}

async function clearCurrent(p) {
  await db.update(projects).set({
    currentTaskId: null, currentExecutionId: null, currentVerificationRunId: null,
  }).where(eq(projects.id, p.id));
}

async function blockTask(p, taskId: string, reason: string) {
  await db.update(tasks).set({ status: 'blocked', errorInfo: { reason } })
    .where(eq(tasks.id, taskId));
  await createIntervention(p, { reason, taskId });
}

async function createIntervention(p, details: Record<string, unknown>) {
  const reason = String(details.reason);
  const taskId = (details.taskId as string) ?? null;
  const existing = await db.select({ id: interventions.id }).from(interventions)
    .where(and(
      eq(interventions.projectId, p.id),
      eq(interventions.status, 'open'),
      eq(interventions.reason, reason),
      taskId ? eq(interventions.taskId, taskId) : sql`1 = 1`,
    )).get();
  if (existing) return existing.id;                 // one open intervention per cause
  const id = ulid();
  await db.insert(interventions).values({
    id, projectId: p.id, taskId,
    executionId: p.currentExecutionId ?? null,
    reason, details,
  });
  bus.emitEvent({ type: 'intervention.created', projectId: p.id, interventionId: id, reason });
  return id;
}

async function hasEligibleWork(p) {
  return (await selectNextWork(p)) !== null;
}

// On task add / project wake:
export async function wakeProject(projectId: string) {
  const p = await loadProject(projectId);
  if (!p) return;
  if (p.state === 'finished') await transition(p, 'finished', 'idle');
  if (p.state === 'idle') reconciler.kick();
}
```

**Duplicate-execution protection:** `onPreparing` checks `findActiveExecution` before creating one. `executions.create` wraps a transaction that updates both the execution and project rows. The in-memory per-project lock prevents concurrent handler runs. A future multi-worker build replaces this with an optimistic claim (`UPDATE ... WHERE current_execution_id IS NULL`).

---

## 4. Event Bus and Execution Monitor

### 4.1 Typed EventBus (`events/bus.ts`)

```ts
import { EventEmitter } from 'node:events';
import type { WsEnvelope } from '@factory/shared';

export type FactoryEvent =
  | { type: 'project.state.changed'; projectId: string; from: string; to: string }
  | { type: 'task.state.changed'; projectId: string; taskId: string; from: string; to: string }
  | { type: 'execution.started'; projectId: string; executionId: string }
  | { type: 'execution.output'; projectId: string; executionId: string; chunk: string; stream: 'stdout'|'stderr' }
  | { type: 'execution.event'; projectId: string; executionId: string; event: unknown }
  | { type: 'execution.finished'; projectId: string; executionId: string; status: string; exitCode: number|null; error?: string }
  | { type: 'verification.started'; projectId: string; runId: string }
  | { type: 'verification.finished'; projectId: string; runId: string; status: string }
  | { type: 'model.status.changed'; modelId: string; availability: string }
  | { type: 'provider.status.changed'; providerId: string; health: string }
  | { type: 'commit.created'; projectId: string; sha: string }
  | { type: 'intervention.created'; projectId: string; interventionId: string; reason: string }
  | { type: 'system.status.changed'; running: boolean };

class TypedBus extends EventEmitter {
  private seq = 0;

  emitEvent(ev: FactoryEvent) {
    this.seq += 1;
    const env: WsEnvelope = {
      id: randomUUID(),
      seq: this.seq,
      type: ev.type,
      ts: Date.now(),
      projectId: 'projectId' in ev ? String(ev.projectId) : null,
      entityId: entityIdOf(ev),
      payload: ev,
    };
    this.emit('envelope', env);          // WS layer subscribes here (no import cycle)
    this.emit(ev.type, ev);
    this.emit('*', ev);
  }

  getSeq() { return this.seq; }
  onAny(fn: (ev: FactoryEvent) => void) { this.on('*', fn); return () => this.off('*', fn); }
  onEnvelope(fn: (env: WsEnvelope) => void) { this.on('envelope', fn); return () => this.off('envelope', fn); }
}

function entityIdOf(ev: FactoryEvent): string | null {
  if ('executionId' in ev && ev.executionId) return ev.executionId;
  if ('runId' in ev && ev.runId) return ev.runId;
  if ('modelId' in ev && ev.modelId) return ev.modelId;
  if ('providerId' in ev && ev.providerId) return ev.providerId;
  if ('interventionId' in ev && ev.interventionId) return ev.interventionId;
  if ('taskId' in ev && ev.taskId) return ev.taskId;
  return null;
}

export const bus = new TypedBus();
```

`ws/handler.ts` wires the broadcaster once, avoiding a circular import:

```ts
bus.onEnvelope((env) => broadcast(env));
```

### 4.2 ExecutionService (`executions/service.ts`)

> Because the execution service is named `executions`, the Drizzle table is imported as `executionsTable` throughout. Other table names (`projects`, `tasks`, `providers`, `models`) are used directly in snippets; production code uses the `t.` namespace.

```ts
const active = new Map<string, { adapter: IOpenCodeAdapter; abort: AbortController }>();

export const executions = {
  async create(input) {
    return db.transaction(async (tx) => {
      const id = ulid();
      const [row] = await tx.insert(executionsTable).values({ id, ...input, status: 'starting' })
        .returning();
      await tx.update(projects).set({ currentExecutionId: id }).where(eq(projects.id, input.projectId));
      await tx.update(tasks).set({
        currentExecutionId: id,
        status: 'active',
        ...(input.template === 'continue'
          ? { executionCount: sql`${tasks.executionCount} + 1` }
          : {}),
      }).where(eq(tasks.id, input.taskId));
      return row;
    });
  },

  async start(executionId: string) {
    const row = await loadExecution(executionId);
    if (!row) return;
    const project = await loadProject(row.projectId);
    const task = row.taskId ? await loadTask(row.taskId) : null;
    const model = await loadModel(row.modelId);
    const prompt = await prompts.build(project, task, row);

    const adapterKind = (process.env.OPENCODE_ADAPTER ?? 'cli') as 'cli' | 'http';
    const adapter = createAdapter(adapterKind, project.repoPath);
    const abort = new AbortController();
    active.set(executionId, { adapter, abort });

    await db.update(executionsTable).set({ status: 'running', promptDigest: sha256(prompt) })
      .where(eq(executionsTable.id, executionId));
    bus.emitEvent({ type: 'execution.started', projectId: row.projectId, executionId });

    const log = await openLogFile(executionId);
    let seq = 0;

    adapter.run({
      prompt, model: model.identifier, cwd: project.repoPath,
      env: project.config.env, timeoutMs: project.config.executionTimeoutMs,
      signal: abort.signal,
      onSpawn: (pid) => db.update(executionsTable).set({ pid })
        .where(eq(executionsTable.id, executionId)).catch(() => {}),
      onEvent: async (ev) => {
        if (ev.kind === 'stdout' || ev.kind === 'stderr') {
          const chunk = String(ev.data);
          await log.write(chunk);
          if ((row.streamingEnabled ?? true) && project.config.streamingEnabled) {
            bus.emitEvent({ type: 'execution.output', projectId: row.projectId, executionId,
              chunk, stream: ev.kind });
          }
        } else {
          bus.emitEvent({ type: 'execution.event', projectId: row.projectId, executionId, event: ev });
        }
        await persistEvent(executionId, { seq: ++seq, kind: mapKind(ev.kind), payload: ev.data });
      },
    }).then(async (result) => {
      const headSha = await git.headSha(project.repoPath).catch(() => null);
      await db.update(executionsTable).set({
        status: result.status === 'completed' ? 'completed' :
                result.status === 'stopped' ? 'stopped' :
                result.status === 'timeout' ? 'crashed' : 'failed',
        exitCode: result.exitCode, error: result.error ?? null,
        headSha, endedAt: new Date(), durationMs: result.durationMs,
        outputRef: log.path,
      }).where(eq(executionsTable.id, executionId));
      await log.close();
      active.delete(executionId);
      await selector.releaseForExecution(executionId);
      if (result.status === 'failed' || result.error) {
        await selector.reportFailure(row.modelId, result.error ?? 'execution failed');
      }
      bus.emitEvent({ type: 'execution.finished', projectId: row.projectId, executionId,
        status: result.status, exitCode: result.exitCode, error: result.error });
      reconciler.kick();
    });
  },

  async stop(executionId: string, reason: string) {
    const entry = active.get(executionId);
    // The abort signal kills the CLI child process group; `adapter.stop` is for
    // the optional HTTP adapter, which tracks sessions by executionId.
    if (entry) entry.abort.abort(reason);
    await db.update(executionsTable).set({
      status: 'stopped', error: reason, endedAt: new Date(),
    }).where(eq(executionsTable.id, executionId));
    active.delete(executionId);
    await selector.releaseForExecution(executionId);
    reconciler.kick();
  },
};

function mapKind(kind: AdapterEvent['kind']): 'log'|'stdout'|'stderr'|'tool'|'event'|'state' {
  switch (kind) {
    case 'stdout': return 'stdout';
    case 'stderr': return 'stderr';
    case 'json': return 'event';
    case 'started':
    case 'finished': return 'state';
    default: return 'tool';
  }
}
```

`start` wraps prompt construction and adapter setup in `try/catch`: any failure marks the execution `failed`, releases the provider slot, emits `execution.finished`, and kicks the reconciler. The adapter promise is also `.catch`-guarded so no rejection escapes.

**Monitors:** the reconciler polls `executing` state; the `execution.finished` event calls `reconciler.kick()`. Both paths are idempotent; the handler only transitions once because `transition` uses the current-state guard.

---

### 4.3 Supporting utilities

```ts
loadProject(id): Promise<Project | null>        // config parsed from JSON
loadTask(id): Promise<Task | null>
loadExecution(id): Promise<Execution | null>
loadModel(id): Promise<Model | null>
loadMaintenance(id): Promise<MaintenanceJob | null>
recordAudit(input): Promise<void>               // INSERT audit_events
persistEvent(executionId, e): Promise<void>     // INSERT execution_events (seq, kind, payload)
openLogFile(executionId): Promise<{ write(s: string): Promise<void>; path: string; close(): Promise<void> }>
sha256(s: string): string                       // node:crypto
git.run(repoPath, args): string                  // spawn git, return stdout
git.untrackedFiles(repoPath): string[]
eligibleMaintenanceTask(project): Promise<Task | null>
bus.getSeq(): number
```

---

## 5. OpenCode Adapter

### 5.1 Interface (`executions/adapter/types.ts`)

```ts
export interface AdapterEvent { kind: 'stdout'|'stderr'|'json'|'started'|'finished'; data: unknown; ts: number }
export interface AdapterRunOptions {
  prompt: string; model: string; cwd: string;
  env?: Record<string,string>;
  timeoutMs: number; signal: AbortSignal;
  onEvent: (e: AdapterEvent) => void;
  onSpawn?: (pid: number) => void;
}
export interface AdapterRunResult {
  status: 'completed'|'failed'|'stopped'|'timeout';
  exitCode: number | null; durationMs: number; error?: string;
}
export interface IOpenCodeAdapter {
  run(opts: AdapterRunOptions): Promise<AdapterRunResult>;
  stop(executionId: string): Promise<void>;
  health(): Promise<{ ok: boolean; detail?: string }>;
}
```

### 5.2 CLI adapter (`executions/adapter/cli.ts`) — MVP path

```ts
import { spawn } from 'node:child_process';

export function createCliAdapter(bin = process.env.OPENCODE_BIN ?? 'opencode'): IOpenCodeAdapter {
  const running = new Map<string, ReturnType<typeof spawn>>();
  return {
    run(opts) {
      return new Promise((resolve) => {
        const started = Date.now();
        // Prompt delivery mode is verified in Phase 0. Default: argv for short
        // prompts; stdin for large ones (`PROMPT_MODE=argv|stdin|file`).
        const mode = process.env.PROMPT_MODE ?? 'argv';
        const args = ['run', '--model', opts.model];
        if (mode === 'argv') args.push(opts.prompt);
        // Session reuse (optional, validated in Phase 0): args.unshift('--session', opts.sessionId)
        const child = spawn(bin, args, {
          cwd: opts.cwd,
          env: childEnv(opts.env),
          stdio: [mode === 'stdin' ? 'pipe' : 'ignore', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',   // enables process-group kill
        });
        if (mode === 'stdin') child.stdin?.end(opts.prompt);
        const key = String(child.pid);
        running.set(key, child);
        if (child.pid) opts.onSpawn?.(child.pid);
        let killed = false;

        const onData = (stream: 'stdout'|'stderr') => (buf: Buffer) => {
          opts.onEvent({ kind: stream, data: buf.toString(), ts: Date.now() });
        };
        child.stdout?.on('data', onData('stdout'));
        child.stderr?.on('data', onData('stderr'));

        const killTree = (sig: NodeJS.Signals) => {
          try { process.kill(-child.pid!, sig); } catch { child.kill(sig); }
        };
        const timer = setTimeout(() => {
          killed = true; killTree('SIGTERM');
          setTimeout(() => killTree('SIGKILL'), 5000);
        }, opts.timeoutMs);

        const abort = () => { killed = true; killTree('SIGTERM'); };
        opts.signal.addEventListener('abort', abort, { once: true });

        const finish = (status: AdapterRunResult['status'], code: number|null, error?: string) => {
          clearTimeout(timer);
          opts.signal.removeEventListener('abort', abort);
          running.delete(key);
          opts.onEvent({ kind: 'finished', data: { status, code }, ts: Date.now() });
          resolve({ status, exitCode: code, durationMs: Date.now() - started, error });
        };

        child.on('error', (err) => finish('failed', null, err.message));
        child.on('close', (code) => {
          if (opts.signal.aborted) return finish('stopped', code, 'stopped');
          if (killed) return finish('timeout', code, 'timeout');
          finish(code === 0 ? 'completed' : 'failed', code, code === 0 ? undefined : `exit ${code}`);
        });
      });
    },
    async stop(id) {
      const child = running.get(id);
      if (child) { try { process.kill(-child.pid!, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
    },
    async health() { return { ok: true }; },
  };
}

function childEnv(extra?: Record<string,string>) {
  // OpenCode reads its own auth/config store under HOME/XDG_*. The factory never
  // passes provider API keys on the command line or in the child environment.
  const allow = ['PATH','HOME','LANG','LC_ALL','TERM','SHELL','TMPDIR',
                 'XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME','OPENCODE_CONFIG'];
  const env: Record<string,string> = {};
  for (const k of allow) if (process.env[k]) env[k] = process.env[k]!;
  return { ...env, ...(extra ?? {}), CI: '1' };
}
```

### 5.3 HTTP adapter (opt-in, Phase 3 extension)

- Starts `opencode serve --port <p>` once per backend process (or connects to an external server).
- Uses the documented HTTP/SSE endpoints to create a session, send a prompt, stream events, and stop.
- Validated in Phase 0; if the surface is insufficient, it is not enabled. The CLI adapter remains the default and must keep working.

### 5.4 Adapter factory

```ts
export function createAdapter(kind: 'cli'|'http', repoPath: string) {
  return kind === 'http' ? createHttpAdapter(repoPath) : createCliAdapter();
}
```

`OPENCODE_ADAPTER=cli|http` selects. `http` falls back to `cli` on startup failure and logs the fallback.

---

## 6. Prompt Building

### 6.1 Templates (`prompts/templates.ts`)

Ship defaults as constants; overrides come from `prompts` table and `project.config.promptTemplateId`.

```ts
export const CONTINUE_TEMPLATE = `You are continuing implementation of a TODO task.

PROJECT: {{project.name}}
DESCRIPTION: {{project.description}}
REPOSITORY: {{project.repoPath}}
TODO FILE: {{task.todoPath}}
EXECUTION: {{task.executionCount}} | CONTINUATION: {{task.continuationCount}}

## Current TODO content

{{task.todoContent}}

## Previous execution summary

{{previousSummary}}

{{#if agentsInstructions}}
## Project instructions (AGENTS.md)

{{agentsInstructions}}
{{/if}}

{{#if knowledge}}
## Project knowledge

{{#each knowledge}}
- [{{category}}] {{title}}: {{content}}
{{/each}}
{{/if}}

{{#if reviewFeedback}}
## Review feedback to address

{{reviewFeedback}}
{{/if}}

## Verification status

{{verificationSummary}}

## Recent commits

{{#each recentCommits}}
- {{shortSha}}: {{message}} ({{fileCount}} files)
{{/each}}

## Instructions

1. Read the TODO and determine what remains.
2. Implement the remaining work. Keep changes scoped to the TODO.
3. Update progress in the TODO file.
4. Record discoveries that future sessions need.
5. When the task is fully complete, append this marker on its own line:
   <!-- factory:status: complete -->
   If work remains, append:
   <!-- factory:status: incomplete -->
6. Commit your changes according to project policy ({{config.gitPolicy}}).
`;

export const REVIEW_TEMPLATE = `You are reviewing a completed TODO implementation.

PROJECT: {{project.name}}
TODO FILE: {{task.todoPath}}

## TODO content

{{task.todoContent}}

## Recent commits

{{#each recentCommits}}
- {{shortSha}}: {{message}}
  {{#each files}}  - {{this}}
  {{/each}}
{{/each}}

## Verification status

{{verificationSummary}}

Review the implementation for correctness, scope, and quality.
Respond exactly in this format:

STATUS: approved
FEEDBACK:
<actionable feedback, or "none">
`;

export const MAINTENANCE_TEMPLATE = `Perform a maintenance review for {{project.name}}.

TASK: {{task.todoPath}}
FOCUS: {{maintenance.description}}

REPOSITORY: {{project.repoPath}}

Follow the task's prompt. When finished, append:
<!-- factory:status: complete -->

Report findings and any actions taken.
`;
```

### 6.2 Builder (`prompts/builder.ts`)

```ts
import Handlebars from 'handlebars';

const cache = new Map<string, Handlebars.TemplateDelegate>();

function compile(id: string, source: string) {
  let t = cache.get(id);
  if (!t) { t = Handlebars.compile(source, { noEscape: true }); cache.set(id, t); }
  return t;
}

export const prompts = {
  async build(project, task, execution) {
    const template = await resolveTemplate(execution.template, project);
    const context = await buildContext(project, task);
    return compile(template.id, template.source)(context);
  },
};

async function buildContext(project, task) {
  const maintenance = task?.kind === 'maintenance'
    ? await loadMaintenance(task.maintenanceJobId)
    : null;
  const todoPath = task && task.kind === 'todo'
    ? path.join(project.repoPath, task.todoPath) : null;
  const fileContent = todoPath && existsSync(todoPath)
    ? readFileSync(todoPath, 'utf-8').slice(0, 200_000) : '';
  const todoContent = maintenance?.promptBody ?? fileContent;
  const agentsInstructions = readFirst(project.repoPath, ['AGENTS.md','CLAUDE.md'], 20_000);
  const recentCommits = await git.recentCommits(project.repoPath, 8);
  const verificationSummary = await verification.summary(project.id);
  const previousSummary = task?.lastProgress ?? null;
  const reviewFeedback = await review.latestFeedback(task?.id);
  const knowledge = await db.select().from(projectKnowledge)
    .where(eq(projectKnowledge.projectId, project.id))
    .orderBy(desc(projectKnowledge.updatedAt)).limit(5);
  return {
    project,
    task: task ? { ...task, todoContent } : null,
    config: project.config,
    todoFileExists: todoPath ? existsSync(todoPath) : false,
    agentsInstructions, knowledge,
    previousSummary, reviewFeedback, verificationSummary,
    recentCommits: recentCommits.map(c => ({
      shortSha: c.sha.slice(0, 7), message: c.message, fileCount: c.files.length, files: c.files,
    })),
    maintenance,
  };
}

function readFirst(repoPath: string, names: string[], cap: number): string {
  for (const n of names) {
    const p = path.join(repoPath, n);
    if (existsSync(p)) return readFileSync(p, 'utf-8').slice(0, cap);
  }
  return '';
}
```

**Fallback:** if no verification summary exists, inject a clear `"No verification has run yet."` line rather than hiding the section. The continuation prompt always ends with the explicit status marker instruction; this is the primary completion signal. `resolveTemplate` looks up `prompts` by id/name; if absent, it returns the built-in template for the execution kind. `requiredSatisfied` treats an empty `verificationRequiredSuites` as "no suite may have failed"; a missing required suite blocks as `verification_unavailable`.

---

### 6.3 Context budgets and knowledge capture

- Context is bounded: TODO content is included whole (cap 200 KB, truncate head+tail); `AGENTS.md`/`CLAUDE.md` at the repo root is included when present (cap 20 KB); recent commits are limited to 8; the verification summary is generated (not raw logs); previous summary is the stored `task.lastProgress` (cap 4 KB).
- After each completed execution, `project_knowledge` is upserted from:
  - the TODO's `## Agent Notes`/progress lines (category `discovery`),
  - review feedback (category `issue`),
  - explicit `AGENTS.md` changes (category `instruction`, deduped by content hash).
- Knowledge is capped per project (e.g. 500 rows; oldest non-pinned pruned) and is retrieved by category + recency. It is never dumped wholesale into prompts.
- `onAdvancing` calls `knowledge.capture(task, execution)` to persist the TODO progress and any `## Agent Notes` entries; this is best-effort and never blocks advancement.

---

## 7. Model & Provider Management

### 7.1 Selection and concurrency (`models/selector.ts`)

```ts
export const selector = {
  async select(project) {
    const candidates = await db.select().from(models)
      .innerJoin(providers, eq(models.providerId, providers.id))
      .where(and(
        eq(models.enabled, true),
        notInArray(models.availability, ['unavailable','cooldown']),
        notInArray(providers.health, ['down']),
        lt(providers.currentConcurrency, providers.maxConcurrency),
        or(isNull(models.cooldownUntil), lt(models.cooldownUntil, new Date())),
      ))
      .orderBy(asc(models.priority));

    const prefs = project.config.modelPreferences ?? [];
    const ordered = candidates.sort((a, b) => {
      const ai = prefs.indexOf(a.models.identifier);
      const bi = prefs.indexOf(b.models.identifier);
      if (ai !== -1 || bi !== -1) return (ai === -1 ? 1e9 : ai) - (bi === -1 ? 1e9 : bi);
      return a.models.priority - b.models.priority;
    });

    for (const row of ordered) {
      const reserved = await db.update(providers)
        .set({ currentConcurrency: sql`${providers.currentConcurrency} + 1` })
        .where(and(
          eq(providers.id, row.providers.id),
          lt(providers.currentConcurrency, providers.maxConcurrency),
        ))
        .returning({ id: providers.id });
      if (reserved.length === 1) {
        return { modelId: row.models.id, providerId: row.providers.id };
      }
    }
    return null;
  },

  async releaseForExecution(executionId?: string | null) {
    if (!executionId) return;
    const released = await db.update(executionsTable)
      .set({ slotReleased: true })
      .where(and(eq(executionsTable.id, executionId), eq(executionsTable.slotReleased, false)))
      .returning({ providerId: executionsTable.providerId });
    if (released.length !== 1) return;                 // already released or unknown
    await db.update(providers)
      .set({ currentConcurrency: sql`max(0, ${providers.currentConcurrency} - 1)` })
      .where(eq(providers.id, released[0].providerId));
  },

  async releaseReservation(providerId: string) {
    await db.update(providers)
      .set({ currentConcurrency: sql`max(0, ${providers.currentConcurrency} - 1)` })
      .where(eq(providers.id, providerId));
  },

  async reportFailure(modelId, error) {
    const kind = classifyError(error);
    if (kind === 'coding') return;                       // do not penalize models for coding errors
    const cooldown = kind === 'rate_limit' ? 5*60_000 : kind === 'network' ? 2*60_000 : 10*60_000;
    await db.update(models).set({
      availability: kind === 'rate_limit' || kind === 'network' ? 'degraded' : 'unavailable',
      cooldownUntil: new Date(Date.now() + cooldown),
      lastFailureAt: new Date(),
    }).where(eq(models.id, modelId));
    const m = await db.select({ providerId: models.providerId }).from(models)
      .where(eq(models.id, modelId)).get();
    if (m) {
      await db.update(providers).set({ health: kind === 'provider_outage' ? 'down' : 'degraded' })
        .where(eq(providers.id, m.providerId));
    }
  },
};
```

### 7.2 Error classification

```ts
export function classifyError(message: string):
  'auth'|'rate_limit'|'provider_outage'|'model_unavailable'|'network'|'coding' {
  const m = message.toLowerCase();
  if (/401|403|unauthor|authenticat|api key/.test(m)) return 'auth';
  if (/429|rate.?limit|quota|too many/.test(m)) return 'rate_limit';
  if (/404|model.*(not found|unavailable|unknown)/.test(m)) return 'model_unavailable';
  if (/econnrefused|enotfound|etimedout|eai_again|network|socket hang up|timed? ?out/.test(m)) return 'network';
  if (/\b5\d\d\b|bad gateway|service unavailable|overloaded/.test(m)) return 'provider_outage';
  return 'coding';
}
```

### 7.3 Startup reconciliation

```ts
export async function reconcileConcurrency() {
  // Recompute provider concurrency from active executions (single source of truth).
  const rows = await db.select({
    providerId: executionsTable.providerId, count: sql<number>`count(*)`,
  }).from(executionsTable)
    .where(inArray(executionsTable.status, ['starting','running']))
    .groupBy(executionsTable.providerId);
  const counts = new Map(rows.map(r => [r.providerId, Number(r.count)]));
  const all = await db.select({ id: providers.id }).from(providers);
  for (const p of all) {
    await db.update(providers).set({ currentConcurrency: counts.get(p.id) ?? 0 })
      .where(eq(providers.id, p.id));
  }
}
```

This fixes the v1 slot-leak class of bugs: concurrency is always derivable from active executions, and every terminal path calls `release` (itself idempotent because the reservation count is corrected at startup).

### 7.4 Discovery

- `POST /api/models/discover` attempts `opencode models`/provider listing; on failure returns `{ discovered: 0, reason }` and preserves manual entries. Manual CRUD always works.

---

## 8. Verification Engine

### 8.1 Detection (`verification/detector.ts`)

Return suites as **argv arrays**, never shell strings:

```ts
export interface Suite {
  name: string; tool: string; type: 'test'|'build'|'lint'|'typecheck';
  command: string; args: string[];
  filePatterns: string[];
  timeoutMs: number;
}
```

Detection rules (TypeScript/Python) mirror v1 but build argv:

- `package.json`: pnpm/yarn/npm detected by lockfile. `vitest` → `[pm exec, vitest, run]` / `[yarn, vitest, run]` / `[npx, vitest, run]`. `build` script → pm `run build`. `tsc --noEmit`. `eslint .`.
- `pyproject.toml`/`requirements.txt`: `pytest -q`, `ruff check .`, `mypy .`, `python -m build`, using `.venv/bin/python` when present, else `poetry run`/`uv run`/`python`.
- Config files (`vitest.config.*`, `pytest.ini`, `conftest.py`, `eslint.config.*`, `tsconfig.json`, `ruff.toml`, lockfiles) are always included in `filePatterns` so config changes invalidate caches.

If no suite is found, verification reports `skipped`, not `failed`.

### 8.2 Input hash and cache (`verification/cache.ts`)

```ts
export function inputHash(repoPath: string, suite: Suite, baseSha: string | null): string {
  const h = createHash('sha256');
  h.update(baseSha ?? 'no-base');
  // Content, not just filenames: staged + unstaged diffs.
  h.update(git.run(repoPath, ['diff']).slice(0, 5_000_000));
  h.update(git.run(repoPath, ['diff', '--cached']).slice(0, 5_000_000));
  // Untracked files are not in any diff; hash their contents.
  for (const f of git.untrackedFiles(repoPath).sort()) {
    h.update(f);
    h.update(readFileSync(path.join(repoPath, f)).slice(0, 1_000_000));
  }
  // Config files always participate.
  for (const f of suite.filePatterns.filter(p => !p.includes('*')).sort()) {
    const full = path.join(repoPath, f);
    h.update(f);
    if (existsSync(full)) h.update(readFileSync(full));
  }
  return h.digest('hex');
}
```

- Before running, look up `verificationCache` on `(projectId, suiteName, tool, inputHash)`. A hit returns the cached result without spawning.
- On a run, store the result and cache row. Because the hash includes file **content** (staged, unstaged, untracked) and config files, a stale pass cannot be reused after any relevant edit. Untracked reads skip binaries and files over 1 MB; `git diff` is capped at 5 MB.
- Staleness for the prompt summary: compare each suite's cached `inputHash` with the current hash; mark `stale` when different.

### 8.3 Runner (`verification/runner.ts`)

- Spawns each suite with `spawn(command, args, { cwd, env: sanitized, stdio })`, a per-suite timeout, and process-group kill.
- Runs suites with a small concurrency cap (2); stores `verification_results`.
- Parses pass/fail counts per tool (best-effort); falls back to exit code + error scan.
- Updates `verification_runs.status` (`passed`/`failed`/`partial`), emits `verification.finished`, and kicks the reconciler.
- Never blocks the reconciler: `verification.begin` creates a run and launches it asynchronously; `onVerifying` polls.

### 8.4 Summary for prompts (`verification/summary.ts`)

```ts
export async function summary(projectId: string): Promise<string> {
  const run = await latestRun(projectId);
  if (!run) return 'No verification has run yet.';
  const results = await resultsFor(run.id);
  const lines = [`Last verified commit: ${run.baseSha?.slice(0,8) ?? 'working tree'} (${run.status})`];
  for (const r of results) {
    const state = r.failed > 0 ? 'FAIL' : r.passed > 0 ? 'PASS' : 'SKIP';
    lines.push(`- ${r.type}/${r.suiteName}: ${state} (${r.passed} passed, ${r.failed} failed)`);
  }
  const stale = await staleSuites(projectId);
  if (stale.length) lines.push(`Stale (files changed): ${stale.join(', ')}`);
  return lines.join('\n');
}
```

`staleSuites` compares `git diff --name-only <lastVerifiedCommit>..HEAD` plus untracked files against each suite's `filePatterns` with `picomatch`. If the last run has no commit, all suites are considered stale.

---

### 8.5 Service surface

```ts
verification.begin(project, task, execution, trigger): Promise<{ id: string }>
verification.getRun(runId): Promise<VerificationRun | null>
verification.latestRun(projectId): Promise<VerificationRun | null>
verification.resultsFor(runId): Promise<VerificationResult[]>
verification.summary(projectId): Promise<string>
verification.staleSuites(projectId): Promise<string[]>
verification.requiredSatisfied(project, run): Promise<boolean>
```

`begin` inserts a `verification_runs` row (`status: running`) and launches `run()` detached. `run()` updates the run and emits `verification.finished`. If no suites are detected, the run is stored with `status: skipped` and a summary; this is **not** a failure.

---

## 9. Git Integration and Commit Association

- `git/ops.ts`: `headSha`, `statusPorcelain`, `diffNames(base, head)`, `recentCommits`, `isDirty`, `worktreeAdd/Remove`.
- **Commit association:** record `baseSha` at execution start (already in `executions`), then on completion read `headSha` and list `git rev-list baseSha..head`. Upsert each into `commits` with `taskId`/`executionId`. If `baseSha === headSha` and the tree is clean, no commits; if the TODO is complete but no commit exists, the committing handler applies policy.
- **Policies:**
  - `opencode_managed` (default): verify a commit exists if the repo is expected to commit; if not, create an intervention (`commit_missing`) instead of duplicating work. Never create a commit automatically.
  - `factory_managed`: after verification passes, stage and commit only when the working tree is non-empty and `project.config.gitPolicy` explicitly opts in; message `factory: complete <todoPath>`. Still require the TODO completion marker.
  - `human_approval`: create an intervention and transition to `blocked`.
**Association algorithm:**

1. At start, store `executions.baseSha` (`git rev-parse HEAD`).
2. At completion, read `executions.headSha`; if different, `git rev-list baseSha..headSha` yields the new commits; upsert each into `commits` with `taskId`/`executionId` and files (`git show --name-only --format=`).
3. If `headSha === baseSha`, record `git status --porcelain`; uncommitted changes are attached to the execution as a warning.
4. A completed TODO with no commit is an intervention (`commit_missing`) under `opencode_managed`; under `factory_managed`, stage and commit only when the tree is non-empty and the completion marker is present; under `human_approval`, always intervene.
5. Never amend, reset, or force-push. All git commands use `spawn` with argv arrays (no shell).
6. If `baseSha` is unknown or no longer an ancestor (rebase/force-push), fall back to `git log --since=<execution.startedAt>` and record the ambiguity on the execution.
7. `factory_managed` requires a clean working tree **before** the execution; if dirty, create an intervention instead of committing user changes.

- **Worktrees:** utility implemented and tested but not used by default (one execution per project; no concurrent writers). Documented as the extension point for multi-worker execution.

---

## 10. Completion Detection and Review

### 10.1 Completion detector (`orchestration/completion.ts`)

Signals, in priority order:

1. **Explicit marker** in the TODO file: `<!-- factory:status: complete -->`, `factory:\s*status:\s*complete`, or a `**DONE**` status marker on the task's own line.
2. **Structured output marker** in execution output: `FACTORY_TASK_COMPLETE` (only when configured).
3. **Checkbox heuristic** (secondary): no unchecked `- [ ]` and at least one checked `- [x]` or `**DONE**`.
4. **Missing TODO file:** treat as `blocked` with `todo_missing`; never as complete.
5. If none of the above: **incomplete**. Never auto-complete ambiguous work.

Gates after completion:
- If review policy applies and review has not approved → not final.
- If verification policy is `required` and required suites have not passed → not final.

The continuation prompt always instructs the agent to write the marker. The detector's conservative default is documented in the dashboard so users understand why a task stays active.

### 10.2 Review

- `review.begin` creates a review execution with template `review`, records a `reviews` row (`outcome: pending`, cycle = task.reviewCount + 1), and stores `reviewOfExecutionId`.
- On completion, parse `STATUS: approved|changes_requested`; store feedback.
- `changes_requested` feeds feedback into the next `continue` prompt and increments the cycle; at `maxReviews` the task becomes `blocked`.
- `disabled` policy skips review entirely; `always`, `selected` (task flag), `labeled` (path contains `review`), and `on_request` (manual) are supported.

`review` surface:

```ts
review.begin(project, task, execution): Promise<{ reviewId: string; executionId: string }>
review.latest(taskId): Promise<Review | null>
review.latestFeedback(taskId): Promise<string | null>
```

If the review execution fails or crashes, the review row becomes `error`; `onReviewing` blocks the task and creates an intervention. The review service subscribes to `execution.finished`, parses the review output (`STATUS:`/`FEEDBACK:`), and updates `reviews.outcome`/`feedback`. Reviews never run more than `maxReviews` cycles.

---

## 11. API and WebSocket Contract

### 11.1 REST (versioned prefix `/api/v1`)

```
GET    /api/v1/health
GET    /api/v1/system/status
POST   /api/v1/system/pause
POST   /api/v1/system/resume
POST   /api/v1/system/stop-executions
GET    /api/v1/snapshot                 # full dashboard state + seq

GET    /api/v1/projects
POST   /api/v1/projects
GET    /api/v1/projects/:id
PATCH  /api/v1/projects/:id
DELETE /api/v1/projects/:id
POST   /api/v1/projects/:id/inspect
POST   /api/v1/projects/:id/start
POST   /api/v1/projects/:id/pause
POST   /api/v1/projects/:id/resume
POST   /api/v1/projects/:id/stop-execution
POST   /api/v1/projects/:id/maintenance/enable
POST   /api/v1/projects/:id/maintenance/disable

GET    /api/v1/projects/:id/tasks
POST   /api/v1/projects/:id/tasks
PATCH  /api/v1/tasks/:id
POST   /api/v1/tasks/:id/retry
POST   /api/v1/tasks/:id/skip
POST   /api/v1/tasks/:id/reopen
POST   /api/v1/tasks/reorder

GET    /api/v1/executions
GET    /api/v1/executions/:id
GET    /api/v1/executions/:id/events?after=<seq>
GET    /api/v1/executions/:id/output      # tail from log file
POST   /api/v1/executions/:id/stop

GET    /api/v1/models
POST   /api/v1/models
PATCH  /api/v1/models/:id
DELETE /api/v1/models/:id
POST   /api/v1/models/discover
GET    /api/v1/providers
POST   /api/v1/providers
PATCH  /api/v1/providers/:id

GET    /api/v1/projects/:id/verification
GET    /api/v1/projects/:id/verification/history
POST   /api/v1/projects/:id/verification/run
GET    /api/v1/verification/:id

GET    /api/v1/interventions
POST   /api/v1/interventions/:id/resolve

GET    /api/v1/maintenance
POST   /api/v1/maintenance
PATCH  /api/v1/maintenance/:id
POST   /api/v1/maintenance/:id/run
```

`GET /api/v1/snapshot` returns the authoritative dashboard state, capped:

```ts
{
  seq: number,                        // bus sequence at snapshot time
  system: { running: boolean; paused: boolean },
  projects: Project[],
  tasksByProject: Record<string, Task[]>,
  executions: Execution[],            // recent (limit) + all active
  latestVerificationByProject: Record<string, VerificationRun & { results: VerificationResult[] }>,
  models: Model[],
  providers: Provider[],
  interventions: Intervention[],      // open
  commits: Commit[]                   // recent, capped
}
```

Build the snapshot with the synchronous better-sqlite3 API so capture and serialization do not interleave with event emission; capture `seq = bus.getSeq()` at the start and include it.

### 11.2 Route behavior

- All bodies are Zod-validated; unknown fields are rejected.
- Errors are `{ error: string, code: string }` with 4xx for validation/conflict and 5xx for internal failures.
- `POST /projects/:id/pause` sets `paused` (idempotent); `resume` sets `idle` only from `paused`; `start` wakes a `finished`/`idle` project.
- `PATCH /tasks/:id` may change `status` only through the same transition rules used by the reconciler.
- `POST /executions/:id/stop` aborts the child and marks it `stopped`; it never deletes records.
- `POST /system/pause` stops the reconciler and sets all non-terminal projects `paused`; `resume` restores them to `idle`.
- `POST /system/stop-executions` aborts all active children, marks executions `stopped`, and leaves projects `idle` (not paused).
- `POST /models/discover` returns `{ discovered, updated, reason? }`; manual catalog entries are never deleted.
- `POST /verification/run` creates a run and returns its ID; it does not block.

---

### 11.3 WebSocket `/ws`

- Server → client envelopes: `{ id, seq, type, ts, projectId?, entityId?, payload }`.
- Client sends `{ type: 'subscribe', payload: { topics: ['projects','executions','verification','models','interventions'] } }` and `{ type: 'ping' }`.
- Events: `project.state.changed`, `task.state.changed`, `execution.started`, `execution.output`, `execution.event`, `execution.finished`, `verification.started`, `verification.finished`, `model.status.changed`, `provider.status.changed`, `commit.created`, `intervention.created`, `system.status.changed`.
- **Reconciliation:** on reconnect, the dashboard fetches `/api/v1/snapshot` (authoritative) and sets `lastSeq = snapshot.seq` **unconditionally** (even if lower after a server restart). Any incoming event with `seq <= lastSeq` is ignored; a gap (`seq > lastSeq + 1`) forces another snapshot. The server does not replay arbitrarily old events; the snapshot is the source of truth.
- `execution.output` is only broadcast when both `executions.streamingEnabled` and `project.config.streamingEnabled` are true; status events always flow.

---

## 12. Dashboard (React)

### 12.1 Data flow

1. Mount → `GET /api/v1/snapshot` → seed React Query caches and `lastSeq`.
2. Open WS → subscribe → apply deltas.
3. Deltas `invalidateQueries` for list scopes and patch the live-output store.
4. Reconnect or gap → refetch snapshot.

```ts
function applyEvent(qc: QueryClient, live: LiveStore, msg: WsEnvelope) {
  if (msg.seq <= lastSeq) return;                 // duplicate
  if (msg.seq !== lastSeq + 1) { void resync(); return; }
  lastSeq = msg.seq;

  switch (msg.type) {
    case 'execution.output':
      live.append(msg.entityId!, (msg.payload as any).chunk); break;
    case 'execution.started':
    case 'execution.finished':
      qc.invalidateQueries({ queryKey: ['executions'] });
      qc.invalidateQueries({ queryKey: ['project', msg.projectId] }); break;
    case 'project.state.changed':
    case 'task.state.changed':
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['project', msg.projectId] }); break;
    case 'verification.started':
    case 'verification.finished':
      qc.invalidateQueries({ queryKey: ['verification', msg.projectId] }); break;
    case 'intervention.created':
      qc.invalidateQueries({ queryKey: ['interventions'] }); break;
    case 'model.status.changed':
    case 'provider.status.changed':
      qc.invalidateQueries({ queryKey: ['models'] }); break;
  }
}
```

The WS server broadcasts all topics in MVP; the client `subscribe` message is accepted and reserved for per-topic filtering later. Snapshot reconciliation is the fallback whenever sequencing is uncertain.

### 12.2 Pages

- **Overview:** totals (projects, active, executions, queued, blocked, failed), provider/model availability, recent activity, intervention count. Global buttons: pause/resume factory.
- **Projects:** list + register form (repo path → auto-inspect). Each card shows state, current task, queue depth, health.
- **Project:** state, current task, queue (reorderable), completed, maintenance jobs, test health, recent commits, execution history, per-project controls (start/pause/resume/stop execution/skip/retry).
- **Executions:** list, detail with live output toggle, event log, model/provider, elapsed, exit info, commit association.
- **Models:** providers and models; enable/disable, priority, availability, concurrency, last success/failure; discover; manual add/edit.
- **Verification:** latest run, per-suite results, stale indicators, history, run-now.
- **Interventions:** open queue with reason, resolve actions (approve/reject/retry/skip/edit instructions/change model/resume/pause/abandon).
- **Settings:** timeouts, retention, defaults.

### 12.3 Live output

- `liveOutput` Zustand store keyed by execution ID, capped (e.g. 5,000 lines).
- `LiveOutput` component subscribes, appends chunks, virtualizes, auto-scrolls when pinned.
- When streaming is disabled, the store is not updated; the view falls back to `GET /executions/:id/output`.

### 12.4 Legacy dashboard absorption

- The current `dashboard/` is a 3D portfolio visualization for `projects/`/`opportunities/`. Its **domain differs** from the factory's project/execution model. v2 **retires its operational role** rather than merging incompatible data models:
  1. Build the new dashboard in Phase 7. Keep `npm start` unchanged through Phase 6; add `npm run factory` alongside it.
  2. Switch `npm start` to the factory in **one dedicated commit**; document the one-line revert (`"start": "cd dashboard && node server.cjs"`).
  3. Move `dashboard/` with `git mv dashboard archive/dashboard-3d/` (history preserved) and record the retirement in `STRATEGY.md`.
  4. Keep `web/` untouched (static portfolio site, separate concern).
  5. Optional: add a read-only "Portfolio" page later that loads the legacy filesystem JSON. Not in MVP; documented as an extension so nothing is silently discarded without a record.

---

## 13. Recovery, Signals, and Scheduling

### 13.1 Startup sequence (`main.ts`)

1. Validate env (Zod).
2. Open DB, enable WAL/foreign keys, run migrations.
3. `recover()`:
   - Mark executions in `starting`/`running` as `crashed`; before marking, if the stored `pid` is still alive, send `SIGTERM` to its process group and `SIGKILL` after 5 s (orphan cleanup).
   - Reset projects in transient states (`preparing`,`checking`,`reviewing`,`verifying`,`committing`,`advancing`) to `idle`, clearing `currentExecutionId`/`currentVerificationRunId` (no live process in v1 single process).
   - Mark `reviews` left `pending` and `verification_runs` left `running` as `error`/`failed` (`interrupted`); the reconciler will retry or block per policy.
   - Reset tasks in transient statuses to `pending`/`failed` consistently with their project.
   - `reconcileConcurrency()`.
4. Register signal handlers (`SIGINT`, `SIGTERM`): stop accepting work, abort active executions, mark them `crashed`, release slots, close DB, exit.
5. Start the reconciler, maintenance scheduler, and HTTP server.

### 13.2 Maintenance scheduler

- Runs every 60 s.
- For projects in `idle`/`finished` with **no pending TODO tasks**, selects an eligible maintenance job:
  - `schedule = on_idle` and `lastRunAt` older than `cooldownMinutes`, or
  - cron expression matches and cooldown elapsed.
- Creates a maintenance task, wakes the project, and limits by `maxExecutions`.
- Implementation work always takes priority: if a pending TODO exists, maintenance is skipped.
- Every 5 minutes, blocked projects with only a `no_available_model` intervention are re-checked; if a model is selectable, the project returns to `idle` and the intervention auto-resolves.

### 13.3 Retention and cleanup

- `execution_events` rows are coalesced (≤1 stdout event per 250 ms per execution) and pruned after `EVENT_RETENTION_DAYS` (default 14) or when a project exceeds `MAX_EVENTS_PER_PROJECT` (default 100k, oldest first).
- Raw log files under `data/logs/executions/` are pruned after `LOG_RETENTION_DAYS` (default 14) or when a project exceeds `MAX_LOG_BYTES` (default 2 GB); the newest execution logs are always retained.
- `audit_events` and `project_knowledge` are pruned by age/cap.
- Cleanup runs daily in the maintenance scheduler.

### 13.4 Retry/backoff

- Execution failures increment `tasks.failureCount`, reset on success; exponential backoff is applied to infrastructure failures (the selector's cooldowns), while coding errors go straight back to `PREPARING` with feedback.
- At the configured cap, the task is `blocked` and an intervention is created.

### 13.5 Intervention resolution

Resolving an intervention runs the chosen action, then wakes the project:

- `retry`: task `pending`, project `idle`.
- `skip`: task `skipped`, project `idle`.
- `abandon`: task `failed`, project `idle`.
- `edit_instructions` / `change_model`: persist the change, task `pending`, project `idle`.
- `approve` (commit/approval gates): continue to `advancing`.
- `pause`: project `paused`; `resume`: project `idle`.

Every resolution is written to `audit_events` and broadcast.

---

## 14. Security

- Bind `127.0.0.1` by default (`HOST` env opts in to wider binding); no auth in v1 because it is localhost-only, documented explicitly.
- Child processes receive a **sanitized env** (`PATH`, `HOME`, `LANG`, `TERM`, `SHELL`, `TMPDIR`, XDG vars, plus project `env`). Provider credentials are managed by OpenCode's own auth/config store; the factory never holds or forwards them.
- The DB stores no plaintext secrets. `providers.config` is scrubbed of `apiKey`, `token`, `secret`, and `Authorization` keys during discovery; auth stays in OpenCode's store.
- Project `config.env` is for build tooling only; keys matching the secret denylist are rejected at registration and redacted from logs.
- Log redaction: the log writer and event persist path apply a regex for `*_API_KEY`, `*_TOKEN`, `*_SECRET`, `Authorization:`.
- Process timeouts and process-group kill; logs rotate (cap per execution + retention) so disk use stays bounded.
- Destructive git operations are disabled unless explicitly configured; `factory_managed` commits require the completion marker and a clean policy; `human_approval` creates an intervention.
- `audit_events` records transitions, execution starts/stops, model changes, and interventions.

---

## 15. Testing Strategy

- **Unit (Vitest):**
  - Transition table completeness; invalid transitions rejected.
  - `selectNextWork` ordering (todo before maintenance; skips paused/completed).
  - Selector reservation under concurrency and release idempotency; `reconcileConcurrency`.
  - Error classification matrix.
  - Completion detector: marker, checkbox heuristic, ambiguity, caps.
  - Verification `inputHash` stability and invalidation on file/config change.
  - Prompt rendering: conditionals/loops, marker instruction present.
- **Integration:** fake `IOpenCodeAdapter` drives scenarios A–G against a temp SQLite DB:
  - A: two continuations then completion, commit association, advance.
  - B: review finds a problem, feedback loops once, approval, advance.
  - C: selector returns model A, adapter fails with a provider outage, selector returns model B, execution completes.
  - D: verification detects vitest/tsc, passes, source change makes suites stale, rerun reuses unaffected suites.
  - E: restart recovery reports no active executions, no duplicate starts, concurrency reconciled.
  - F: empty TODO queue runs maintenance; adding a TODO preempts maintenance.
  - G: streaming toggle suppresses `execution.output` events but keeps state events.
- **Manual smoke:** `npm run factory`, register a scratch repo, add two TODO files, watch the queue advance.

---

## 16. Milestones and Acceptance Criteria

Each milestone ends with a runnable system, a migration, a test pass, and a commit.

### Phase 0 — Reconnaissance (1 day)
- Probe `opencode run --help`, `opencode models`, `opencode auth list` (or equivalent), and `opencode serve --help`; record flags for model selection, session reuse, prompt delivery (argv/stdin/file), structured output, and the auth store location.
- Verify `opencode run --model <id> "print OK"` in a temp repo; verify a long prompt via stdin if supported.
- Decide `OPENCODE_ADAPTER` default (`cli`) and whether `http` is viable; record `PROMPT_MODE`.
- Acceptance: `scripts/probe-opencode.ts` runs and prints the supported surface; findings are written to `docs/opencode-probe.md`.

### Phase 1 — Foundation (2–3 days)
- `factory/` npm workspace, TS config, Fastify, Zod env, Drizzle schema + migration, shared enums, project registration + inspection.
- Acceptance: `POST /api/v1/projects` with a temp git repo returns the project with detected language/tooling; `GET /api/v1/snapshot` returns it.

### Phase 2 — Queue and State Machine (2–3 days)
- Task CRUD/reorder, persisted selection, transition table + audit, reconciler with `idle/selecting/preparing` handlers, wake on task add, fake execution path.
- Acceptance: two TODOs move `idle → selecting → preparing`; a paused task is skipped; selection persists across restart.

### Phase 3 — Execution (3–4 days)
- CLI adapter, ExecutionService/Monitor, EventBus, `executing/checking` handlers, prompt builder, completion detector, WS events.
- Acceptance: scenario A passes with the fake adapter and with a real `opencode run` on a scratch repo; no duplicate execution on restart.

### Phase 4 — Models (2 days)
- Catalog CRUD, discovery (best-effort), selector with reservation/release, classification, failover, concurrency reconciliation.
- Acceptance: scenario C passes; provider concurrency returns to 0 after terminal paths; restart recomputes counts.

### Phase 5 — Verification (3 days)
- Detector (TS/Python argv suites), async runner, cache/input hash, summary injection, `verifying` handler.
- Acceptance: scenario D passes for a TS and a Python fixture; unchanged inputs reuse results; changed files invalidate.

### Phase 6 — Git, Completion, Review (3 days)
- Commit association, commit policies, completion gates, review loop, `committing/advancing`, `blocked` interventions.
- Acceptance: scenarios A, B, and the commit-policy variants pass; a blocked task creates an intervention.

### Phase 7 — Dashboard (4 days)
- React app, snapshot + WS deltas, Overview/Projects/Project/Executions/Models/Verification/Interventions/Settings, live output, reconnect.
- Acceptance: scenario G passes; `npm start` serves the new dashboard; legacy `dashboard/` archived with a note.

### Phase 8 — Hardening (3 days)
- Signal handling, startup recovery, maintenance scheduler, audit log, retention, security review, overnight simulation.
- Acceptance: scenarios E and F pass; a forced restart during an execution produces no duplicate start or commit; logs are redacted.

**Definition of done:** all seven scenarios pass; `factory:test` is green; each completed task has a recorded commit; an overnight run with one simulated provider outage completes without human input.

---

## 17. Risks and Mitigations

| Risk | Mitigation |
|------|------------|
| OpenCode CLI flags differ from assumptions | Phase 0 probe; adapter falls back to plain positional prompt; session reuse is optional |
| OpenCode SDK/HTTP unavailable | CLI is the default; HTTP is opt-in and falls back |
| Long executions exceed a process watchdog | Signal handling marks `crashed`, releases slots, recovery resumes; timeout configurable. In the OpenCode-hosted dev environment a ~6-minute watchdog may kill long runs, so overnight tests run outside it |
| Model slot leaks | Release on every terminal path + `slotReleased` guard + startup recomputation from active executions |
| False completion | Explicit marker primary; ambiguity never auto-completes; hard continuation cap → block |
| Verification flakiness | Conservative input hash; manual rerun; no silent reuse after changes |
| SQLite contention | WAL, `busy_timeout`, small transactions, batched event inserts |
| Dashboard event gaps | Sequenced envelopes + snapshot reconciliation on gap/reconnect |
| Accidental destructive git | Default `opencode_managed`; factory commits opt-in; human approval policy |
| Scope creep | Each milestone ends runnable; later features (worktrees, multi-machine, knowledge retrieval) are explicitly deferred |

---

## 18. Immediate Next Steps

1. Create `factory/` with `package.json` workspaces and `tsconfig.base.json`.
2. Implement `packages/shared` enums/types and `db/schema.ts`; generate the first migration.
3. Implement Phase 0 probe; record the OpenCode CLI surface.
4. Implement project registration + inspection and `GET /api/v1/snapshot`.
5. Implement the transition table, reconciler skeleton, and task CRUD.
6. Proceed Phase 3 with the fake adapter and scenario A, then wire the real CLI adapter.

Start:

```bash
cd /home/me/bizagent
mkdir -p factory/apps/backend factory/apps/dashboard factory/packages/shared
cd factory && npm init -y
# add workspaces, install deps, then follow Phase 0
```
