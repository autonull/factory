import { describe, it, expect, afterAll } from 'vitest'
import * as cp from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import WebSocket from 'ws'
import { FileStore } from '../packages/core/src/store.js'
import { createBus } from '../packages/core/src/events.js'
import { createServer } from '../packages/core/src/server.js'
import { newFlowDef, newFlowRun, newObjective, newProject, newProposal, now, newUsage, newStepRun, defaultBudget } from '../packages/core/src/types.js'
import { runFlow } from '../packages/core/src/flow.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-server-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function waitForMessage(socket: WebSocket): Promise<unknown> {
  return new Promise((resolve, reject) => {
    socket.once('message', (data) => {
      try { resolve(JSON.parse(String(data))) } catch (err) { reject(err) }
    })
    socket.once('error', reject)
  })
}
function waitForRpc(socket: WebSocket, id: number): Promise<{ id?: unknown; result?: unknown; error?: unknown }> {
  return new Promise((resolve, reject) => {
    const onMessage = (data: unknown): void => {
      try {
        const msg = JSON.parse(String(data)) as { id?: unknown; result?: unknown; error?: unknown }
        if (msg.id !== id) return
        socket.off('message', onMessage)
        resolve(msg)
      } catch {
        // ignore non-json / event frames
      }
    }
    socket.on('message', onMessage)
    socket.once('error', reject)
  })
}

describe('createServer', () => {
  it('serves HTTP /health and /projects', async () => {
    const store = new FileStore(path.join(root, 's1'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const res = await fetch(`http://127.0.0.1:${addr.port}/health`)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })

      const res2 = await fetch(`http://127.0.0.1:${addr.port}/projects`)
      expect(await res2.json()).toEqual([])
    } finally {
      await server.stop()
    }
  })

  it('serves the dashboard HTML at /dashboard and redirects /', async () => {
    const store = new FileStore(path.join(root, 's4'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const dash = await fetch(`http://127.0.0.1:${addr.port}/dashboard`)
      expect(dash.status).toBe(200)
      expect(dash.headers.get('content-type') || '').toContain('text/html')
      const body = await dash.text()
      expect(body).toContain('Autofactory Dashboard')
      expect(body).toContain('/ws')
      // Models view hooks
      expect(body).toContain('id="nav-models"')
      expect(body).toContain('id="view-models"')
      expect(body).toContain('id="models-list"')
      expect(body).toContain('model.list')

      const rootRes = await fetch(`http://127.0.0.1:${addr.port}/`, { redirect: 'manual' })
      expect(rootRes.status).toBe(302)
    } finally {
      await server.stop()
    }
  })

  it('handles JSON-RPC over WebSocket', async () => {
    const store = new FileStore(path.join(root, 's2'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      // project.add
      socket.send(JSON.stringify({ id: 1, method: 'project.add', params: { id: 'p1', name: 'P1', repoPath: '/tmp/p1' } }))
      const r1 = await waitForRpc(socket, 1)
      expect(r1.id).toBe(1)
      expect((r1.result as { id: string }).id).toBe('p1')

      // project.list
      socket.send(JSON.stringify({ id: 2, method: 'project.list', params: {} }))
      const r2 = await waitForRpc(socket, 2)
      expect((r2.result as unknown[]).length).toBe(1)

      // project.info
      socket.send(JSON.stringify({ id: 3, method: 'project.info', params: { pid: 'p1' } }))
      const r3 = await waitForRpc(socket, 3)
      expect((r3.result as { project: { id: string } }).project.id).toBe('p1')

      // unknown method -> error
      socket.send(JSON.stringify({ id: 4, method: 'no.such.method', params: {} }))
      const r4 = await waitForRpc(socket, 4)
      expect(r4.error).toBeDefined()

      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('model.list returns models.json entries from the store data dir', async () => {
    const storeDir = path.join(root, 's5')
    fs.mkdirSync(storeDir, { recursive: true })
    fs.writeFileSync(
      path.join(storeDir, 'models.json'),
      JSON.stringify([
        { id: 'm1', provider: 'p', quality: 90, priority: 1, enabled: true, price: { input: 1, output: 2 }, schemaVersion: 2 },
        { id: 'm2', provider: 'p', quality: 50, priority: 2, enabled: false, cooldownUntil: '2099-01-01T00:00:00Z', schemaVersion: 2 },
      ]),
      'utf8',
    )
    const store = new FileStore(storeDir)
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 7, method: 'model.list', params: {} }))
      const r7 = await waitForRpc(socket, 7)
      const models = r7.result as Array<{ id: string; enabled?: boolean; priority?: number }>
      expect(models.map((m) => m.id)).toEqual(['m1', 'm2'])
      const m1 = models.find((m) => m.id === 'm1')!
      expect(m1.enabled).toBe(true)
      expect(m1.priority).toBe(1)

      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('model.health aggregates usage and step runs across projects', async () => {
    const storeDir = path.join(root, 's-health')
    fs.mkdirSync(storeDir, { recursive: true })
    fs.writeFileSync(
      path.join(storeDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, enabled: true, schemaVersion: 2 },
        { id: 'p/m2', provider: 'p', quality: 50, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const store = new FileStore(storeDir)
    const project = newProject('proj', 'Proj', '/tmp/repo')
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Obj', 'Do it', { budget: defaultBudget })
    store.writeObjective('proj', objective)

    // Add usage entries
    store.appendUsage('proj', 'obj', newUsage('run-1', 'p/m1', { tokens: 1000, usd: 0.01, seconds: 5000 }))
    store.appendUsage('proj', 'obj', newUsage('run-1', 'p/m1', { tokens: 2000, usd: 0.02, seconds: 10000 }))
    store.appendUsage('proj', 'obj', newUsage('run-2', 'p/m2', { tokens: 500, usd: 0.005, seconds: 3000 }))

    // Add flow runs and step runs
    const flowRun1 = newFlowRun('obj', 'test-flow', 'run-1')
    store.writeFlowRun('proj', 'obj', flowRun1)
    const stepRun1 = newStepRun('run-1', 'lm-1', 'lm')
    stepRun1.status = 'completed'
    stepRun1.completedAt = now()
    stepRun1.output = { model: 'p/m1' }
    store.writeStepRun('proj', 'obj', 'run-1', stepRun1)
    const stepRun2 = newStepRun('run-1', 'lm-2', 'lm')
    stepRun2.status = 'failed'
    stepRun2.error = 'timeout'
    stepRun2.completedAt = now()
    stepRun2.output = { model: 'p/m1' }
    store.writeStepRun('proj', 'obj', 'run-1', stepRun2)

    const flowRun2 = newFlowRun('obj', 'test-flow', 'run-2')
    store.writeFlowRun('proj', 'obj', flowRun2)
    const stepRun3 = newStepRun('run-2', 'lm-1', 'lm')
    stepRun3.status = 'completed'
    stepRun3.completedAt = now()
    stepRun3.output = { model: 'p/m2' }
    store.writeStepRun('proj', 'obj', 'run-2', stepRun3)

    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 10, method: 'model.health', params: {} }))
      const r10 = await waitForRpc(socket, 10)
      const health = r10.result as Array<{ modelId: string; successes: number; failures: number; totalTokens: number; totalSeconds: number; lastError: string | null; lastAt: string | null }>

      expect(health.length).toBe(2)
      const m1 = health.find((h) => h.modelId === 'p/m1')!
      expect(m1.successes).toBe(1)
      expect(m1.failures).toBe(1)
      expect(m1.totalTokens).toBe(3000)
      expect(m1.totalSeconds).toBe(15000)
      expect(m1.lastError).toBe('timeout')
      expect(m1.lastAt).toBeDefined()

      const m2 = health.find((h) => h.modelId === 'p/m2')!
      expect(m2.successes).toBe(1)
      expect(m2.failures).toBe(0)
      expect(m2.totalTokens).toBe(500)
      expect(m2.totalSeconds).toBe(3000)
      expect(m2.lastError).toBeNull()

      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('model.update, model.reorder and model.fetch work over RPC', async () => {
    const storeDir = path.join(root, 's8')
    fs.mkdirSync(storeDir, { recursive: true })
    fs.writeFileSync(
      path.join(storeDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, priority: 0, enabled: true, schemaVersion: 2 },
        { id: 'p/m2', provider: 'p', quality: 50, priority: 1, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const binDir = path.join(root, 's8-bin')
    fs.mkdirSync(binDir, { recursive: true })
    const stub = path.join(binDir, 'opencode')
    fs.writeFileSync(stub, '#!/bin/sh\nprintf "r/alpha\\nr/beta\\ns/gamma\\n"\n', 'utf8')
    fs.chmodSync(stub, 0o755)
    const oldPath = process.env.PATH
    process.env.PATH = binDir + path.delimiter + (oldPath || '')
    const store = new FileStore(storeDir)
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 20, method: 'model.fetch', params: { provider: 'r' } }))
      const r20 = await waitForRpc(socket, 20)
      expect(r20.result).toEqual(['r/alpha', 'r/beta'])

      socket.send(JSON.stringify({ id: 21, method: 'model.update', params: { id: 'p/m1', quality: 77, contextWindow: 128000 } }))
      const r21 = await waitForRpc(socket, 21)
      const updated = (r21.result as Array<{ id: string; quality: number; contextWindow?: number }>).find((m) => m.id === 'p/m1')!
      expect(updated.quality).toBe(77)
      expect(updated.contextWindow).toBe(128000)

      socket.send(JSON.stringify({ id: 22, method: 'model.reorder', params: { ids: ['p/m2', 'p/m1'] } }))
      const r22 = await waitForRpc(socket, 22)
      const reordered = r22.result as Array<{ id: string; priority: number }>
      expect(reordered.map((m) => m.id)).toEqual(['p/m2', 'p/m1'])
      expect(reordered.map((m) => m.priority)).toEqual([0, 1])

      socket.send(JSON.stringify({ id: 23, method: 'model.update', params: {
        id: 'p/m1', enabled: false, contextWindow: null, price: { input: 2 },
      } }))
      const r23 = await waitForRpc(socket, 23)
      const edited = (r23.result as Array<{ id: string; enabled: boolean; contextWindow?: number; price?: Record<string, number> }>).find((m) => m.id === 'p/m1')!
      expect(edited.enabled).toBe(false)
      expect(edited.contextWindow).toBeUndefined()
      expect(edited.price).toEqual({ input: 2 })

      socket.send(JSON.stringify({ id: 24, method: 'model.update', params: { id: 'p/m1', quality: 200 } }))
      const r24 = await waitForRpc(socket, 24)
      expect(r24.error).toBeDefined()

      socket.send(JSON.stringify({ id: 25, method: 'model.update', params: { id: 'p/m1', contextWindow: 0 } }))
      const r25 = await waitForRpc(socket, 25)
      expect(r25.error).toBeDefined()
      socket.close()
    } finally {
      process.env.PATH = oldPath
      await server.stop()
    }
  })

  it('model.sync imports missing models from opencode and returns the merged list', async () => {
    const storeDir = path.join(root, 's10')
    fs.mkdirSync(storeDir, { recursive: true })
    fs.writeFileSync(
      path.join(storeDir, 'models.json'),
      JSON.stringify([
        { id: 'p/m1', provider: 'p', quality: 90, priority: 0, enabled: true, schemaVersion: 2 },
      ]),
      'utf8',
    )
    const binDir = path.join(root, 's10-bin')
    fs.mkdirSync(binDir, { recursive: true })
    const stub = path.join(binDir, 'opencode')
    fs.writeFileSync(stub, '#!/bin/sh\nprintf "p/m1\\np/m2\\nq/m3\\n"\n', 'utf8')
    fs.chmodSync(stub, 0o755)
    const oldPath = process.env.PATH
    process.env.PATH = binDir + path.delimiter + (oldPath || '')
    const store = new FileStore(storeDir)
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 30, method: 'model.sync', params: {} }))
      const r30 = await waitForRpc(socket, 30)
      const synced = r30.result as Array<{ id: string; provider: string; enabled: boolean; priority: number; quality?: number }>
      expect(synced.map((m) => m.id)).toEqual(['p/m1', 'p/m2', 'q/m3'])
      expect(synced.find((m) => m.id === 'p/m1')!.quality).toBe(90) // existing entry preserved
      expect(synced.find((m) => m.id === 'p/m2')!.enabled).toBe(true) // imported enabled by default

      socket.send(JSON.stringify({ id: 31, method: 'model.sync', params: { enable: false } }))
      const r31 = await waitForRpc(socket, 31)
      const syncedAgain = r31.result as Array<{ id: string; enabled: boolean }>
      expect(syncedAgain.find((m) => m.id === 'p/m2')!.enabled).toBe(true) // existing entry preserved

      const onDisk = JSON.parse(fs.readFileSync(path.join(storeDir, 'models.json'), 'utf8')) as Array<{ id: string }>
      expect(onDisk.map((m) => m.id)).toEqual(['p/m1', 'p/m2', 'q/m3'])

      socket.close()
    } finally {
      process.env.PATH = oldPath
      await server.stop()
    }
  })

  it('model.sync with enable: false imports missing models as disabled', async () => {
    const storeDir = path.join(root, 's11')
    fs.mkdirSync(storeDir, { recursive: true })
    fs.writeFileSync(path.join(storeDir, 'models.json'), '[]', 'utf8')
    const binDir = path.join(root, 's11-bin')
    fs.mkdirSync(binDir, { recursive: true })
    const stub = path.join(binDir, 'opencode')
    fs.writeFileSync(stub, '#!/bin/sh\nprintf "q/m4\\n"\n', 'utf8')
    fs.chmodSync(stub, 0o755)
    const oldPath = process.env.PATH
    process.env.PATH = binDir + path.delimiter + (oldPath || '')
    const store = new FileStore(storeDir)
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 32, method: 'model.sync', params: { enable: false } }))
      const r32 = await waitForRpc(socket, 32)
      const synced = r32.result as Array<{ id: string; enabled: boolean }>
      expect(synced.map((m) => m.id)).toEqual(['q/m4'])
      expect(synced.find((m) => m.id === 'q/m4')!.enabled).toBe(false)

      socket.close()
    } finally {
      process.env.PATH = oldPath
      await server.stop()
    }
  })

  it('task.add persists autonomyPreset and policy.effective returns compiled dials/gates', async () => {
    const store = new FileStore(path.join(root, 's9'))
    store.writeProject({
      id: 'p1', name: 'P1', repoPath: path.join(root, 's9-repo'),
      created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z', schemaVersion: 2,
    })
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 30, method: 'task.add', params: {
        pid: 'p1', oid: 'auto-obj', title: 'Auto', planPath: 'TODO.md',
        autonomy: 'L4', autonomyPreset: 'interactive', routingMode: 'quality', qualityFloor: 60,
        maxIterations: 4, maxAttempts: 3,
        acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
      } }))
      const r30 = await waitForRpc(socket, 30)
      const created = r30.result as { autonomy?: string; autonomyPreset?: string; routingMode?: string; qualityFloor?: number; maxIterations?: number; maxAttempts?: number }
      expect(created.autonomy).toBe('L4')
      expect(created.autonomyPreset).toBe('interactive')
      expect(created.routingMode).toBe('quality')
      expect(created.qualityFloor).toBe(60)
      expect(created.maxIterations).toBe(4)
      expect(created.maxAttempts).toBe(3)

      socket.send(JSON.stringify({ id: 31, method: 'policy.effective', params: { pid: 'p1', oid: 'auto-obj' } }))
      const r31 = await waitForRpc(socket, 31)
      const policy = r31.result as {
        level: string; presetName: string
        dials: Record<string, { value: number }>
        gates: string[]
      }
      expect(policy.level).toBe('L4')
      expect(policy.presetName).toBe('interactive')
      expect(policy.dials.rigor.value).toBe(2)
      expect(policy.dials.oversight.value).toBe(2)
      expect(policy.gates).toContain('human-approval')

      socket.send(JSON.stringify({ id: 32, method: 'task.add', params: {
        pid: 'p1', oid: 'bad-obj', title: 'Bad', autonomyPreset: 'nope',
      } }))
      const r32 = await waitForRpc(socket, 32)
      expect(r32.error).toBeDefined()

      socket.send(JSON.stringify({ id: 33, method: 'task.add', params: {
        pid: 'p1', oid: 'bad-bounds', title: 'Bad', maxIterations: 0,
      } }))
      const r33 = await waitForRpc(socket, 33)
      expect(r33.error).toBeDefined()

      socket.send(JSON.stringify({ id: 34, method: 'task.add', params: {
        pid: 'p1', oid: 'bad-attempts', title: 'Bad', maxAttempts: 1.5,
      } }))
      const r34 = await waitForRpc(socket, 34)
      expect(r34.error).toBeDefined()
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('runner.status and step.list expose queue state and per-step results', async () => {
    const store = new FileStore(path.join(root, 's17'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's17-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one'))
    const run = { ...newFlowRun('o1', 'verify', 'run-1'), status: 'completed' as const, startedAt: '2026-01-01T00:00:00.000Z' }
    store.writeFlowRun('p1', 'o1', run)
    store.writeStepRun('p1', 'o1', 'run-1', {
      id: 'run-1-typecheck', flowRunId: 'run-1', stepId: 'typecheck', type: 'probe',
      status: 'completed', schemaVersion: 2,
    })
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 100, method: 'runner.status', params: {} }))
      const r100 = await waitForRpc(socket, 100)
      const status = r100.result as { running: boolean; current: unknown; queue: unknown[] }
      expect(typeof status.running).toBe('boolean')
      expect(status.queue).toEqual([])

      socket.send(JSON.stringify({ id: 101, method: 'step.list', params: { pid: 'p1', oid: 'o1', runId: 'run-1' } }))
      const r101 = await waitForRpc(socket, 101)
      const steps = r101.result as Array<{ stepId: string; status: string }>
      expect(steps.map((s) => s.stepId)).toEqual(['typecheck'])
      expect(steps[0].status).toBe('completed')
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('proposal.accept/reject on a gate proposal resumes or abandons the flow', async () => {
    const store = new FileStore(path.join(root, 's18'))
    const repo = path.join(root, 's18-repo')
    fs.mkdirSync(repo, { recursive: true })
    store.writeProject(newProject('p1', 'P1', repo))
    store.writeObjective('p1', newObjective('p1', 'o1', 'Gate accept', 'one'))
    store.writeObjective('p1', newObjective('p1', 'o2', 'Gate reject', 'two'))
    const flowDef = newFlowDef('human-flow', 'Human flow', [
      { id: 'approve', type: 'human', name: 'approve', config: { prompt: 'Approve?' } },
      { id: 'emit', type: 'emit', name: 'emit', config: { path: 'gate.md', content: 'approved' } },
    ])
    await runFlow(store, 'p1', 'o1', flowDef)
    await runFlow(store, 'p1', 'o2', flowDef)
    const prop1 = store.listProposals('p1', 'o1')[0]
    const prop2 = store.listProposals('p1', 'o2')[0]
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 110, method: 'proposal.accept', params: {
        pid: 'p1', oid: 'o1', id: prop1.id, reason: 'go',
      } }))
      const r110 = await waitForRpc(socket, 110)
      const accepted = r110.result as { decision: string; status: string }
      expect(accepted.decision).toBe('approve')
      expect(accepted.status).toBe('achieved')
      expect(store.readObjective('p1', 'o1')?.status).toBe('achieved')
      expect(fs.existsSync(path.join(store.objectiveDir('p1', 'o1'), 'gate.md'))).toBe(true)

      socket.send(JSON.stringify({ id: 111, method: 'proposal.reject', params: {
        pid: 'p1', oid: 'o2', id: prop2.id, reason: 'no',
      } }))
      const r111 = await waitForRpc(socket, 111)
      const rejected = r111.result as { decision: string }
      expect(rejected.decision).toBe('reject')
      expect(store.readObjective('p1', 'o2')?.status).toBe('abandoned')
      expect(store.listFeedback('p1', 'o2').some((f) => f.source === 'gate:reject')).toBe(true)
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('model.add accepts contextWindow and price metadata', async () => {
    const store = new FileStore(path.join(root, 's19'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))
      socket.send(JSON.stringify({ id: 120, method: 'model.add', params: {
        id: 'p/m', provider: 'p', quality: 70, contextWindow: 128000, price: { input: 1, output: 2 },
      } }))
      const r120 = await waitForRpc(socket, 120)
      const models = r120.result as Array<{ id: string; contextWindow?: number; price?: Record<string, number> }>
      expect(models[0].contextWindow).toBe(128000)
      expect(models[0].price).toEqual({ input: 1, output: 2 })
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('gate.resume approves a paused human step and completes the flow', async () => {
    const storeDir = path.join(root, 's10')
    const repo = path.join(root, 's10-repo')
    fs.mkdirSync(repo, { recursive: true })
    const store = new FileStore(storeDir)
    store.writeProject(newProject('p1', 'P1', repo))
    store.writeObjective('p1', newObjective('p1', 'o1', 'Gate', 'Gate test'))
    const flowDef = newFlowDef('human-flow', 'Human flow', [
      { id: 'approve', type: 'human', name: 'approve', config: { prompt: 'Approve?' } },
      { id: 'emit', type: 'emit', name: 'emit', config: { path: 'gate.md', content: 'approved' } },
    ])
    const paused = await runFlow(store, 'p1', 'o1', flowDef)
    expect(paused.status).toBe('paused')
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 40, method: 'gate.resume', params: {
        pid: 'p1', oid: 'o1', decision: 'approve', reason: 'looks good',
      } }))
      const r40 = await waitForRpc(socket, 40)
      const result = r40.result as { status: string; proposal: { status: string; decidedBy: string; reason: string } }
      expect(result.status).toBe('achieved')
      expect(result.proposal.status).toBe('accepted')
      expect(result.proposal.decidedBy).toBe('user')
      expect(result.proposal.reason).toBe('looks good')
      expect(store.readObjective('p1', 'o1')?.status).toBe('achieved')
      expect(fs.existsSync(path.join(store.objectiveDir('p1', 'o1'), 'gate.md'))).toBe(true)
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('proposal.list scopes per project and accept/reject records audit + feedback', async () => {
    const store = new FileStore(path.join(root, 's11'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's11-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one'))
    store.writeObjective('p1', newObjective('p1', 'o2', 'O2', 'two'))
    const propA = newProposal('run-a', 'dial', 'agent', {
      id: 'prop-a', before: { rigor: 1 }, after: { rigor: 2 },
    })
    const propB = newProposal('run-b', 'grant', 'agent', {
      id: 'prop-b', before: {}, after: { 'repo.write': { enabled: true } },
    })
    store.appendProposal('p1', 'o1', propA)
    store.appendProposal('p1', 'o2', propB)

    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 50, method: 'proposal.list', params: { pid: 'p1' } }))
      const r50 = await waitForRpc(socket, 50)
      const all = r50.result as Array<{ id: string; objectiveId: string }>
      expect(all.map((x) => x.id).sort()).toEqual(['prop-a', 'prop-b'])
      expect(all.find((x) => x.id === 'prop-a')?.objectiveId).toBe('o1')

      socket.send(JSON.stringify({ id: 51, method: 'proposal.list', params: { pid: 'p1', oid: 'o2' } }))
      const r51 = await waitForRpc(socket, 51)
      expect((r51.result as Array<{ id: string }>).map((x) => x.id)).toEqual(['prop-b'])

      socket.send(JSON.stringify({ id: 52, method: 'proposal.accept', params: {
        pid: 'p1', oid: 'o1', id: 'prop-a', reason: 'try it',
      } }))
      const r52 = await waitForRpc(socket, 52)
      const accepted = r52.result as { status: string; decidedBy: string; reason: string; decidedAt: string }
      expect(accepted.status).toBe('accepted')
      expect(accepted.decidedBy).toBe('user')
      expect(accepted.reason).toBe('try it')
      expect(accepted.decidedAt).toBeDefined()

      socket.send(JSON.stringify({ id: 53, method: 'proposal.reject', params: {
        pid: 'p1', oid: 'o2', id: 'prop-b', reason: 'too broad',
      } }))
      const r53 = await waitForRpc(socket, 53)
      expect((r53.result as { status: string }).status).toBe('rejected')
      const feedback = store.listFeedback('p1', 'o2')
      expect(feedback).toHaveLength(1)
      expect(feedback[0].source).toBe('proposal:reject')
      expect(feedback[0].signal.proposalId).toBe('prop-b')
      expect(feedback[0].signal.reason).toBe('too broad')

      socket.send(JSON.stringify({ id: 54, method: 'proposal.accept', params: {
        pid: 'p1', oid: 'o1', id: 'prop-a',
      } }))
      const r54 = await waitForRpc(socket, 54)
      expect(r54.error).toBeDefined()
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('proposal.add creates a pending user proposal and validates kind', async () => {
    const store = new FileStore(path.join(root, 's11b'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's11b-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 55, method: 'proposal.add', params: {
        pid: 'p1', oid: 'o1', kind: 'dial', reason: 'raise rigor',
        before: { rigor: 1 }, after: { rigor: 2 },
      } }))
      const r55 = await waitForRpc(socket, 55)
      const prop = r55.result as { id: string; kind: string; actor: string; status: string; reason: string }
      expect(prop.kind).toBe('dial')
      expect(prop.actor).toBe('user')
      expect(prop.status).toBe('pending')
      expect(prop.reason).toBe('raise rigor')
      const stored = store.listProposals('p1', 'o1')
      expect(stored).toHaveLength(1)
      expect(stored[0].before).toEqual({ rigor: 1 })
      expect(stored[0].after).toEqual({ rigor: 2 })

      socket.send(JSON.stringify({ id: 56, method: 'proposal.add', params: {
        pid: 'p1', oid: 'o1', kind: 'bogus',
      } }))
      const r56 = await waitForRpc(socket, 56)
      expect(r56.error).toBeDefined()

      socket.send(JSON.stringify({ id: 57, method: 'proposal.accept', params: {
        pid: 'p1', oid: 'o1', id: prop.id, reason: 'ok',
      } }))
      const r57 = await waitForRpc(socket, 57)
      expect((r57.result as { status: string }).status).toBe('accepted')
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('task.archive moves an objective directory and task.delete removes it with confirmation', async () => {
    const store = new FileStore(path.join(root, 's11c'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's11c-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one'))
    store.writeObjective('p1', newObjective('p1', 'o2', 'O2', 'two'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 58, method: 'task.archive', params: { pid: 'p1', oid: 'o1' } }))
      const r58 = await waitForRpc(socket, 58)
      const archived = r58.result as { ok: boolean; objectiveId: string; archivedPath: string }
      expect(archived.ok).toBe(true)
      expect(fs.existsSync(archived.archivedPath)).toBe(true)
      expect(store.readObjective('p1', 'o1')).toBeUndefined()
      expect(store.listObjectives('p1').map((o) => o.id)).toEqual(['o2'])

      socket.send(JSON.stringify({ id: 59, method: 'task.delete', params: { pid: 'p1', oid: 'o2' } }))
      const r59 = await waitForRpc(socket, 59)
      expect(r59.error).toBeDefined()
      expect(store.readObjective('p1', 'o2')).toBeDefined()

      socket.send(JSON.stringify({ id: 60, method: 'task.delete', params: { pid: 'p1', oid: 'o2', confirm: true } }))
      const r60 = await waitForRpc(socket, 60)
      expect((r60.result as { ok: boolean }).ok).toBe(true)
      expect(store.readObjective('p1', 'o2')).toBeUndefined()
      expect(fs.existsSync(store.objectiveDir('p1', 'o2'))).toBe(false)
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('project ceilings clamp effective policy and agent weakening proposals are rejected', async () => {
    const store = new FileStore(path.join(root, 's12'))
    const repo = path.join(root, 's12-repo')
    fs.mkdirSync(repo, { recursive: true })
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 60, method: 'project.add', params: {
        id: 'p1', name: 'P1', repoPath: repo, maxAutonomy: 'L1', push: false,
      } }))
      const r60 = await waitForRpc(socket, 60)
      expect((r60.result as { maxAutonomy?: string }).maxAutonomy).toBe('L1')
      store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one', { autonomy: 'L4' }))

      socket.send(JSON.stringify({ id: 61, method: 'policy.effective', params: { pid: 'p1', oid: 'o1' } }))
      const r61 = await waitForRpc(socket, 61)
      const policy = r61.result as {
        level: string; ceiling: string; push: boolean
        grants: Record<string, { enabled?: boolean }>
      }
      expect(policy.level).toBe('L1')
      expect(policy.ceiling).toBe('L1')
      expect(policy.push).toBe(false)
      expect(policy.grants['repo.write']?.enabled).not.toBe(true)
      expect(policy.grants['git.push']?.enabled).not.toBe(true)

      store.appendProposal('p1', 'o1', newProposal('run-1', 'objective', 'agent', {
        id: 'prop-weaken',
        before: {
          acceptance: [{ probe: 'verify', op: 'pass', target: true }],
          budget: { maxTokens: 100, onExhaustion: 'stop' },
          grants: { 'repo.read': { enabled: true } },
          maxAutonomy: 'L1',
          push: false,
        },
        after: {
          acceptance: [],
          budget: { maxTokens: 200, onExhaustion: 'stop' },
          grants: { 'repo.read': { enabled: true }, 'git.push': { enabled: true } },
          maxAutonomy: 'L4',
          push: true,
        },
      }))
      socket.send(JSON.stringify({ id: 62, method: 'proposal.accept', params: {
        pid: 'p1', oid: 'o1', id: 'prop-weaken',
      } }))
      const r62 = await waitForRpc(socket, 62)
      expect(r62.error).toBeDefined()
      expect(String(r62.error)).toContain('weakens contract')
      expect(store.listProposals('p1', 'o1')[0].status).toBe('pending')
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('artifact RPCs add, list, curate and prune', async () => {
    const store = new FileStore(path.join(root, 's13'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's13-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 70, method: 'artifact.add', params: {
        pid: 'p1', oid: 'o1', kind: 'log', fileName: 'run.log', durable: false,
      } }))
      const r70 = await waitForRpc(socket, 70)
      const added = r70.result as { artifact: { id: string; keep: boolean } }
      expect(added.artifact.keep).toBe(true)

      socket.send(JSON.stringify({ id: 71, method: 'artifact.list', params: { pid: 'p1', oid: 'o1' } }))
      const r71 = await waitForRpc(socket, 71)
      expect((r71.result as unknown[]).length).toBe(1)

      socket.send(JSON.stringify({ id: 72, method: 'artifact.curate', params: {
        pid: 'p1', oid: 'o1', id: added.artifact.id, keep: false,
      } }))
      const r72 = await waitForRpc(socket, 72)
      expect((r72.result as { keep: boolean }).keep).toBe(false)

      socket.send(JSON.stringify({ id: 73, method: 'artifact.prune', params: { pid: 'p1', oid: 'o1' } }))
      const r73 = await waitForRpc(socket, 73)
      const pruned = r73.result as { removed: string[]; artifacts: unknown[] }
      expect(pruned.removed).toEqual([added.artifact.id])
      expect(pruned.artifacts).toEqual([])

      socket.send(JSON.stringify({ id: 74, method: 'artifact.add', params: {
        pid: 'p1', oid: 'o1', kind: 'recording', fileName: 'demo.mp4', durable: true,
      } }))
      const r74 = await waitForRpc(socket, 74)
      expect(r74.error).toBeDefined()
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('feedback.add records voluntary review verdicts and feedback.list returns them', async () => {
    const store = new FileStore(path.join(root, 's14'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's14-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 80, method: 'feedback.add', params: {
        pid: 'p1', oid: 'o1', verdict: 'revise', rating: 3,
        comment: 'tighten the narrative', target: 'report.md',
      } }))
      const r80 = await waitForRpc(socket, 80)
      const fb = r80.result as { kind: string; source: string; signal: Record<string, unknown> }
      expect(fb.kind).toBe('voluntary')
      expect(fb.source).toBe('user:review')
      expect(fb.signal.verdict).toBe('revise')
      expect(fb.signal.rating).toBe(3)
      expect(fb.signal.comment).toBe('tighten the narrative')
      expect(fb.signal.target).toBe('report.md')

      socket.send(JSON.stringify({ id: 81, method: 'feedback.list', params: { pid: 'p1', oid: 'o1' } }))
      const r81 = await waitForRpc(socket, 81)
      expect((r81.result as unknown[]).length).toBe(1)
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('cleanup.run prunes old flow runs for an objective', async () => {
    const store = new FileStore(path.join(root, 's16'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's16-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one', { status: 'achieved' }))
    for (let i = 1; i <= 3; i++) {
      store.writeFlowRun('p1', 'o1', {
        ...newFlowRun('o1', 'verify', `run-${i}`),
        status: 'completed' as const,
        startedAt: `2026-01-0${i}T00:00:00.000Z`,
      })
    }
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))
      socket.send(JSON.stringify({ id: 91, method: 'cleanup.run', params: {
        pid: 'p1', oid: 'o1', keepRuns: 1,
      } }))
      const r91 = await waitForRpc(socket, 91)
      const result = r91.result as { removedRuns: string[] }
      expect(result.removedRuns.sort()).toEqual(['run-1', 'run-2'])
      expect(store.listFlowRuns('p1', 'o1').map((r) => r.id)).toEqual(['run-3'])
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('trajectory.get returns the aggregated objective summary', async () => {
    const store = new FileStore(path.join(root, 's15'))
    store.writeProject(newProject('p1', 'P1', path.join(root, 's15-repo')))
    store.writeObjective('p1', newObjective('p1', 'o1', 'O1', 'one', { status: 'achieved' }))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))
      socket.send(JSON.stringify({ id: 90, method: 'trajectory.get', params: { pid: 'p1', oid: 'o1' } }))
      const r90 = await waitForRpc(socket, 90)
      const summary = r90.result as { objectiveId: string; runs: unknown[]; decisions: { total: number } }
      expect(summary.objectiveId).toBe('o1')
      expect(summary.runs).toEqual([])
      expect(summary.decisions.total).toBe(0)
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('task.add persists a prompt objective and rejects plan+prompt', async () => {
    const store = new FileStore(path.join(root, 's6'))
    store.writeProject({
      id: 'p1', name: 'P1', repoPath: path.join(root, 's6-repo'),
      created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z', schemaVersion: 2,
    })
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 10, method: 'task.add', params: {
        pid: 'p1', oid: 'prompt-obj', title: 'Prompt', prompt: 'hello world',
        deadline: '2026-12-31',
        acceptance: [{ probe: 'verify', op: 'pass', target: true }],
      } }))
      const r10 = await waitForRpc(socket, 10)
      expect((r10.result as { prompt?: string; deadline?: string }).prompt).toBe('hello world')
      expect((r10.result as { deadline?: string }).deadline).toBe('2026-12-31')
      expect(store.readObjective('p1', 'prompt-obj')?.prompt).toBe('hello world')
      expect(store.readObjective('p1', 'prompt-obj')?.deadline).toBe('2026-12-31')

      socket.send(JSON.stringify({ id: 11, method: 'task.add', params: {
        pid: 'p1', oid: 'both', title: 'Both', planPath: 'TODO.md', prompt: 'hi',
      } }))
      const r11 = await waitForRpc(socket, 11)
      expect(r11.error).toBeDefined()
      expect(store.readObjective('p1', 'both')).toBeUndefined()
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('prompt.presets lists the preset templates', async () => {
    const store = new FileStore(path.join(root, 's7'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))
      socket.send(JSON.stringify({ id: 12, method: 'prompt.presets', params: {} }))
      const r12 = await waitForRpc(socket, 12)
      const presets = r12.result as Array<{ id: string; needsPlan: boolean; template: string }>
      expect(presets.map((p) => p.id)).toContain('continue-plan')
      expect(presets.find((p) => p.id === 'continue-plan')?.needsPlan).toBe(true)
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('project.update validates and persists project settings', async () => {
    const store = new FileStore(path.join(root, 's21'))
    const repo = path.join(root, 's21-repo')
    fs.mkdirSync(repo, { recursive: true })
    store.writeProject(newProject('p1', 'Original', repo))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      const newRepo = path.join(root, 's21-repo-renamed')
      socket.send(JSON.stringify({ id: 400, method: 'project.update', params: {
        pid: 'p1', name: 'Renamed', repoPath: newRepo, maxAutonomy: 'L4', push: true,
        artifacts: { dir: 'artifacts', retentionDays: 7 },
      } }))
      const r400 = await waitForRpc(socket, 400)
      expect(r400.error).toBeUndefined()
      const updated = r400.result as { name: string; repoPath: string; maxAutonomy?: string; push?: boolean; artifacts?: { dir?: string; retentionDays?: number } }
      expect(updated.name).toBe('Renamed')
      expect(updated.repoPath).toBe(newRepo)
      expect(updated.maxAutonomy).toBe('L4')
      expect(updated.push).toBe(true)
      expect(updated.artifacts).toEqual({ dir: 'artifacts', retentionDays: 7 })
      const persisted = store.readProject('p1')!
      expect(persisted.name).toBe('Renamed')
      expect(persisted.artifacts?.retentionDays).toBe(7)

      socket.send(JSON.stringify({ id: 401, method: 'project.update', params: {
        pid: 'p1', maxAutonomy: null, artifacts: {},
      } }))
      const r401 = await waitForRpc(socket, 401)
      expect(r401.error).toBeUndefined()
      const cleared = store.readProject('p1')!
      expect(cleared.maxAutonomy).toBeUndefined()
      expect(cleared.artifacts).toBeUndefined()

      for (const [id, params] of [
        [402, { pid: 'p1', maxAutonomy: 'L9' }],
        [403, { pid: 'p1', artifacts: { retentionDays: 0 } }],
        [404, { pid: 'p1', push: 'yes' }],
        [405, { pid: 'p1', name: '' }],
        [406, { pid: 'missing', name: 'Nope' }],
      ] as const) {
        socket.send(JSON.stringify({ id, method: 'project.update', params }))
        const res = await waitForRpc(socket, id)
        expect(res.error).toBeDefined()
      }
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('preflight.get returns checks and rejects artifact paths escaping the repo', async () => {
    const store = new FileStore(path.join(root, 's22'))
    const repo = path.join(root, 's22-repo')
    fs.mkdirSync(repo, { recursive: true })
    cp.spawnSync('git', ['init'], { cwd: repo, encoding: 'utf8' })
    const stub = path.join(root, 's22-opencode')
    fs.writeFileSync(stub, '#!/bin/sh\nexit 0\n', 'utf8')
    fs.chmodSync(stub, 0o755)
    const project = newProject('p1', 'P1', repo)
    store.writeProject(project)
    const escaping = newProject('p2', 'P2', repo)
    escaping.artifacts = { dir: '../outside' }
    store.writeProject(escaping)
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      socket.send(JSON.stringify({ id: 410, method: 'preflight.get', params: { pid: 'p1', binary: stub } }))
      const r410 = await waitForRpc(socket, 410)
      const result = r410.result as { ok: boolean; checks: Array<{ name: string; ok: boolean; detail: string }> }
      expect(result.ok).toBe(true)
      expect(result.checks.map((c) => c.name)).toContain('gitRepo')
      expect(result.checks.find((c) => c.name === 'opencode')?.ok).toBe(true)
      expect(result.checks.find((c) => c.name === 'dataDirWritable')?.ok).toBe(true)

      socket.send(JSON.stringify({ id: 411, method: 'preflight.get', params: { pid: 'p2', binary: stub } }))
      const r411 = await waitForRpc(socket, 411)
      const bad = r411.result as { ok: boolean; checks: Array<{ name: string; ok: boolean; detail: string }> }
      expect(bad.ok).toBe(false)
      const guard = bad.checks.find((c) => c.name === 'artifactPathGuard')!
      expect(guard.ok).toBe(false)
      expect(guard.detail).toContain('escapes repo')
      socket.close()
    } finally {
      await server.stop()
    }
  })

  it('broadcasts bus events to connected WebSocket clients', async () => {
    const store = new FileStore(path.join(root, 's3'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))

      bus.emit({ kind: 'project.write', project: 'p1', at: 'now' })

      const msg = (await waitForMessage(socket)) as { type?: string; event?: unknown }
      expect(msg.type).toBe('event')
      expect((msg.event as { kind: string }).kind).toBe('project.write')

      socket.close()
    } finally {
      await server.stop()
    }
  })
})
