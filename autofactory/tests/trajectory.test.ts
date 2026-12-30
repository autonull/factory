import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import {
  newArtifact,
  newDecision,
  newFeedback,
  newFlowRun,
  newObjective,
  newObservation,
  newProject,
  newProposal,
  newStepRun,
  newUsage,
} from '../packages/core/src/types.js'
import { buildTrajectorySummary } from '../packages/core/src/trajectory.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-trajectory-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('buildTrajectorySummary', () => {
  it('aggregates runs, steps, observations, decisions, usage and artifacts', () => {
    const store = new FileStore(path.join(root, 'data'))
    store.writeProject(newProject('proj', 'Proj', path.join(root, 'repo')))
    store.writeObjective('proj', newObjective('proj', 'obj', 'Obj', 'obj', { status: 'achieved' }))

    const run = { ...newFlowRun('obj', 'verify', 'run-1'), status: 'completed' as const, startedAt: '2026-01-01T00:00:00.000Z', completedAt: '2026-01-01T00:00:02.000Z' }
    store.writeFlowRun('proj', 'obj', run)
    store.writeStepRun('proj', 'obj', 'run-1', { ...newStepRun('run-1', 'lm-1', 'lm'), status: 'completed' })
    store.writeStepRun('proj', 'obj', 'run-1', { ...newStepRun('run-1', 'probe-1', 'probe'), status: 'failed' })

    store.appendObservation('proj', 'obj', newObservation('run-1', 'plan.progress', 'measured', 'step', { output: { complete: true } }))
    store.appendObservation('proj', 'obj', newObservation('run-1', 'plan.progress', 'measured', 'step', { output: { complete: false } }))
    store.appendDecision('proj', 'obj', newDecision('run-1', 'replan', 'try again', 'agent'))
    store.appendUsage('proj', 'obj', newUsage('run-1', 'fake/m', { tokens: 100, seconds: 2, usd: 0.5 }))
    store.appendUsage('proj', 'obj', newUsage('run-1', 'fake/m', { tokens: 50, seconds: 1, usd: 0.5 }))
    store.appendProposal('proj', 'obj', newProposal('run-1', 'dial', 'agent'))
    store.appendArtifact('proj', 'obj', newArtifact('run-1', 'log', '/tmp/a.log', { durable: false }))
    store.appendArtifact('proj', 'obj', newArtifact('run-1', 'screenshot', '/repo/a.png', { durable: true }))
    store.appendFeedback('proj', 'obj', newFeedback('voluntary', 'review', { verdict: 'accept' }))

    const summary = buildTrajectorySummary(store, 'proj', 'obj')
    expect(summary.status).toBe('achieved')
    expect(summary.attempts).toBe(1)
    expect(summary.runs).toHaveLength(1)
    expect(summary.runs[0].durationMs).toBe(2000)
    expect(summary.runs[0].steps).toEqual({ total: 2, completed: 1, failed: 1, pending: 0, running: 0 })
    expect(summary.observations.total).toBe(2)
    expect(summary.observations.byProbe['plan.progress']).toBe(2)
    expect(summary.observations.latestByProbe['plan.progress']).toEqual({ complete: false })
    expect(summary.decisions.byType.replan).toBe(1)
    expect(summary.decisions.recent[0].reason).toBe('try again')
    expect(summary.usage).toEqual({ tokens: 150, seconds: 3, usd: 1 })
    expect(summary.proposals).toEqual({ total: 1, pending: 1, accepted: 0, rejected: 0 })
    expect(summary.artifacts).toEqual({ total: 2, durable: 1, scratch: 1 })
    expect(summary.feedback).toEqual({ total: 1, voluntary: 1, implicit: 0 })
  })
})
