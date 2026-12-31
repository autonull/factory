import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import WebSocket from 'ws'
import { FileStore } from '../packages/core/src/store.js'
import { createBus } from '../packages/core/src/events.js'
import { createServer } from '../packages/core/src/server.js'
import { newFlowRun, newProject, now } from '../packages/core/src/types.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-transition-'))
const FIXTURE = path.join(process.cwd(), 'tests', 'fixtures', 'fake-opencode.mjs')
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(check: () => boolean, ms = 15000): Promise<void> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (check()) return
    await sleep(25)
  }
  throw new Error('timed out waiting for condition')
}

function waitForRpc(
  socket: WebSocket,
  id: number,
): Promise<{ id?: unknown; result?: unknown; error?: unknown }> {
  return new Promise((resolve, reject) => {
    const onMessage = (data: unknown): void => {
      try {
        const msg = JSON.parse(String(data)) as { id?: unknown; result?: unknown; error?: unknown }
        if (msg.id !== id) return
        socket.off('message', onMessage)
        resolve(msg)
      } catch {
        // ignore event frames
      }
    }
    socket.on('message', onMessage)
    socket.once('error', reject)
  })
}

describe('transition readiness', () => {
  it('queued plan objective completes unattended across transient failure and restart', async () => {
    const dir = path.join(root, 'e2e')
    const repo = path.join(dir, 'repo')
    fs.mkdirSync(repo, { recursive: true })
    const planAbs = path.join(repo, 'TODO.md')
    fs.writeFileSync(planAbs, '- [ ] one\n', 'utf8')
    const stateFile = path.join(dir, 'fail-state.json')
    const bin = path.join(dir, 'opencode.sh')
    fs.writeFileSync(
      bin,
      `#!/bin/sh\nexec node "${FIXTURE}" "$@" --tick-plan "${planAbs}" --fail-count 1 --fail-state "${stateFile}"\n`,
      'utf8',
    )
    fs.chmodSync(bin, 0o755)

    const dataDir = path.join(dir, 'data')
    const store = new FileStore(dataDir)
    store.writeProject(newProject('proj', 'Proj', repo))

    const oldBin = process.env.AUTOFACTORY_OPENCODE_BIN
    const oldModel = process.env.AUTOFACTORY_MODEL
    const oldDelay = process.env.AUTOFACTORY_RETRY_DELAY_MS
    process.env.AUTOFACTORY_OPENCODE_BIN = bin
    process.env.AUTOFACTORY_MODEL = 'fake/m'
    process.env.AUTOFACTORY_RETRY_DELAY_MS = '5000'
    let server1: Awaited<ReturnType<typeof createServer>> | undefined
    try {
      const bus1 = createBus(store)
      server1 = await createServer(store, bus1, { port: 0 })
      await server1.start()
      const addr = (server1.app as any).server.address() as { port: number }
      const socket = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`)
      await new Promise((resolve) => socket.once('open', resolve))
      socket.send(JSON.stringify({ id: 1, method: 'task.add', params: {
        pid: 'proj',
        oid: 'e2e-obj',
        title: 'E2E',
        statement: 'E2E plan',
        planPath: 'TODO.md',
        maxIterations: 2,
        maxAttempts: 2,
        acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
      } }))
      const created = await waitForRpc(socket, 1)
      expect(created.error).toBeUndefined()

      await waitFor(() =>
        store.listDecisions('proj', 'e2e-obj')
          .some((d) => d.reason.includes('auto-retry queued')),
      )
      expect(store.readObjective('proj', 'e2e-obj')?.status).toBe('active')
      socket.close()
      await server1.stop()
      server1 = undefined

      // Simulate a crash mid-restart leaving a stale running flow run.
      store.writeFlowRun('proj', 'e2e-obj', {
        ...newFlowRun('e2e-obj', 'continue-plan-loop', 'run-stale'),
        status: 'running',
        startedAt: now(),
      })
      process.env.AUTOFACTORY_RETRY_DELAY_MS = '10'

      const bus2 = createBus(store)
      const server2 = await createServer(store, bus2, { port: 0 })
      await server2.start()
      try {
        await waitFor(() => store.readObjective('proj', 'e2e-obj')?.status === 'achieved')
        expect(store.readFlowRun('proj', 'e2e-obj', 'run-stale')?.status).toBe('abandoned')
        const runs = store.listFlowRuns('proj', 'e2e-obj')
          .filter((r) => r.flowDefId === 'continue-plan-loop')
        expect(runs.some((r) => r.status === 'failed')).toBe(true)
        expect(runs.some((r) => r.status === 'completed')).toBe(true)
        expect(
          store.listDecisions('proj', 'e2e-obj')
            .some((d) => d.type === 'retry' && d.reason.includes('auto-retry queued')),
        ).toBe(true)
      } finally {
        await server2.stop()
      }
    } finally {
      if (server1) await server1.stop()
      if (oldBin === undefined) delete process.env.AUTOFACTORY_OPENCODE_BIN
      else process.env.AUTOFACTORY_OPENCODE_BIN = oldBin
      if (oldModel === undefined) delete process.env.AUTOFACTORY_MODEL
      else process.env.AUTOFACTORY_MODEL = oldModel
      if (oldDelay === undefined) delete process.env.AUTOFACTORY_RETRY_DELAY_MS
      else process.env.AUTOFACTORY_RETRY_DELAY_MS = oldDelay
    }
  }, 30000)
})