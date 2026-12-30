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
import { newObjective, newProject, type Objective } from './types.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DASHBOARD_HTML = path.join(__dirname, 'dashboard.html')

export interface ServerOptions {
  port?: number
  host?: string
}

export interface Server {
  app: ReturnType<typeof Fastify>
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
      void handleRpc(socket, store, bus, msg)
    })
  })

  app.addHook('onClose', () => unsubscribe())

  async function start(): Promise<void> {
    await app.listen({ port, host })
  }
  async function stop(): Promise<void> {
    await app.close()
  }

  return { app, start, stop }
}

async function handleRpc(
  socket: { send: (payload: string) => void },
  store: FileStore,
  bus: Bus,
  msg: { id?: unknown; method?: string; params?: unknown },
): Promise<void> {
  const id = msg.id ?? null
  try {
    const result = await dispatch(store, bus, msg.method ?? '', msg.params ?? {})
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
  if (method === 'project.list') return store.listProjects()
  if (method === 'project.add') {
    const id = String(p.id || '')
    const name = String(p.name || id)
    const repoPath = String(p.repoPath || '')
    if (!id || !repoPath) throw new Error('project.add needs id and repoPath')
    const existing = store.readProject(id)
    if (existing) return existing
    const project = newProject(id, name, repoPath)
    store.writeProject(project)
    return project
  }
  if (method === 'project.info') {
    const pid = String(p.pid || '')
    const project = store.readProject(pid)
    if (!project) throw new Error(`project ${pid} not found`)
    const objectives = store.listObjectives(pid)
    return { project, objectives }
  }
  if (method === 'task.add') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const title = String(p.title || oid)
    const statement = String(p.statement || title)
    const project = store.readProject(pid)
    if (!project) throw new Error(`project ${pid} not found`)
    const acceptance =
      p.acceptance && Array.isArray(p.acceptance)
        ? (p.acceptance as Array<{ probe: string; op: string; target: unknown }>)
        : [{ probe: 'plan.progress', op: 'pass', target: true }]
    const objective = newObjectiveLike(pid, oid, title, statement, {
      planPath: typeof p.planPath === 'string' ? p.planPath : undefined,
      acceptance,
    })
    store.writeObjective(pid, objective)
    return objective
  }
  if (method === 'task.retry') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    const objective = requireObjective(store, pid, oid)
    objective.status = 'active'
    store.writeObjective(pid, objective)
    return { ok: true, objectiveId: oid }
  }
  if (method === 'task.remove') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    // v1: mark latest run abandoned; removal of the objective is a CLI concern
    const runs = store.listFlowRuns(pid, oid)
    const latest = runs[runs.length - 1]
    if (latest && latest.status === 'running') {
      latest.status = 'abandoned'
      latest.completedAt = new Date().toISOString()
      store.writeFlowRun(pid, oid, latest)
    }
    return { ok: true, objectiveId: oid }
  }
  if (method === 'task.stop') {
    const pid = String(p.pid || '')
    const oid = String(p.oid || '')
    requireObjective(store, pid, oid)
    const runs = store.listFlowRuns(pid, oid)
    const latest = runs[runs.length - 1]
    if (latest && latest.status === 'running') {
      latest.status = 'abandoned'
      latest.completedAt = new Date().toISOString()
      store.writeFlowRun(pid, oid, latest)
    }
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

function newObjectiveLike(
  pid: string,
  oid: string,
  title: string,
  statement: string,
  input: { planPath?: string; acceptance: Array<{ probe: string; op: string; target: unknown }> },
) {
  return newObjective(pid, oid, title, statement, {
    planPath: input.planPath,
    acceptance: input.acceptance as never,
  })
}
