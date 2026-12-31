import { z } from 'zod'

export const schemaVersion = 2

// A kebab-case slug, matching the workspace naming convention.
export const Id = z.string().min(1).refine(
  (v) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v),
  { message: 'id must be a kebab-case slug' },
)

export const now = () => new Date().toISOString()

export const ProjectSchema = z.object({
  id: Id,
  name: z.string().min(1),
  repoPath: z.string().min(1),
  dataDir: z.string().optional(),
  controlModelId: z.string().optional(),
  maxAutonomy: z.enum(['L0', 'L1', 'L2', 'L3', 'L4', 'L5']).optional(),
  push: z.boolean().optional(),
  artifacts: z.object({
    dir: z.string().optional(),
    retentionDays: z.number().int().positive().optional(),
  }).optional(),
  created: z.string().datetime(),
  updated: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Project = z.infer<typeof ProjectSchema>

export const BudgetSchema = z.object({
  maxUsd: z.number().positive().optional(),
  maxTokens: z.number().positive().optional(),
  maxWallclockSec: z.number().positive().optional(),
  onExhaustion: z.enum(['pause', 'stop', 'escalate']),
})
export type Budget = z.infer<typeof BudgetSchema>

export const defaultBudget: Budget = { onExhaustion: 'pause' }
/* ---------- Control model / grants / dials ---------- */

export const Capability = z.enum([
  'repo.read',
  'repo.write',
  'cmd.exec',
  'git.commit',
  'git.branch',
  'git.push',
  'plan.write',
  'objective.create',
  'flow.author',
  'model.select',
  'budget.spend',
  'dial.adjust',
  'human.request',
  'artifact.publish',
])
export type Capability = z.infer<typeof Capability>

export const GrantSchema = z.object({
  enabled: z.boolean(),
  scope: z.record(z.string(), z.unknown()).optional(),
  bounds: z.record(z.string(), z.unknown()).optional(),
})
export type Grant = z.infer<typeof GrantSchema>

export const defaultGrant: Grant = { enabled: false }

export const DialSchema = z.object({
  value: z.number().int().min(0).max(2),
  bounds: z.object({ min: z.number(), max: z.number() }),
  proposeOnly: z.boolean(),
})
export type Dial = z.infer<typeof DialSchema>

export const defaultDial: Dial = { value: 0, bounds: { min: 0, max: 2 }, proposeOnly: false }

export const ControlModelSchema = z.object({
  id: Id,
  name: z.string().min(1),
  level: z.enum(['L0', 'L1', 'L2', 'L3', 'L4', 'L5']),
  grants: z.record(z.string(), GrantSchema),
  dials: z.record(z.string(), DialSchema),
  gates: z.array(z.string()),
  preset: z.boolean().default(true),
  schemaVersion: z.literal(2),
})
export type ControlModel = z.infer<typeof ControlModelSchema>

export const PolicySchema = z.object({
  grants: z.record(z.string(), GrantSchema),
  dials: z.record(z.string(), DialSchema),
  gates: z.array(z.string()),
})
export type Policy = z.infer<typeof PolicySchema>

export const ObjectiveSchema = z.object({
  id: Id,
  projectId: Id,
  title: z.string().min(1),
  statement: z.string().min(1),
  acceptance: z.array(
    z.object({
      probe: z.string(),
      op: z.enum(['==', '!=', '>', '<', 'contains', 'pass']),
      target: z.unknown(),
      reviewRequired: z.boolean().optional(),
    }),
  ),
  budget: BudgetSchema,
  autonomy: z.enum(['L0', 'L1', 'L2', 'L3', 'L4', 'L5']),
  status: z.enum(['draft', 'active', 'blocked', 'awaiting', 'achieved', 'failed', 'abandoned']),
  planPath: z.string().optional(),
  prompt: z.string().optional(),
  routingMode: z.enum(['priority', 'frugal', 'balanced', 'quality']).optional(),
  qualityFloor: z.number().min(0).max(100).optional(),
  maxIterations: z.number().int().positive().optional(),
  maxAttempts: z.number().int().positive().optional(),
  autonomyPreset: z.enum(['interactive', 'balanced', 'flow', 'overnight']).optional(),
  sessionId: z.string().optional(),
  sessionDispatch: z.enum(['continue', 'fresh', 'fork']).optional(),
  deadline: z.string().optional(),
  created: z.string().datetime(),
  updated: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Objective = z.infer<typeof ObjectiveSchema>

export const FlowDefSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string().optional(),
  steps: z
    .array(
      z.object({
        id: Id,
        type: z.enum(['probe', 'gate', 'emit', 'cmd', 'lm', 'human']),
        name: z.string().optional(),
        config: z.record(z.string(), z.unknown()),
      }),
    )
    .nonempty('a flow needs at least one step'),
})
export type FlowDef = z.infer<typeof FlowDefSchema>
export type FlowStep = FlowDef['steps'][number]

export const FlowRunSchema = z.object({
  id: Id,
  objectiveId: Id,
  flowDefId: Id,
  status: z.enum([
    'pending',
    'running',
    'paused',
    'completed',
    'failed',
    'abandoned',
  ]),
  cursor: z.string().optional(),
  variables: z.record(z.string(), z.unknown()),
  flowDef: FlowDefSchema.optional(),
  policy: PolicySchema.optional(),
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
  schemaVersion: z.literal(2),
})
export type FlowRun = z.infer<typeof FlowRunSchema>

export const StepRunSchema = z.object({
  id: Id,
  flowRunId: Id,
  stepId: Id,
  type: z.string(),
  status: z.enum(['pending', 'running', 'completed', 'failed', 'skipped']),
  input: z.record(z.string(), z.unknown()).optional(),
  output: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
  schemaVersion: z.literal(2),
})
export type StepRun = z.infer<typeof StepRunSchema>

export function defaultFlowRun(
  objectiveId: string,
  flowDefId: string,
  id?: string,
): FlowRun {
  return FlowRunSchema.parse({
    id: id ?? `run-${Date.now()}`,
    objectiveId,
    flowDefId,
    status: 'pending',
    variables: {},
    schemaVersion,
  })
}

export function defaultStepRun(flowRunId: string, stepId: string, type: string): StepRun {
  return StepRunSchema.parse({
    id: `${flowRunId}-${stepId}`,
    flowRunId,
    stepId,
    type,
    status: 'pending',
    schemaVersion,
  })
}

export function newProject(id: string, name: string, repoPath: string): Project {
  return ProjectSchema.parse({
    id,
    name,
    repoPath,
    created: now(),
    updated: now(),
    schemaVersion,
  })
}

export function newObjective(
  projectId: string,
  id: string,
  title: string,
  statement: string,
  input: Partial<Objective> = {},
): Objective {
  return ObjectiveSchema.parse({
    id,
    projectId,
    title,
    statement,
    acceptance: [],
    budget: defaultBudget,
    autonomy: 'L2',
    status: 'draft',
    created: now(),
    updated: now(),
    schemaVersion,
    ...input,
  })
}

export function newFlowDef(id: string, name: string, steps: FlowDef['steps']): FlowDef {
  return FlowDefSchema.parse({
    id,
    name,
    steps: steps.map((step) => ({ ...step, config: step.config ?? {} })),
  })
}

export function newFlowRun(objectiveId: string, flowDefId: string, id?: string): FlowRun {
  return defaultFlowRun(objectiveId, flowDefId, id)
}

export function newStepRun(flowRunId: string, stepId: string, type: string): StepRun {
  return defaultStepRun(flowRunId, stepId, type)
}


export function defaultControlModel(
  id: string,
  name: string,
  level: ControlModel['level'],
): ControlModel {
  return ControlModelSchema.parse({
    id,
    name,
    level,
    grants: {},
    dials: {},
    gates: [],
    preset: true,
    schemaVersion,
  })
}

export function newControlModel(
  id: string,
  name: string,
  level: ControlModel['level'],
  input: Partial<ControlModel> = {},
): ControlModel {
  return ControlModelSchema.parse({
    id,
    name,
    level,
    grants: {},
    dials: {},
    gates: [],
    preset: true,
    schemaVersion,
    ...input,
  })
}

/* ---------- Observation / Decision / Proposal / Artifact / Feedback / Usage ---------- */

export const ObservationSchema = z.object({
  id: Id,
  flowRunId: Id.optional(),
  probe: z.string(),
  evidenceClass: z.enum([
    'measured',
    'observed',
    'hypothesized',
    'asserted',
  ]),
  source: z.string(),
  output: z.record(z.string(), z.unknown()).optional(),
  at: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Observation = z.infer<typeof ObservationSchema>

export const DecisionSchema = z.object({
  id: Id,
  flowRunId: Id.optional(),
  type: z.enum([
    'replan',
    'retry',
    'branch',
    'backtrack',
    'degrade',
    'escalate',
  ]),
  reason: z.string(),
  actor: z.enum(['user', 'agent']),
  before: z.record(z.string(), z.unknown()).optional(),
  after: z.record(z.string(), z.unknown()).optional(),
  at: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Decision = z.infer<typeof DecisionSchema>

export const ProposalSchema = z.object({
  id: Id,
  flowRunId: Id.optional(),
  kind: z.enum(['grant', 'budget', 'dial', 'flow', 'objective']),
  before: z.record(z.string(), z.unknown()).optional(),
  after: z.record(z.string(), z.unknown()).optional(),
  status: z.enum(['pending', 'accepted', 'rejected']).default('pending'),
  actor: z.enum(['user', 'agent']),
  reason: z.string().optional(),
  decidedBy: z.enum(['user', 'agent']).optional(),
  decidedAt: z.string().datetime().optional(),
  at: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Proposal = z.infer<typeof ProposalSchema>

export const ArtifactSchema = z.object({
  id: Id,
  flowRunId: Id.optional(),
  kind: z.enum(['report', 'screenshot', 'recording', 'log']),
  path: z.string(),
  durable: z.boolean().default(false),
  keep: z.boolean().default(true),
  mime: z.string().optional(),
  sizeBytes: z.number().optional(),
  retentionUntil: z.string().datetime().optional(),
  at: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Artifact = z.infer<typeof ArtifactSchema>

export const FeedbackSchema = z.object({
  id: Id,
  kind: z.enum(['voluntary', 'implicit']),
  source: z.string(),
  signal: z.record(z.string(), z.unknown()),
  at: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Feedback = z.infer<typeof FeedbackSchema>

export const UsageSchema = z.object({
  id: Id,
  flowRunId: Id.optional(),
  model: z.string(),
  tokens: z.number().optional(),
  usd: z.number().optional(),
  seconds: z.number().optional(),
  unit: z.string().default('tokens'),
  scope: z.enum(['task', 'objective', 'project']).default('objective'),
  at: z.string().datetime(),
  schemaVersion: z.literal(2),
})
export type Usage = z.infer<typeof UsageSchema>

export const ModelProfileSchema = z.object({
  // Model ids are provider/model identifiers (slashes, dots, colons), not kebab slugs.
  id: z.string().min(1),
  provider: z.string(),
  quality: z.number().min(0).max(100),
  price: z.record(z.string(), z.number()).optional(),
  enabled: z.boolean().default(true),
  priority: z.number().optional(),
  contextWindow: z.number().optional(),
  cooldownUntil: z.string().datetime().optional(),
  maxConcurrency: z.number().int().positive().default(1),
  schemaVersion: z.literal(2),
})
export type ModelProfile = z.infer<typeof ModelProfileSchema>

export function newObservation(
  flowRunId: string | undefined,
  probe: string,
  evidenceClass: Observation['evidenceClass'],
  source: string,
  input: Partial<Observation> = {},
): Observation {
  return ObservationSchema.parse({
    id: `obs-${Date.now()}`,
    flowRunId,
    probe,
    evidenceClass,
    source,
    at: now(),
    schemaVersion,
    ...input,
  })
}

export function newDecision(
  flowRunId: string | undefined,
  type: Decision['type'],
  reason: string,
  actor: Decision['actor'],
  input: Partial<Decision> = {},
): Decision {
  return DecisionSchema.parse({
    id: `dec-${Date.now()}`,
    flowRunId,
    type,
    reason,
    actor,
    at: now(),
    schemaVersion,
    ...input,
  })
}

export function newProposal(
  flowRunId: string | undefined,
  kind: Proposal['kind'],
  actor: Proposal['actor'],
  input: Partial<Proposal> = {},
): Proposal {
  return ProposalSchema.parse({
    id: `prop-${Date.now()}`,
    flowRunId,
    kind,
    actor,
    status: 'pending',
    at: now(),
    schemaVersion,
    ...input,
  })
}

export function newArtifact(
  flowRunId: string | undefined,
  kind: Artifact['kind'],
  path: string,
  input: Partial<Artifact> = {},
): Artifact {
  return ArtifactSchema.parse({
    id: `art-${Date.now()}`,
    flowRunId,
    kind,
    path,
    at: now(),
    schemaVersion,
    ...input,
  })
}

export function newFeedback(
  kind: Feedback['kind'],
  source: string,
  signal: Record<string, unknown>,
  input: Partial<Feedback> = {},
): Feedback {
  return FeedbackSchema.parse({
    id: `fb-${Date.now()}`,
    kind,
    source,
    signal,
    at: now(),
    schemaVersion,
    ...input,
  })
}

export function newUsage(
  flowRunId: string | undefined,
  model: string,
  input: Partial<Usage> = {},
): Usage {
  return UsageSchema.parse({
    id: `use-${Date.now()}`,
    flowRunId,
    model,
    at: now(),
    schemaVersion,
    ...input,
  })
}

