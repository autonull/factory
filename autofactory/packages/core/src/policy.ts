import {
  type ControlModel,
  type Dial,
  type Grant,
  type Policy,
  defaultControlModel,
  defaultDial,
  defaultGrant,
  newControlModel,
} from './types.js'

/* ---------- capability catalog ---------- */

// Grants added at each level. Levels are monotonic: each level only adds.
const levelGrants: Record<ControlModel['level'], Record<string, Grant>> = {
  L0: {
    'repo.read': { ...defaultGrant, enabled: true },
    'cmd.exec': { ...defaultGrant, enabled: true },
    'human.request': { ...defaultGrant, enabled: true },
  },
  L1: {
    'repo.read': { ...defaultGrant, enabled: true },
    'cmd.exec': { ...defaultGrant, enabled: true },
    'human.request': { ...defaultGrant, enabled: true },
  },
  L2: {
    'repo.read': { ...defaultGrant, enabled: true },
    'cmd.exec': { ...defaultGrant, enabled: true },
    'human.request': { ...defaultGrant, enabled: true },
    'repo.write': { ...defaultGrant, enabled: true },
    'git.commit': { ...defaultGrant, enabled: true },
  },
  L3: {
    'repo.read': { ...defaultGrant, enabled: true },
    'cmd.exec': { ...defaultGrant, enabled: true },
    'human.request': { ...defaultGrant, enabled: true },
    'repo.write': { ...defaultGrant, enabled: true },
    'git.commit': { ...defaultGrant, enabled: true },
    'plan.write': { ...defaultGrant, enabled: true },
  },
  L4: {
    'repo.read': { ...defaultGrant, enabled: true },
    'cmd.exec': { ...defaultGrant, enabled: true },
    'human.request': { ...defaultGrant, enabled: true },
    'repo.write': { ...defaultGrant, enabled: true },
    'git.commit': { ...defaultGrant, enabled: true },
    'git.branch': { ...defaultGrant, enabled: true },
    'plan.write': { ...defaultGrant, enabled: true },
    'objective.create': { ...defaultGrant, enabled: true },
  },
  L5: {
    'repo.read': { ...defaultGrant, enabled: true },
    'cmd.exec': { ...defaultGrant, enabled: true },
    'human.request': { ...defaultGrant, enabled: true },
    'repo.write': { ...defaultGrant, enabled: true },
    'git.commit': { ...defaultGrant, enabled: true },
    'git.branch': { ...defaultGrant, enabled: true },
    'plan.write': { ...defaultGrant, enabled: true },
    'objective.create': { ...defaultGrant, enabled: true },
    'dial.adjust': { ...defaultGrant, enabled: true },
  },
}

// git.push is explicit-approval only (default off): never in a preset.
// model.select, budget.spend, artifact.publish: user-controlled, not preset.

// Dials: rigor, exploration, oversight, thrift (visible); the rest advanced.
const levelDials: Record<
  ControlModel['level'],
  Record<string, { value: 0 | 1 | 2; proposeOnly?: boolean }>
> = {
  L0: { rigor: { value: 2 }, exploration: { value: 0 }, oversight: { value: 2 }, thrift: { value: 1 } },
  L1: { rigor: { value: 1 }, exploration: { value: 0 }, oversight: { value: 2 }, thrift: { value: 1 } },
  L2: { rigor: { value: 1 }, exploration: { value: 0 }, oversight: { value: 1 }, thrift: { value: 1 } },
  L3: { rigor: { value: 1 }, exploration: { value: 1 }, oversight: { value: 1 }, thrift: { value: 1 } },
  L4: { rigor: { value: 0 }, exploration: { value: 1 }, oversight: { value: 0 }, thrift: { value: 1 } },
  L5: { rigor: { value: 0 }, exploration: { value: 1 }, oversight: { value: 0 }, thrift: { value: 0 } },
}

const levelGates: Record<ControlModel['level'], string[]> = {
  L0: ['human-authors-flow'],
  L1: ['human-commits'],
  L2: ['plan-edits', 'risky-cmd'],
  L3: ['plan', 'commit', 'spend'],
  L4: ['observe-only', 'exceptions-escalate'],
  L5: ['out-of-policy-only'],
}

/* ---------- named presets (dial overrides) ---------- */

export const PRESETS = {
  interactive: {
    rigor: 2,
    exploration: 0,
    oversight: 2,
    thrift: 1,
  },
  balanced: {
    rigor: 1,
    exploration: 1,
    oversight: 1,
    thrift: 1,
  },
  flow: {
    rigor: 0,
    exploration: 1,
    oversight: 0,
    thrift: 1,
  },
  overnight: {
    rigor: 2,
    exploration: 0,
    oversight: 1,
    thrift: 0,
  },
} as const

export type PresetName = keyof typeof PRESETS

/* ---------- compilation: level -> control model ---------- */

function toGrants(partial: Record<string, Grant>): Record<string, Grant> {
  const grants: Record<string, Grant> = {}
  for (const [cap, grant] of Object.entries(partial)) {
    grants[cap] = { ...defaultGrant, ...grant }
  }
  return grants
}

function toDials(
  partial: Record<string, { value: 0 | 1 | 2; proposeOnly?: boolean }>,
): Record<string, Dial> {
  const dials: Record<string, Dial> = {}
  for (const [name, d] of Object.entries(partial)) {
    dials[name] = { ...defaultDial, value: d.value, proposeOnly: d.proposeOnly ?? false }
  }
  return dials
}

export function requiredProbesForRigor(rigor: number | undefined): string[] {
  if (rigor === undefined) return []
  if (rigor >= 2) return ['typecheck', 'test', 'lint']
  if (rigor === 1) return ['typecheck', 'test']
  return []
}

export function gatesForOversight(oversight: number | undefined): string[] {
  if (oversight === undefined) return []
  if (oversight >= 2) return ['human-approval']
  if (oversight === 1) return ['review-required']
  return []
}

export function compileControlModel(
  id: string,
  name: string,
  level: ControlModel['level'],
  preset?: PresetName,
): ControlModel {
  const grants = toGrants(levelGrants[level])
  const dials = toDials(levelDials[level])
  if (preset) {
    const overrides = PRESETS[preset]
    for (const [name, value] of Object.entries(overrides)) {
      dials[name] = { ...dials[name], value }
    }
  }
  const gates = [
    ...new Set([
      ...(levelGates[level] ?? []),
      ...gatesForOversight(dials.oversight?.value),
    ]),
  ]
  return newControlModel(id, name, level, {
    grants,
    dials,
    gates,
  })
}

/* ---------- authorization ---------- */

export function scopeMatches(scope: Record<string, unknown> | undefined, resource: string): boolean {
  if (!scope) return true
  const paths = scope.paths
  if (paths && Array.isArray(paths)) {
    const ok = (paths as string[]).some((p) => resource === p || resource.startsWith(p + '/'))
    if (!ok) return false
  }
  const globs = scope.globs
  if (globs && Array.isArray(globs)) {
    // picomatch-style globs are deferred; treat as literal prefix match in v1
    const ok = (globs as string[]).some((g) => resource === g || resource.startsWith(g + '/'))
    if (!ok) return false
  }
  return true
}

export function commandsAllowed(scope: Record<string, unknown> | undefined, command: string): boolean {
  if (!scope) return true
  const allowlist = scope.commands
  if (allowlist && Array.isArray(allowlist)) {
    return (allowlist as string[]).includes(command)
  }
  return true
}

/**
 * Authorize an action for a grant on a resource.
 * action: 'read' | 'write' | 'exec' | 'commit' | 'branch' | 'push' | ...
 * resource: path or command string depending on capability.
 */
export function authorize(
  grant: Grant | undefined,
  action: string,
  resource: string,
): { allowed: boolean; reason?: string } {
  if (!grant || !grant.enabled) {
    return { allowed: false, reason: 'grant not enabled' }
  }
  switch (action) {
    case 'read':
    case 'write': {
      if (!scopeMatches(grant.scope, resource)) {
        return { allowed: false, reason: 'path outside grant scope' }
      }
      if (action === 'write' && grant.scope && 'readOnly' in grant.scope && grant.scope.readOnly === true) {
        return { allowed: false, reason: 'grant is read-only' }
      }
      return { allowed: true }
    }
    case 'exec': {
      const cmd = resource.split(' ')[0]
      if (!commandsAllowed(grant.scope, cmd)) {
        return { allowed: false, reason: 'command not in allowlist' }
      }
      return { allowed: true }
    }
    default:
      return { allowed: true }
  }
}

/* ---------- effective policy: global -> project -> objective ---------- */

function mergeGrants(
  base: Record<string, Grant>,
  override: Record<string, Grant>,
): Record<string, Grant> {
  const out: Record<string, Grant> = { ...base }
  for (const [cap, grant] of Object.entries(override)) {
    out[cap] = { ...out[cap], ...grant }
  }
  return out
}

function mergeDials(base: Record<string, Dial>, override: Record<string, Dial>): Record<string, Dial> {
  const out: Record<string, Dial> = { ...base }
  for (const [name, d] of Object.entries(override)) {
    out[name] = { ...out[name], ...d }
  }
  return out
}

export interface PolicyLayers {
  global?: Policy
  project?: Policy
  objective?: Policy
}

/**
 * Resolve the effective policy for an objective by inheriting global ->
 * project -> objective. Objective overrides win; unset fields inherit.
 */
export function resolvePolicy(layers: PolicyLayers): Policy {
  let grants: Record<string, Grant> = {}
  let dials: Record<string, Dial> = {}
  let gates: string[] = []

  for (const layer of [layers.global, layers.project, layers.objective]) {
    if (!layer) continue
    if (layer.grants) grants = mergeGrants(grants, layer.grants)
    if (layer.dials) dials = mergeDials(dials, layer.dials)
    if (layer.gates?.length > 0) gates = layer.gates
  }

  return { grants, dials, gates }
}

/** Snapshot a policy onto a flow run (enforcement boundary). */
export function snapshotPolicy(policy: Policy): Policy {
  return JSON.parse(JSON.stringify(policy))
}
