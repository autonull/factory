/*
evaluation.ts — evaluate acceptance criteria from observations (TODO5 §7/M1.5).

An acceptance criterion is { probe, op, target }. The latest observation for
the named probe is located and its output compared against `target` using `op`:

  ==  strict equality
  !=  strict inequality
  >   greater than
  <   less than
  contains  string includes
  pass  the probe passed (truthy boolean scalar)

The scalar compared is taken from the observation output: exitCode (numeric
probes), complete (plan.progress), or any top-level boolean. Returns per
criterion pass/fail plus an overall `allPassed`.
*/

import { type Observation } from './types.js'

export interface AcceptanceCriterion {
  probe: string
  op: '==' | '!=' | '>' | '<' | 'contains' | 'pass'
  target: unknown
}

export interface CriterionResult {
  probe: string
  op: AcceptanceCriterion['op']
  target: unknown
  value: unknown
  passed: boolean
  observation?: string  // observation id
}

export interface Evaluation {
  allPassed: boolean
  criteria: CriterionResult[]
}

function scalarOf(
  output: Record<string, unknown>,
  op: AcceptanceCriterion['op'],
): unknown {
  // `pass` compares a boolean: prefer an explicit `passed`/`complete` flag,
  // falling back to `exitCode === 0` when only a numeric exit code exists.
  if (op === 'pass') {
    if (typeof output.passed === 'boolean') return output.passed
    if (typeof output.complete === 'boolean') return output.complete
    if (typeof output.exitCode === 'number') return output.exitCode === 0
    return undefined
  }
  // `==`/`!=`/`>`/`<`/`contains` keep the current scalar (exitCode preferred).
  if (typeof output.exitCode === 'number') return output.exitCode
  if (typeof output.complete === 'boolean') return output.complete
  if (output.passed !== undefined) return output.passed === true
  if (typeof output.done === 'number') return output.done
  if (typeof output.stdout === 'string') return output.stdout
  if (typeof output.stderr === 'string') return output.stderr
  return undefined
}

export function latestObservation(
  observations: Observation[],
  probe: string,
): Observation | undefined {
  let latest: Observation | undefined
  for (const obs of observations) {
    if (obs.probe === probe) {
      if (!latest || obs.at > latest.at) latest = obs
    }
  }
  return latest
}

function compare(op: AcceptanceCriterion['op'], value: unknown, target: unknown): boolean {
  switch (op) {
    case '==': return value === target
    case '!=': return value !== target
    case '>': return typeof value === 'number' && typeof target === 'number' && value > target
    case '<': return typeof value === 'number' && typeof target === 'number' && value < target
    case 'contains': return typeof value === 'string' && typeof target === 'string' && value.includes(target)
    case 'pass': return value === true
  }
}

export function evaluateAcceptance(
  criteria: AcceptanceCriterion[],
  observations: Observation[],
): Evaluation {
  const results: CriterionResult[] = []
  for (const c of criteria) {
    const obs = latestObservation(observations, c.probe)
    const value = obs ? scalarOf(obs.output ?? {}, c.op) : undefined
    const passed = compare(c.op, value, c.target)
    results.push({ probe: c.probe, op: c.op, target: c.target, value, passed, observation: obs?.id })
  }
  return { allPassed: results.every((r) => r.passed), criteria: results }
}

export function objectiveStatus(evaluation: Evaluation): 'achieved' | 'failed' {
  return evaluation.allPassed ? 'achieved' : 'failed'
}
