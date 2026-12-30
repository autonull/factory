/*
contracts.ts — contract locks and project ceilings.

Project ceilings (`maxAutonomy`, `push`) bound the effective policy.
Agent proposals may not weaken the contract: removed acceptance criteria,
raised budget limits, newly enabled grants, or raised ceilings.
*/

export type AutonomyLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5'

const LEVELS: AutonomyLevel[] = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5']

export function autonomyRank(level: string): number {
  return LEVELS.indexOf(level as AutonomyLevel)
}

export function clampAutonomy(level: AutonomyLevel, max?: string): AutonomyLevel {
  if (!max) return level
  const maxRank = autonomyRank(max)
  if (maxRank < 0) return level
  return autonomyRank(level) > maxRank ? (max as AutonomyLevel) : level
}

export function checkContractChange(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const violations: string[] = []

  if (Array.isArray(before.acceptance) && 'acceptance' in after) {
    if (!Array.isArray(after.acceptance)) {
      violations.push('acceptance removed')
    } else {
      const afterKeys = new Set(after.acceptance.map((c) => JSON.stringify(c)))
      for (const criterion of before.acceptance) {
        if (!afterKeys.has(JSON.stringify(criterion))) {
          violations.push(`acceptance criterion removed or weakened: ${JSON.stringify(criterion)}`)
        }
      }
    }
  }

  if (
    before.budget &&
    typeof before.budget === 'object' &&
    after.budget &&
    typeof after.budget === 'object'
  ) {
    const b = before.budget as Record<string, unknown>
    const a = after.budget as Record<string, unknown>
    for (const key of ['maxUsd', 'maxTokens', 'maxWallclockSec']) {
      if (typeof b[key] === 'number') {
        if (typeof a[key] !== 'number' || a[key] > b[key]) {
          violations.push(`budget ${key} increased or removed`)
        }
      }
    }
    if (
      b.onExhaustion === 'stop' &&
      typeof a.onExhaustion === 'string' &&
      a.onExhaustion !== 'stop'
    ) {
      violations.push('budget onExhaustion weakened')
    }
  }

  if (before.grants && typeof before.grants === 'object' && after.grants && typeof after.grants === 'object') {
    const beforeGrants = before.grants as Record<string, { enabled?: boolean } | undefined>
    const afterGrants = after.grants as Record<string, { enabled?: boolean } | undefined>
    for (const [cap, grant] of Object.entries(afterGrants)) {
      if (grant?.enabled === true && beforeGrants[cap]?.enabled !== true) {
        violations.push(`grant enabled: ${cap}`)
      }
    }
  }

  if (typeof before.maxAutonomy === 'string' && typeof after.maxAutonomy === 'string') {
    if (autonomyRank(after.maxAutonomy) > autonomyRank(before.maxAutonomy)) {
      violations.push('maxAutonomy raised')
    }
  }

  if (after.push === true && before.push !== true) {
    violations.push('push cannot be enabled by an agent')
  }

  return violations
}
