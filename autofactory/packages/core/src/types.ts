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
  status: z.enum(['draft', 'active', 'blocked', 'awaiting', 'achieved', 'abandoned']),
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
