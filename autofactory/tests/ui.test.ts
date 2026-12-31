import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as vm from 'node:vm'
import { tmpdir } from 'node:os'
import WebSocket from 'ws'
import { FileStore } from '../packages/core/src/store.js'
import { createBus } from '../packages/core/src/events.js'
import { createServer } from '../packages/core/src/server.js'
import { newObjective, newProject } from '../packages/core/src/types.js'
import { continuePlanLoop } from '../packages/core/src/planloop.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-ui-'))
const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

interface RpcClient {
  socket: WebSocket
  events: Array<Record<string, unknown>>
  send: (id: number, method: string, params?: Record<string, unknown>) => Promise<any>
}

async function connect(port: number): Promise<RpcClient> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve())
    socket.once('error', reject)
  })
  const pending = new Map<number, (msg: any) => void>()
  const events: Array<Record<string, unknown>> = []
  socket.on('message', (raw) => {
    const msg = JSON.parse(String(raw))
    if (msg.type === 'event') { events.push(msg.event); return }
    const resolve = pending.get(msg.id)
    if (resolve) { pending.delete(msg.id); resolve(msg) }
  })
  const send = (id: number, method: string, params: Record<string, unknown> = {}) =>
    new Promise<any>((resolve) => {
      pending.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
  return { socket, events, send }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function waitFor(check: () => boolean, ms = 6000): Promise<void> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (check()) return
    await sleep(50)
  }
  throw new Error('timed out waiting for condition')
}

describe('autofactory UI/server integration', () => {
  it('model RPCs add, toggle and remove models in models.json', async () => {
    const store = new FileStore(path.join(root, 'ui-models'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const client = await connect(addr.port)
      const added = await client.send(1, 'model.add', { id: 'p1/model-a', provider: 'p1', quality: 70 })
      expect((added.result as Array<{ id: string }>)[0].id).toBe('p1/model-a')
      let onDisk = JSON.parse(fs.readFileSync(path.join(root, 'ui-models', 'models.json'), 'utf8'))
      expect(onDisk[0].id).toBe('p1/model-a')
      expect(onDisk[0].enabled).toBe(true)
      const toggled = await client.send(2, 'model.setEnabled', { id: 'p1/model-a', enabled: false })
      expect((toggled.result as Array<{ enabled: boolean }>)[0].enabled).toBe(false)
      const removed = await client.send(3, 'model.remove', { id: 'p1/model-a' })
      expect(removed.result).toEqual([])
      onDisk = JSON.parse(fs.readFileSync(path.join(root, 'ui-models', 'models.json'), 'utf8'))
      expect(onDisk).toEqual([])
      client.socket.close()
    } finally {
      await server.stop()
    }
  }, 15000)

  it('task.add enqueues via the server runner and streams events', async () => {
    const dir = path.join(root, 'ui-runner')
    const dataDir = path.join(dir, 'data')
    const repo = path.join(dir, 'repo')
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
    fs.writeFileSync(path.join(repo, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }), 'utf8')
    fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const x = 1\n', 'utf8')
    const store = new FileStore(dataDir)
    store.writeProject(newProject('p1', 'P1', repo))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const client = await connect(addr.port)
      const res = await client.send(1, 'task.add', { pid: 'p1', oid: 'verify-it', title: 'Verify it', statement: 'verify' })
      expect((res.result as { id: string }).id).toBe('verify-it')
      await waitFor(() => store.readObjective('p1', 'verify-it')?.status === 'achieved')
      expect(store.listFlowRuns('p1', 'verify-it').length).toBe(1)
      await waitFor(() => client.events.length > 0)
      expect(client.events.some((e) => typeof e.kind === 'string')).toBe(true)
      client.socket.close()
    } finally {
      await server.stop()
    }
  }, 20000)

  it('planloop emits lm.delta events with text and records usage', async () => {
    const dataDir = path.join(root, 'ui-stream')
    const repo = path.join(root, 'ui-stream-repo')
    fs.mkdirSync(repo, { recursive: true })
    const planPath = path.join(repo, 'TODO.md')
    fs.writeFileSync(planPath, '- [ ] implement the thing\n', 'utf8')
    const store = new FileStore(dataDir)
    store.writeProject(newProject('proj', 'Obj', repo))
    const objective = newObjective('proj', 'obj', 'Stream test', 'Stream', {
      planPath: 'TODO.md',
      acceptance: [{ probe: 'plan.progress', op: 'pass', target: true }],
    })
    store.writeObjective('proj', objective)
    const events: Array<Record<string, unknown>> = []
    store.onEvent((e) => events.push(e as Record<string, unknown>))
    const result = await continuePlanLoop(store, 'proj', 'obj', objective, {
      planPath: 'TODO.md',
      probe: 'plan.progress',
      binary: FIXTURE,
      extraArgs: ['--tick-plan', planPath],
      maxIterations: 3,
    })
    expect(result.status).toBe('achieved')
    const deltas = events.filter((e) => e.kind === 'lm.delta')
    expect(deltas.length).toBeGreaterThan(0)
    expect(deltas.some((e) => typeof e.text === 'string' && e.text.length > 0)).toBe(true)
    expect(store.listUsage('proj', 'obj').length).toBeGreaterThan(0)
  })

  it('stores sessionDispatch and returns TODO/git project info', async () => {
    const dir = path.join(root, 'ui-meta')
    const repo = path.join(dir, 'repo')
    fs.mkdirSync(repo, { recursive: true })
    fs.writeFileSync(path.join(repo, 'TODO.md'), '- [ ] one\n', 'utf8')
    const store = new FileStore(path.join(dir, 'data'))
    store.writeProject(newProject('p1', 'P1', repo))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const client = await connect(addr.port)
      const info = await client.send(1, 'project.info', { pid: 'p1' })
      expect((info.result.todoFiles as string[]).length).toBe(1)
      expect(info.result.git).toBeDefined()
      const res = await client.send(2, 'task.add', {
        pid: 'p1', oid: 'dispatch-test', title: 'Dispatch', statement: 'dispatch',
        sessionDispatch: 'fresh',
      })
      expect(res.result.sessionDispatch).toBe('fresh')
      expect(fs.existsSync(path.join(dir, 'data', 'projects', 'p1', 'objectives', 'dispatch-test', 'objective.json'))).toBe(true)
      client.socket.close()
    } finally {
      await server.stop()
    }
  }, 15000)

  it('dashboard HTML exposes project/objective/model controls and live output', async () => {
    const store = new FileStore(path.join(root, 'ui-html'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const body = await (await fetch(`http://127.0.0.1:${addr.port}/dashboard`)).text()
      for (const marker of [
        'Autofactory Dashboard', '/ws', 'id="nav-models"', 'id="view-models"', 'id="models-list"',
        'id="project-form"', 'id="objective-form"', 'id="live-output"', 'id="model-form"',
        'id="obj-dispatch"', 'id="obj-prompt"', 'id="obj-preset"', 'prompt.presets',
        'id="obj-autonomy-preset"', 'id="obj-policy"', 'policy.effective', 'autonomyPreset',
        'id="gate-resume-btn"', 'gate.resume', 'resumeGate()', 'removeObjective()',
        'id="nav-inbox"', 'id="view-inbox"', 'id="inbox-list"', 'proposal.list', 'proposal.accept', 'proposal.reject', 'decideProposal',
        'id="tab-artifacts"', 'id="artifacts-list"', 'id="tab-feedback"', 'id="feedback-list"', 'id="feedback-form"',
        'artifact.list', 'artifact.curate', 'artifact.prune', 'feedback.list', 'feedback.add',
        'renderReport', 'curateArtifactUI', 'pruneArtifactsUI',
        'id="runner-status"', 'runner.status', 'id="tab-decisions"', 'id="decisions-list"',
        'step.list', 'trajectory.get', 'id="obj-trajectory"', 'id="obj-autonomy"', 'id="proj-max-autonomy"',
        'project.add', 'task.add', 'task.retry', 'task.stop', 'model.add', 'model.setEnabled', 'lm.delta',
        'id="model-fetch"', 'model.fetch', 'id="model-sync"', 'model.sync', 'Sync from opencode',
        'model.update', 'model.reorder', 'editModel', 'reorderModel',
        'id="obj-max-iterations"', 'id="obj-max-attempts"', 'maxIterations', 'maxAttempts',
        'project.update', 'id="project-settings-form"', 'id="settings-project"', 'id="settings-name"',
        'id="settings-repo"', 'id="settings-max-autonomy"', 'id="settings-push"',
        'id="settings-artifacts-dir"', 'id="settings-artifacts-retention"', 'loadProjectSettings',
        'preflight.get', 'id="health-project"', 'id="health-check"', 'id="health-result"',
        'checkHealth', 'renderHealth', 'escapeHtml(c.detail)',
        'id="error-banner"', 'id="error-banner-text"', 'dismissError', 'showError', 'hideConnectionError',
        'updateHash', 'applyHash', 'applyHashOnce', 'location.hash', 'history.replaceState', 'hashchange',
        'model-quality', 'model-priority', 'model-context-window', 'model-price-json', 'model-enabled',
        'id="obj-new-title"', 'aria-label=', 'role="alert"', ':focus-visible', '@media', '.field',
        '.badge.draft', '.badge.blocked', '.badge.abandoned', '--accent-strong', 'background:linear-gradient',
        'id="overview-stats"', 'id="objective-filter"', 'id="objective-status-filter"',
        'id="project-settings-details"', 'id="project-health-details"',
        'openProjectSettings', 'openProjectHealth', 'renderOverview',
        'onSettingsProjectChange', 'onHealthProjectChange', 'stat-value', 'class="empty"',
        'id="obj-status-badge"', 'id="obj-plan-progress-wrap"', 'id="obj-plan-progress-fill"',
        'id="obj-plan-progress-label"', 'id="live-follow"', 'id="live-status"', 'id="live-empty"',
        'copyLiveOutput', 'clearLiveOutput', 'updateLivePanel', 'max iterations:', 'max attempts:',
        'progress-fill', 'currentObjective', 'class="form-grid"', 'class="model-edit-grid"',
        'class="check-field"', "'model.update': 'model saved'", 'Provider filter', 'Fetched model',
        'id="report-copy"', 'id="report-download"', 'copyReport', 'downloadReport', 'reportContent',
        'id="objective-filter-clear"', 'FILTER_KEY', 'localStorage', 'shortcut-hint',
        'chordPrefix', 'initDashboardControls',
        'proposal.add', 'id="proposal-form"', 'id="proposal-objective"', 'id="proposal-kind"',
        'id="proposal-reason"', 'id="proposal-before"', 'id="proposal-after"',
        'submitProposal', 'populateProposalObjectiveSelect',
        'task.archive', 'task.delete', 'archiveObjective', 'deleteObjective',
        'id="nav-timeline"', 'id="view-timeline"', 'id="timeline-list"', 'renderTimeline',
        'id="obj-deadline"', 'deadline:', 'showTimeline',
        'id="timeline-search"', 'id="timeline-type-filter"', 'id="timeline-project-filter"',
        'id="timeline-range-filter"', 'id="timeline-summary"', 'id="timeline-refresh"',
        'refreshTimeline', 'timelineEventCategory', 'timelineEventText', 'timeline-date',
        'populateTimelineProjectFilter', 'view-timeline',
      ]) {
        expect(body).toContain(marker)
      }
      expect(body).not.toContain("prompt('quality")
      expect(body).not.toContain("prompt('priority")
    } finally {
      await server.stop()
    }
  }, 15000)

  it('dashboard inline script parses without syntax errors', async () => {
    const store = new FileStore(path.join(root, 'ui-script'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const body = await (await fetch(`http://127.0.0.1:${addr.port}/dashboard`)).text()
      const match = body.match(/<script>([\s\S]*?)<\/script>/)
      expect(match).not.toBeNull()
      expect(() => new vm.Script(match![1])).not.toThrow()
    } finally {
      await server.stop()
    }
  }, 15000)

  it('dashboard element ids are unique and objective title input is distinct', async () => {
    const store = new FileStore(path.join(root, 'ui-ids'))
    const bus = createBus(store)
    const server = await createServer(store, bus, { port: 0 })
    await server.start()
    try {
      const addr = (server.app as any).server.address() as { port: number }
      const body = await (await fetch(`http://127.0.0.1:${addr.port}/dashboard`)).text()
      const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
      const dupes = ids.filter((id, i) => ids.indexOf(id) !== i)
      expect(dupes).toEqual([])
      expect(body).toContain('id="obj-new-title"')
      expect(body).toContain('id="obj-title"')
    } finally {
      await server.stop()
    }
  }, 15000)
})
