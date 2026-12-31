/*
server.ts — Fastify HTTP + WebSocket server (TODO5 §7/M3.1).

Serves a JSON-RPC-style WebSocket at /ws plus a small HTTP surface, and
broadcasts bus events to connected clients so a dashboard can stream live.
Starts on 127.0.0.1:8093 (AUTOFACTORY_PORT), loopback only.
*/

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import fastifyWs from '@fastify/websocket'
import { type FileStore } from './store.js'
import { type Bus, type BusEvent } from './events.js'
import { Runner } from './runner.js'
import { ModelProfileSchema, newFeedback, newObjective, newProject, newProposal, type ModelProfile, type Objective, type Proposal } from './types.js'
import { runFlow } from './flow.js'
import { checkContractChange, clampAutonomy } from './contracts.js'
import { registerArtifact, curateArtifact, pruneArtifacts } from './artifacts.js'
import { buildTrajectorySummary } from './trajectory.js'
import { cleanupAll, cleanupObjective, cleanupProject } from './retention.js'
import { findTodoPlans, parsePlanProgress } from './plan.js'
import { gitState } from './git.js'
import { PROMPT_PRESETS } from './prompts.js'
import { fetchOpencodeModels, syncModels } from './models.js'
import { compileControlModel, snapshotPolicy } from './policy.js'
import { runPreflight } from './preflight.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DASHBOARD_HTML = path.join(__dirname, 'dashboard.html')

export interface ServerOptions {
  port?: number
  host?: string
}

export interface Server {
  app: ReturnType<typeof Fastify>
  runner: Runner
  start: () => Promise<void>
  stop: () => Promise<void>
}

export async function createServer(
  store: FileStore,
  bus: Bus,
  options: ServerOptions = {},
): Promise<Server> {
  const port = options.port ?? Number(process.env.AUTOFACTORY_PORT ?? 8093)
  const host = options.host ?? '127.0.0.1'
  const runner = new Runner(store)

  const app = Fastify({ logger: false })
  await app.register(fastifyWs)

  // ---------- HTTP ----------
  app.get('/health', async () => ({ ok: true }))
  app.get('/projects', async () => store.listProjects())
  app.get('/dashboard', async (_req, reply) => {
    try {
      const html = fs.readFileSync(DASHBOARD_HTML, 'utf8')
      reply.type('text/html').send(html)
    } catch {
      reply.code(500).send({ error: 'dashboard not found' })
    }
  })
  app.get('/', async (_req, reply) => {
    reply.code(302).headers({ location: '/dashboard' }).send()
  })

  // ---------- WebSocket RPC + event stream ----------
  const clients = new Set<any>()

  const unsubscribe = bus.on((event: BusEvent) => {
    const payload = JSON.stringify({ type: 'event', event })
    for (const client of clients) {
      try {
        client.send(payload)
      } catch {
        // ignore closed clients
      }
    }
  })

  app.get('/ws', { websocket: true }, (connection, req) => {
    const socket = connection as any
    clients.add(socket)
    socket.on('close', () => clients.delete(socket))
    socket.on('error', () => clients.delete(socket))

    socket.on('message', (raw: unknown) => {
      let msg: { id?: unknown; method?: string; params?: unknown }
      try {
        msg = JSON.parse(String(raw))
      } catch {
        socket.send(JSON.stringify({ id: null, error: 'invalid json' }))
        return
      }
      void handleRpc(socket, store, bus, runner, msg)
    })
  })

  app.addHook('onClose', () => unsubscribe())

  async function start(): Promise<void> {
    await app.listen({ port, host })
    void runner.start()
  }
  async function stop(): Promise<void> {
    runner.stop()
    await runner.waitForStop()
    await app.close()
  }

  return { app, runner, start, stop }
}

async function handleRpc(
  socket: { send: (payload: string) => void },
  store: FileStore,
  bus: Bus,
  runner: Runner,
  msg: { id?: unknown; method?: string; params?: unknown },
): Promise<void> {
  const id = msg.id ?? null
  try {
    const result = await dispatch(store, bus, runner, msg.method ?? '', msg.params ?? {})
    socket.send(JSON.stringify({ id, result }))
  } catch (err) {
    socket.send(
      JSON.stringify({
        id,
        error: err instanceof Error ? err.message : String(err),
      }),
    )
  }
}

async function dispatch(
  store: FileStore,
  bus: Bus,
  runner: Runner,
  method: string,
  params: unknown,
): Promise<unknown> {
  const p =
    params && typeof params === 'object' ? (params as Record<string, unknown>) : {}

  if (method === 'snapshot.get') {
    return {
      projects: store.listProjects(),
      models: readJsonOptional(store, 'models.json'),
      events: readEventsRecent(store, 50),
    }
  }
  if (method === 'prompt.presets') return PROMPT_PRESETS
  if (method === 'policy.effective') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const objective = requireObjective(store, pid, oid)
    const project = store.readProject(pid)
    const model = compileControlModel(
      `policy-${oid}`,
      'effective-policy',
      clampAutonomy(objective.autonomy, project?.maxAutonomy),
      objective.autonomyPreset,
    )
    return {
      ...snapshotPolicy({
        grants: model.grants,
        dials: model.dials,
        gates: model.gates,
      }),
      level: model.level,
      presetName: objective.autonomyPreset ?? null,
      ceiling: project?.maxAutonomy ?? null,
      push: project?.push === true,
    }
  }
  if (method === 'proposal.list') {
    const pid = String(p.pid || '')
    if (!store.readProject(pid)) throw new Error(`project ${pid} not found`)
    const oid = typeof p.oid === 'string' && p.oid ? p.oid : undefined
    const objectiveIds = oid
      ? [oid]
      : store.listObjectives(pid).map((o) => o.id)
    const out: Array<Record<string, unknown>> = []
    for (const objId of objectiveIds) {
      for (const prop of store.listProposals(pid, objId)) {
        out.push({ ...prop, objectiveId: objId })
      }
    }
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  }
  if (method === 'proposal.add') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    if (!pid || !oid) throw new Error('proposal.add: pid and oid required')
    requireObjective(store, pid, oid)
    const kind = String(p.kind || '')
    if (!['grant', 'budget', 'dial', 'flow', 'objective'].includes(kind)) {
      throw new Error(`proposal.add: invalid kind: ${kind}`)
    }
    const actor = p.actor === 'agent' ? 'agent' : 'user'
    const before = p.before && typeof p.before === 'object' && !Array.isArray(p.before)
      ? (p.before as Record<string, unknown>)
      : undefined
    const after = p.after && typeof p.after === 'object' && !Array.isArray(p.after)
      ? (p.after as Record<string, unknown>)
      : undefined
    const prop = newProposal(undefined, kind as Proposal['kind'], actor, {
      ...(typeof p.reason === 'string' && p.reason ? { reason: p.reason } : {}),
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
    })
    store.appendProposal(pid, oid, prop)
    return prop
  }
  if (method === 'proposal.accept' || method === 'proposal.reject') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const id = String(p.id || '')
    if (!id) throw new Error('proposal id required')
    requireObjective(store, pid, oid)
    const prop = store.listProposals(pid, oid).find((pr) => pr.id === id)
    if (!prop) throw new Error(`proposal not found: ${id}`)
    if (prop.status !== 'pending') throw new Error(`proposal already ${prop.status}: ${id}`)
    const reason = typeof p.reason === 'string' ? p.reason : undefined
    const decidedAt = new Date().toISOString()
    const accept = method === 'proposal.accept'
    if (prop.kind === 'flow' && prop.before?.gate) {
      return await decideGate(
        store,
        pid,
        oid,
        prop,
        accept ? 'approve' : 'reject',
        reason,
      )
    }
    if (accept && prop.actor === 'agent') {
      const violations = checkContractChange(prop.before ?? {}, prop.after ?? {})
      if (violations.length > 0) {
        throw new Error(`proposal weakens contract: ${violations.join('; ')}`)
      }
    }
    const updated = store.updateProposal(pid, oid, id, {
      status: accept ? 'accepted' : 'rejected',
      reason,
      decidedBy: 'user',
      decidedAt,
    })
    if (!accept) {
      store.appendFeedback(pid, oid, newFeedback(
        'voluntary',
        'proposal:reject',
        { proposalId: id, kind: prop.kind, reason: reason ?? '' },
        { at: decidedAt },
      ))
    }
    return updated
  }
  if (method === 'gate.resume') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    const flowRunId = typeof p.flowRunId === 'string' ? p.flowRunId : undefined
    const runs = store.listFlowRuns(pid, oid).sort((a, b) =>
      (b.startedAt ?? '').localeCompare(a.startedAt ?? ''),
    )
    const run = flowRunId
      ? store.readFlowRun(pid, oid, flowRunId)
      : runs.find((r) => r.status === 'paused') ?? runs[0]
    if (!run) throw new Error(`flow run not found for ${oid}`)
    const prop = store
      .listProposals(pid, oid)
      .find((pr) => pr.flowRunId === run.id && pr.kind === 'flow' && pr.status === 'pending')
    if (!prop) throw new Error(`no pending gate proposal for run ${run.id}`)
    return await decideGate(
      store,
      pid,
      oid,
      prop,
      p.decision === 'reject' ? 'reject' : 'approve',
      typeof p.reason === 'string' ? p.reason : undefined,
    )
  }
  if (method === 'runner.status') {
    return {
      running: runner.isRunning(),
      current: runner.getCurrent(),
      queue: runner.getQueue(),
      lanes: runner.getLanes(),
    }
  }
  if (method === 'step.list') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const runId = String(p.runId || '')
    if (!runId) throw new Error('step.list needs runId')
    requireObjective(store, pid, oid)
    return store.listStepRuns(pid, oid, runId)
  }
  if (method === 'project.list') return store.listProjects()
  if (method === 'project.add') {
    const id = String(p.id || '')
    const name = String(p.name || id)
    const repoPath = String(p.repoPath || '')
    if (!id || !repoPath) throw new Error('project.add needs id and repoPath')
    const existing = store.readProject(id)
    if (existing) return existing
    const rawMaxAutonomy =
      typeof p.maxAutonomy === 'string' ? p.maxAutonomy : undefined
    const maxAutonomy =
      rawMaxAutonomy === 'L0' ||
      rawMaxAutonomy === 'L1' ||
      rawMaxAutonomy === 'L2' ||
      rawMaxAutonomy === 'L3' ||
      rawMaxAutonomy === 'L4' ||
      rawMaxAutonomy === 'L5'
        ? rawMaxAutonomy
        : undefined
    if (rawMaxAutonomy && !maxAutonomy) {
      throw new Error(`invalid maxAutonomy: ${rawMaxAutonomy}`)
    }
    const project = newProject(id, name, repoPath)
    if (maxAutonomy) project.maxAutonomy = maxAutonomy
    if (p.push === true) project.push = true
    if (p.artifacts && typeof p.artifacts === 'object') {
      const raw = p.artifacts as Record<string, unknown>
      const artifacts: { dir?: string; retentionDays?: number } = {}
      if (typeof raw.dir === 'string' && raw.dir) artifacts.dir = raw.dir
      if (typeof raw.retentionDays === 'number' && raw.retentionDays > 0) {
        artifacts.retentionDays = raw.retentionDays
      }
      project.artifacts = artifacts
    }
    store.writeProject(project)
    return project
  }
  if (method === 'project.update') {
    const pid = String(p.pid || '')
    if (!pid) throw new Error('project.update needs pid')
    const project = store.readProject(pid)
    if (!project) throw new Error(`project ${pid} not found`)
    if (p.name !== undefined) {
      if (typeof p.name !== 'string' || !p.name.trim()) {
        throw new Error('project.update: name must be a non-empty string')
      }
      project.name = p.name.trim()
    }
    if (p.repoPath !== undefined) {
      if (typeof p.repoPath !== 'string' || !p.repoPath.trim()) {
        throw new Error('project.update: repoPath must be a non-empty string')
      }
      project.repoPath = p.repoPath.trim()
    }
    if (p.maxAutonomy !== undefined) {
      if (p.maxAutonomy === null || p.maxAutonomy === '') {
        delete project.maxAutonomy
      } else if (
        p.maxAutonomy === 'L0' ||
        p.maxAutonomy === 'L1' ||
        p.maxAutonomy === 'L2' ||
        p.maxAutonomy === 'L3' ||
        p.maxAutonomy === 'L4' ||
        p.maxAutonomy === 'L5'
      ) {
        project.maxAutonomy = p.maxAutonomy
      } else {
        throw new Error(`invalid maxAutonomy: ${String(p.maxAutonomy)}`)
      }
    }
    if (p.push !== undefined) {
      if (typeof p.push !== 'boolean') {
        throw new Error('project.update: push must be true or false')
      }
      project.push = p.push
    }
    if (p.artifacts !== undefined) {
      if (p.artifacts === null || p.artifacts === '') {
        delete project.artifacts
      } else if (typeof p.artifacts === 'object' && !Array.isArray(p.artifacts)) {
        const raw = p.artifacts as Record<string, unknown>
        const artifacts: { dir?: string; retentionDays?: number } = {}
        if (raw.dir !== undefined && raw.dir !== null && raw.dir !== '') {
          if (typeof raw.dir !== 'string' || !raw.dir.trim()) {
            throw new Error('project.update: artifacts.dir must be a non-empty string')
          }
          artifacts.dir = raw.dir.trim()
        }
        if (
          raw.retentionDays !== undefined &&
          raw.retentionDays !== null &&
          raw.retentionDays !== ''
        ) {
          const n =
            typeof raw.retentionDays === 'number'
              ? raw.retentionDays
              : Number(raw.retentionDays)
          if (!Number.isInteger(n) || n <= 0) {
            throw new Error('project.update: artifacts.retentionDays must be a positive integer')
          }
          artifacts.retentionDays = n
        }
        if (artifacts.dir !== undefined || artifacts.retentionDays !== undefined) {
          project.artifacts = artifacts
        } else {
          delete project.artifacts
        }
      } else {
        throw new Error('project.update: artifacts must be an object')
      }
    }
    store.writeProject(project)
    return store.readProject(pid) ?? project
  }
  if (method === 'project.info') {
    const pid = String(p.pid || '')
    const project = store.readProject(pid)
    if (!project) throw new Error(`project ${pid} not found`)
    const objectives = store.listObjectives(pid)
    const todoFiles = findTodoPlans(project.repoPath)
    const planProgress = todoFiles.map((file) => {
      try {
        return { path: file, ...parsePlanProgress(fs.readFileSync(file, 'utf8')) }
      } catch {
        return { path: file, done: 0, total: 0, complete: false }
      }
    })
    return { project, objectives, todoFiles, planProgress, git: gitState(project.repoPath) }
  }
  if (method === 'preflight.get') {
    const pid = typeof p.pid === 'string' && p.pid ? p.pid : undefined
    let repoPath = typeof p.repoPath === 'string' && p.repoPath ? p.repoPath : undefined
    let artifactDir =
      typeof p.artifactDir === 'string' && p.artifactDir ? p.artifactDir : undefined
    if (pid) {
      const project = store.readProject(pid)
      if (!project) throw new Error(`project ${pid} not found`)
      repoPath = repoPath ?? project.repoPath
      artifactDir = artifactDir ?? project.artifacts?.dir
    }
    return runPreflight({
      repoPath,
      dataDir: store.root,
      artifactDir,
      binary: typeof p.binary === 'string' && p.binary ? p.binary : undefined,
    })
  }
  if (method === 'task.add') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const title = String(p.title || oid)
    const statement = String(p.statement || title)
    const project = store.readProject(pid)
    if (!project) throw new Error(`project ${pid} not found`)
    if (!oid) throw new Error('objective id required')
    if (store.readObjective(pid, oid)) throw new Error(`objective already exists: ${oid}`)
    const acceptance =
      p.acceptance && Array.isArray(p.acceptance)
        ? (p.acceptance as Array<{ probe: string; op: string; target: unknown }>)
        : [{ probe: 'plan.progress', op: 'pass', target: true }]
    const rawDispatch = typeof p.sessionDispatch === 'string' ? p.sessionDispatch : undefined
    const sessionDispatch =
      rawDispatch === 'fresh' || rawDispatch === 'fork' || rawDispatch === 'continue'
        ? rawDispatch
        : undefined
    const planPath = typeof p.planPath === 'string' && p.planPath ? p.planPath : undefined
    const prompt = typeof p.prompt === 'string' && p.prompt ? p.prompt : undefined
    if (planPath && prompt) throw new Error('task.add: use either planPath or prompt, not both')
    const deadline = typeof p.deadline === 'string' && p.deadline ? p.deadline : undefined
    const rawAutonomyPreset =
      typeof p.autonomyPreset === 'string' ? p.autonomyPreset : undefined
    const autonomyPreset =
      rawAutonomyPreset === 'interactive' ||
      rawAutonomyPreset === 'balanced' ||
      rawAutonomyPreset === 'flow' ||
      rawAutonomyPreset === 'overnight'
        ? rawAutonomyPreset
        : undefined
    if (rawAutonomyPreset && !autonomyPreset) {
      throw new Error(`invalid autonomyPreset: ${rawAutonomyPreset}`)
    }
    const rawRoutingMode = typeof p.routingMode === 'string' ? p.routingMode : undefined
    const routingMode =
      rawRoutingMode === 'priority' ||
      rawRoutingMode === 'frugal' ||
      rawRoutingMode === 'balanced' ||
      rawRoutingMode === 'quality'
        ? rawRoutingMode
        : undefined
    if (rawRoutingMode && !routingMode) {
      throw new Error(`invalid routingMode: ${rawRoutingMode}`)
    }
    const rawAutonomy = typeof p.autonomy === 'string' ? p.autonomy : undefined
    const autonomy =
      rawAutonomy === 'L0' ||
      rawAutonomy === 'L1' ||
      rawAutonomy === 'L2' ||
      rawAutonomy === 'L3' ||
      rawAutonomy === 'L4' ||
      rawAutonomy === 'L5'
        ? rawAutonomy
        : undefined
    if (rawAutonomy && !autonomy) {
      throw new Error(`invalid autonomy level: ${rawAutonomy}`)
    }
    const parsePositiveInt = (raw: unknown, name: string): number | undefined => {
      if (raw === undefined || raw === null || raw === '') return undefined
      const value = typeof raw === 'number' ? raw : Number(raw)
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error(`invalid ${name}: ${String(raw)}`)
      }
      return value
    }
    const maxIterations = parsePositiveInt(p.maxIterations, 'maxIterations')
    const maxAttempts = parsePositiveInt(p.maxAttempts, 'maxAttempts')
    const objective = newObjectiveLike(pid, oid, title, statement, {
      planPath,
      prompt,
      acceptance,
      sessionDispatch,
      autonomyPreset,
      autonomy,
      routingMode,
      qualityFloor: typeof p.qualityFloor === 'number' ? p.qualityFloor : undefined,
      maxIterations,
      maxAttempts,
      deadline,
    })
    store.writeObjective(pid, objective)
    runner.enqueue(pid, objective.id)
    return objective
  }
  if (method === 'task.retry') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const objective = requireObjective(store, pid, oid)
    objective.status = 'active'
    objective.updated = new Date().toISOString()
    store.writeObjective(pid, objective)
    runner.enqueue(pid, oid)
    return { ok: true, objectiveId: oid }
  }
  if (method === 'task.remove' || method === 'task.stop') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const objective = requireObjective(store, pid, oid)
    runner.cancel(pid, oid)
    objective.status = 'abandoned'
    objective.updated = new Date().toISOString()
    store.writeObjective(pid, objective)
    return { ok: true, objectiveId: oid }
  }
  if (method === 'task.archive') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    runner.cancel(pid, oid)
    const archivedPath = store.archiveObjective(pid, oid)
    return { ok: true, objectiveId: oid, archivedPath }
  }
  if (method === 'task.delete') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    if (p.confirm !== true) throw new Error('task.delete requires confirm: true')
    runner.cancel(pid, oid)
    store.deleteObjective(pid, oid)
    return { ok: true, objectiveId: oid }
  }
  if (method === 'run.list') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    return store.listFlowRuns(pid, oid)
  }
  if (method === 'event.list') {
    const n = typeof p.n === 'number' ? p.n : 50
    return readEventsRecent(store, n)
  }
  if (method === 'model.list') {
    return readJsonOptional(store, 'models.json')
  }
  if (method === 'model.slotStatus') {
    const { getSlotPoolStatus } = await import('./models.js')
    return getSlotPoolStatus(store.root)
  }
  if (method === 'model.health') {
    return getModelHealth(store)
  }
  if (method === 'model.add') {
    const id = String(p.id || p.identifier || '').trim()
    if (!id) throw new Error('model id required')
    const models = readModelsArray(store)
    if (models.some((m) => m.id === id)) throw new Error(`model already exists: ${id}`)
    const profile = ModelProfileSchema.parse({
      id,
      provider: String(p.provider || id.split('/')[0] || 'unknown'),
      quality: typeof p.quality === 'number' ? p.quality : 50,
      enabled: p.enabled !== false,
      priority: typeof p.priority === 'number' ? p.priority : models.length,
      maxConcurrency: typeof p.maxConcurrency === 'number' && p.maxConcurrency > 0 ? p.maxConcurrency : 1,
      ...(typeof p.contextWindow === 'number' ? { contextWindow: p.contextWindow } : {}),
      ...(p.price && typeof p.price === 'object' && !Array.isArray(p.price)
        ? { price: p.price as Record<string, number> }
        : {}),
      schemaVersion: 2,
    })
    models.push(profile)
    store.writeJson(store.modelsPath(), models)
    return models
  }
  if (method === 'model.setEnabled') {
    const id = String(p.id || '')
    if (!id) throw new Error('model id required')
    if (typeof p.enabled !== 'boolean') throw new Error('enabled must be true or false')
    const models = readModelsArray(store)
    const found = models.find((m) => m.id === id)
    if (!found) throw new Error(`model not found: ${id}`)
    found.enabled = p.enabled
    store.writeJson(store.modelsPath(), models)
    return models
  }
  if (method === 'model.remove') {
    const id = String(p.id || '')
    if (!id) throw new Error('model id required')
    const models = readModelsArray(store).filter((m) => m.id !== id)
    store.writeJson(store.modelsPath(), models)
    return models
  }
  if (method === 'model.fetch') {
    return fetchOpencodeModels({
      provider: typeof p.provider === 'string' && p.provider ? p.provider : undefined,
      binary: typeof p.binary === 'string' && p.binary ? p.binary : undefined,
    })
  }
  if (method === 'model.sync') {
    return syncModels(store.root, {
      binary: typeof p.binary === 'string' && p.binary ? p.binary : undefined,
      enable: typeof p.enable === 'boolean' ? p.enable : undefined,
    })
  }
  if (method === 'model.update') {
    const id = String(p.id || '')
    if (!id) throw new Error('model id required')
    const models = readModelsArray(store)
    const idx = models.findIndex((m) => m.id === id)
    if (idx < 0) throw new Error(`model not found: ${id}`)
    const next: Record<string, unknown> = { ...models[idx] }
    if (p.provider !== undefined) next.provider = String(p.provider)
    if (p.quality !== undefined) {
      const q = Number(p.quality)
      if (!Number.isFinite(q) || q < 0 || q > 100) throw new Error('invalid quality')
      next.quality = q
    }
    if (p.priority !== undefined) next.priority = Number(p.priority)
    if (p.enabled !== undefined) {
      if (typeof p.enabled !== 'boolean') throw new Error('enabled must be true or false')
      next.enabled = p.enabled
    }
    if (p.contextWindow !== undefined) {
      if (p.contextWindow === null || p.contextWindow === '') {
        delete next.contextWindow
      } else {
        const cw = Number(p.contextWindow)
        if (!Number.isFinite(cw) || cw <= 0) throw new Error('invalid contextWindow')
        next.contextWindow = cw
      }
    }
    if (p.price !== undefined) {
      if (p.price === null || p.price === '') delete next.price
      else next.price = p.price
    }
    if (p.maxConcurrency !== undefined) {
      const mc = Number(p.maxConcurrency)
      if (!Number.isFinite(mc) || mc <= 0) throw new Error('invalid maxConcurrency')
      next.maxConcurrency = mc
    }
    models[idx] = ModelProfileSchema.parse(next)
    store.writeJson(store.modelsPath(), models)
    return models
  }
  if (method === 'model.reorder') {
    if (!Array.isArray(p.ids)) throw new Error('model.reorder needs ids array')
    const ids = p.ids.map((id) => String(id))
    const models = readModelsArray(store)
    const byId = new Map(models.map((m) => [m.id, m]))
    const ordered: ModelProfile[] = []
    for (const id of ids) {
      const found = byId.get(id)
      if (found) {
        ordered.push(found)
        byId.delete(id)
      }
    }
    for (const m of models) {
      if (byId.has(m.id)) {
        ordered.push(byId.get(m.id)!)
        byId.delete(m.id)
      }
    }
    const reordered = ordered.map((m, i) =>
      ModelProfileSchema.parse({ ...m, priority: i }),
    )
    store.writeJson(store.modelsPath(), reordered)
    return reordered
  }
  if (method === 'artifact.list') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    return store.listArtifacts(pid, oid)
  }
  if (method === 'artifact.add') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    const kind = String(p.kind || 'log') as 'report' | 'screenshot' | 'recording' | 'log'
    const fileName = String(p.fileName || p.path || '').trim()
    if (!fileName) throw new Error('artifact.add needs fileName')
    return registerArtifact(store, pid, oid, {
      kind,
      fileName,
      durable: p.durable === true,
      keep: p.keep !== false,
      flowRunId: typeof p.flowRunId === 'string' ? p.flowRunId : undefined,
      mime: typeof p.mime === 'string' ? p.mime : undefined,
      sizeBytes: typeof p.sizeBytes === 'number' ? p.sizeBytes : undefined,
    })
  }
  if (method === 'artifact.curate') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const id = String(p.id || '')
    if (!id) throw new Error('artifact id required')
    requireObjective(store, pid, oid)
    if (typeof p.keep !== 'boolean') throw new Error('artifact.curate needs keep boolean')
    const updated = curateArtifact(store, pid, oid, id, p.keep)
    if (!updated) throw new Error(`artifact not found: ${id}`)
    return updated
  }
  if (method === 'artifact.prune') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    const removed = pruneArtifacts(store, pid, oid)
    return { removed, artifacts: store.listArtifacts(pid, oid) }
  }
  if (method === 'cleanup.run') {
    const options = {
      keepRuns: typeof p.keepRuns === 'number' ? p.keepRuns : undefined,
      keepLogs: typeof p.keepLogs === 'number' ? p.keepLogs : undefined,
      keepScratchDays:
        typeof p.keepScratchDays === 'number' ? p.keepScratchDays : undefined,
    }
    const pid = typeof p.pid === 'string' && p.pid ? p.pid : undefined
    const oid = typeof p.oid === 'string' && p.oid ? p.oid : undefined
    if (pid && oid) {
      requireObjective(store, pid, oid)
      return cleanupObjective(store, pid, oid, options)
    }
    if (pid) {
      if (!store.readProject(pid)) throw new Error(`project ${pid} not found`)
      return cleanupProject(store, pid, options)
    }
    return cleanupAll(store, options)
  }
  if (method === 'trajectory.get') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    return buildTrajectorySummary(store, pid, oid)
  }
  if (method === 'feedback.list') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    return store.listFeedback(pid, oid)
  }
  if (method === 'feedback.add') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    const kind = p.kind === 'implicit' ? 'implicit' : 'voluntary'
    const source =
      typeof p.source === 'string' && p.source ? p.source : 'user:review'
    const signal: Record<string, unknown> =
      p.signal && typeof p.signal === 'object' && !Array.isArray(p.signal)
        ? { ...(p.signal as Record<string, unknown>) }
        : {}
    if (p.verdict !== undefined) signal.verdict = p.verdict
    if (p.rating !== undefined) signal.rating = p.rating
    if (p.comment !== undefined) signal.comment = p.comment
    if (p.target !== undefined) signal.target = p.target
    const feedback = newFeedback(kind, source, signal)
    store.appendFeedback(pid, oid, feedback)
    return feedback
  }
  if (method === 'observation.list') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    return store.listObservations(pid, oid)
  }
  if (method === 'report.read') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const reportPath = path.join(store.objectiveDir(pid, oid), 'report.md')
    try {
      return { content: fs.readFileSync(reportPath, 'utf8') }
    } catch {
      return { content: '' }
    }
  }
  throw new Error(`unknown method: ${method}`)
}

async function decideGate(
  store: FileStore,
  pid: string,
  oid: string,
  prop: Proposal,
  decision: 'approve' | 'reject',
  reason?: string,
): Promise<Record<string, unknown>> {
  const objective = requireObjective(store, pid, oid)
  const run = prop.flowRunId
    ? store.readFlowRun(pid, oid, prop.flowRunId)
    : undefined
  if (!run) throw new Error(`flow run not found for proposal ${prop.id}`)
  const decidedAt = new Date().toISOString()
  const decided = store.updateProposal(pid, oid, prop.id, {
    status: decision === 'reject' ? 'rejected' : 'accepted',
    reason,
    decidedBy: 'user',
    decidedAt,
  })
  if (decision === 'reject') {
    run.status = 'abandoned'
    run.completedAt = decidedAt
    store.writeFlowRun(pid, oid, run)
    store.appendFeedback(pid, oid, newFeedback(
      'voluntary',
      'gate:reject',
      { proposalId: prop.id, flowRunId: run.id, reason: reason ?? '' },
    ))
    store.writeObjective(pid, { ...objective, status: 'abandoned', updated: decidedAt })
    return { ok: true, decision: 'reject', proposal: decided }
  }
  if (!run.flowDef) throw new Error(`flow run ${run.id} has no stored flow definition`)
  store.writeObjective(pid, { ...objective, status: 'active', updated: decidedAt })
  const resumed = await runFlow(store, pid, oid, run.flowDef, run.id)
  const finalStatus =
    resumed.status === 'completed'
      ? 'achieved'
      : resumed.status === 'paused'
        ? 'awaiting'
        : 'failed'
  const current = store.readObjective(pid, oid)
  if (current) {
    store.writeObjective(pid, {
      ...current,
      status: finalStatus,
      updated: new Date().toISOString(),
    })
  }
  return { ok: true, decision: 'approve', status: finalStatus, proposal: decided, flowRun: resumed }
}

function requireObjective(
  store: FileStore,
  pid: string,
  oid: string,
): Objective {
  const project = store.readProject(pid)
  if (!project) throw new Error(`project ${pid} not found`)
  const objective = store.readObjective(pid, oid)
  if (!objective) throw new Error(`objective ${oid} not found`)
  return objective
}

function readJsonOptional(store: FileStore, file: string): unknown {
  try {
    const filePath = path.isAbsolute(file) ? file : path.join(store.dataDir, file)
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}
function readModelsArray(store: FileStore): ModelProfile[] {
  const raw = readJsonOptional(store, 'models.json')
  if (!Array.isArray(raw)) return []
  const out: ModelProfile[] = []
  for (const item of raw) {
    const parsed = ModelProfileSchema.safeParse(item)
    if (parsed.success) out.push(parsed.data)
  }
  return out
}

function readEventsRecent(store: FileStore, n: number): unknown[] {
  try {
    const raw = fs.readFileSync(store.eventsPath(), 'utf8')
    const events = raw
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line)
        } catch {
          return null
        }
      })
      .filter((x) => x !== null)
    return events.slice(Math.max(0, events.length - n))
  } catch {
    return []
  }
}

/** Aggregate model health across all project runs. */
function getModelHealth(store: FileStore): Array<{
  modelId: string
  successes: number
  failures: number
  totalTokens: number
  totalSeconds: number
  lastError: string | null
  lastAt: string | null
}> {
  const health = new Map<string, {
    successes: number
    failures: number
    totalTokens: number
    totalSeconds: number
    lastError: string | null
    lastAt: string | null
  }>()

  const projects = store.listProjects()
  for (const project of projects) {
    const objectives = store.listObjectives(project.id)
    for (const objective of objectives) {
      // Aggregate from usage entries
      const usageEntries = store.listUsage(project.id, objective.id)
      for (const use of usageEntries) {
        const modelId = use.model
        const entry = health.get(modelId) ?? {
          successes: 0,
          failures: 0,
          totalTokens: 0,
          totalSeconds: 0,
          lastError: null,
          lastAt: null,
        }
        entry.totalTokens += use.tokens ?? 0
        entry.totalSeconds += use.seconds ?? 0
        if (use.at && (!entry.lastAt || use.at > entry.lastAt)) {
          entry.lastAt = use.at
        }
        health.set(modelId, entry)
      }

      // Aggregate from step runs (for success/failure and errors)
      const flowRuns = store.listFlowRuns(project.id, objective.id)
      for (const flowRun of flowRuns) {
        const stepRuns = store.listStepRuns(project.id, objective.id, flowRun.id)
        for (const stepRun of stepRuns) {
          if (stepRun.type === 'lm') {
            const modelId = stepRun.output?.model as string | undefined
            if (!modelId) continue
            const entry = health.get(modelId) ?? {
              successes: 0,
              failures: 0,
              totalTokens: 0,
              totalSeconds: 0,
              lastError: null,
              lastAt: null,
            }
            if (stepRun.status === 'completed') {
              entry.successes++
            } else if (stepRun.status === 'failed') {
              entry.failures++
              if (stepRun.error) {
                entry.lastError = stepRun.error
              }
            }
            if (stepRun.completedAt && (!entry.lastAt || stepRun.completedAt > entry.lastAt)) {
              entry.lastAt = stepRun.completedAt
            }
            health.set(modelId, entry)
          }
        }
      }
    }
  }

  return Array.from(health.entries()).map(([modelId, h]) => ({
    modelId,
    ...h,
  }))
}

function newObjectiveLike(
  pid: string,
  oid: string,
  title: string,
  statement: string,
  input: {
    planPath?: string
    prompt?: string
    acceptance: Array<{ probe: string; op: string; target: unknown }>
    sessionDispatch?: 'continue' | 'fresh' | 'fork'
    autonomyPreset?: 'interactive' | 'balanced' | 'flow' | 'overnight'
    autonomy?: 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5'
    routingMode?: 'priority' | 'frugal' | 'balanced' | 'quality'
    qualityFloor?: number
    maxIterations?: number
    maxAttempts?: number
    deadline?: string
  },
) {
  return newObjective(pid, oid, title, statement, {
    ...(input.planPath ? { planPath: input.planPath } : {}),
    ...(input.prompt ? { prompt: input.prompt } : {}),
    acceptance: input.acceptance as never,
    ...(input.sessionDispatch ? { sessionDispatch: input.sessionDispatch } : {}),
    ...(input.autonomyPreset ? { autonomyPreset: input.autonomyPreset } : {}),
    ...(input.autonomy ? { autonomy: input.autonomy } : {}),
    ...(input.routingMode ? { routingMode: input.routingMode } : {}),
    ...(input.qualityFloor !== undefined ? { qualityFloor: input.qualityFloor } : {}),
    ...(input.maxIterations !== undefined ? { maxIterations: input.maxIterations } : {}),
    ...(input.maxAttempts !== undefined ? { maxAttempts: input.maxAttempts } : {}),
    ...(input.deadline ? { deadline: input.deadline } : {}),
  })
}
