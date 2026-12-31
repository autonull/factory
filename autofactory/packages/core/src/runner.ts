/*
runner.ts — single-threaded FIFO runner + recovery (TODO5 §7/M3.2).
Owns a queue of runnable objectives (oldest first) and runs them one at a
time: continue-plan-loop when the objective has a planPath, otherwise the
built-in verify flow. Objective status moves active -> achieved/failed
based on the flow result. `retry` re-enqueues an objective (new FlowRun, same
session); `cancel` aborts the in-flight LM child (AbortSignal) and marks the
objective abandoned. `stop` aborts any current work and ends the loop.
On start, any FlowRun left `running` from a previous crash is healed to
`abandoned` so the queue cannot stay stuck.

TODO18 L1: per-project lanes — each project has its own queue and at most one
active objective. Different projects run concurrently; same-project objectives
stay serial. Legacy APIs (`getCurrent`, `getQueue`, `isRunning`, `enqueue`,
`cancel`, `stop`, `waitForStop`, `heal`, `recover`) remain compatible.
*/
import { FileStore } from './store.js'
import { continuePlanLoop } from './planloop.js'
import { runFlow } from './flow.js'
import { builtinFlow, builtinPromptFlow } from './flows.js'
import { newDecision, newObjective, now, type FlowDef, type Objective } from './types.js'

export interface RunnerOptions {
  pollIntervalMs?: number
  flowDefs?: Record<string, FlowDef>
  retryDelayMs?: number
}

export interface QueuedObjective {
  pid: string
  oid: string
}

export interface LaneState {
  pid: string
  current: QueuedObjective | null
  queue: QueuedObjective[]
}

const keyOf = (pid: string, oid: string): string => `${pid}/${oid}`

export class Runner {
  private readonly store: FileStore
  private readonly pollIntervalMs: number
  private readonly flowDefs: Record<string, FlowDef>
  private readonly retryDelayMs: number
  private readonly lanes = new Map<string, { queue: QueuedObjective[]; current: QueuedObjective | null }>()
  private readonly controllers = new Map<string, AbortController>()
  private readonly retryTimers = new Set<ReturnType<typeof setTimeout>>()
  private readonly cancelled = new Set<string>()
  private readonly stopWaiters: Array<() => void> = []
  private stopped = false
  private running = false

  constructor(store: FileStore, options: RunnerOptions = {}) {
    this.store = store
    this.pollIntervalMs = options.pollIntervalMs ?? 500
    this.flowDefs = options.flowDefs ?? {}
    const envDelay = Number(process.env.AUTOFACTORY_RETRY_DELAY_MS)
    this.retryDelayMs =
      options.retryDelayMs ??
      (Number.isFinite(envDelay) && envDelay >= 0 ? envDelay : 1000)
  }

  private getLane(pid: string): { queue: QueuedObjective[]; current: QueuedObjective | null } {
    let lane = this.lanes.get(pid)
    if (!lane) {
      lane = { queue: [], current: null }
      this.lanes.set(pid, lane)
    }
    return lane
  }

  enqueue(pid: string, oid: string): void {
    const key = keyOf(pid, oid)
    this.cancelled.delete(key)
    const lane = this.getLane(pid)
    if (lane.current && keyOf(lane.current.pid, lane.current.oid) === key) return
    if (lane.queue.some((q) => keyOf(q.pid, q.oid) === key)) return
    lane.queue.push({ pid, oid })
  }

  /** Legacy: return the first lane's current objective, or null. */
  getCurrent(): QueuedObjective | null {
    for (const lane of this.lanes.values()) {
      if (lane.current) return lane.current
    }
    return null
  }

  /** Legacy: return all queued objectives across all lanes (oldest first). */
  getQueue(): QueuedObjective[] {
    const all: QueuedObjective[] = []
    for (const lane of this.lanes.values()) {
      all.push(...lane.queue)
    }
    return all
  }

  /** New: return per-project lane state. */
  getLanes(): LaneState[] {
    const out: LaneState[] = []
    for (const [pid, lane] of this.lanes) {
      out.push({ pid, current: lane.current, queue: [...lane.queue] })
    }
    return out
  }

  isRunning(): boolean {
    return this.running
  }

  /** Cancel an objective: abort its LM child and mark it abandoned. */
  cancel(pid: string, oid: string): void {
    const key = keyOf(pid, oid)
    this.cancelled.add(key)
    const lane = this.lanes.get(pid)
    if (lane) {
      const idx = lane.queue.findIndex((q) => keyOf(q.pid, q.oid) === key)
      if (idx >= 0) lane.queue.splice(idx, 1)
    }
    const controller = this.controllers.get(key)
    if (controller) controller.abort()
    this.markAbandoned(pid, oid)
    this.store.appendEvent({
      kind: 'objective.cancelled',
      project: pid,
      objective: oid,
      at: now(),
    })
  }

  stop(): void {
    this.stopped = true
    for (const timer of this.retryTimers) clearTimeout(timer)
    this.retryTimers.clear()
    for (const controller of this.controllers.values()) controller.abort()
  }

  async waitForStop(): Promise<void> {
    if (!this.running) return
    await new Promise<void>((resolve) => this.stopWaiters.push(resolve))
  }

  /** Heal stale `running` flow runs left by a previous crash. */
  async heal(): Promise<number> {
    let healed = 0
    for (const project of this.store.listProjects()) {
      for (const objective of this.store.listObjectives(project.id)) {
        for (const run of this.store.listFlowRuns(project.id, objective.id)) {
          if (run.status === 'running') {
            run.status = 'abandoned'
            run.completedAt = now()
            this.store.writeFlowRun(project.id, objective.id, run)
            this.store.appendEvent({
              kind: 'flow-run.healed',
              project: project.id,
              objective: objective.id,
              flowRun: run.id,
              at: now(),
            })
            healed++
          }
        }
      }
    }
    return healed
  }

  /**
   * Recover unfinished objectives from disk into the in-memory queue.
   * Only draft/active objectives are runnable; awaiting gates and terminal
   * states are skipped. Idempotent with the queue and current objective.
   */
  recover(): number {
    let recovered = 0
    for (const project of this.store.listProjects()) {
      for (const objective of this.store.listObjectives(project.id)) {
        if (objective.status !== 'draft' && objective.status !== 'active') continue
        const key = keyOf(project.id, objective.id)
        const lane = this.getLane(project.id)
        if (lane.current && keyOf(lane.current.pid, lane.current.oid) === key) continue
        if (lane.queue.some((q) => keyOf(q.pid, q.oid) === key)) continue
        this.enqueue(project.id, objective.id)
        recovered++
      }
    }
    return recovered
  }

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    this.stopped = false
    await this.heal()
    this.recover()
    try {
      while (!this.stopped) {
        let didWork = false
        for (const lane of this.lanes.values()) {
          if (lane.current) continue
          const next = lane.queue.shift()
          if (!next) continue
          didWork = true
          // Run the objective without awaiting the next lane's turn
          this.runObjective(next.pid, next.oid)
        }
        if (!didWork) {
          // Check if any lane is still running
          let anyRunning = false
          for (const lane of this.lanes.values()) {
            if (lane.current) {
              anyRunning = true
              break
            }
          }
          if (!anyRunning) {
            await this.sleep(this.pollIntervalMs)
          } else {
            // Wait a bit for running objectives to complete
            await this.sleep(50)
          }
        }
      }
    } finally {
      this.running = false
      for (const lane of this.lanes.values()) {
        lane.current = null
      }
      for (const resolve of this.stopWaiters.splice(0)) resolve()
    }
  }

  private async runObjective(pid: string, oid: string): Promise<void> {
    const key = keyOf(pid, oid)
    const lane = this.getLane(pid)

    if (this.cancelled.has(key)) {
      this.cancelled.delete(key)
      this.markAbandoned(pid, oid)
      return
    }

    lane.current = { pid, oid }
    const objective = this.store.readObjective(pid, oid)
    if (!objective) {
      lane.current = null
      return
    }
    objective.status = 'active'
    objective.updated = now()
    this.store.writeObjective(pid, objective)
    const controller = new AbortController()
    this.controllers.set(key, controller)
    let resultStatus: Objective['status'] = 'failed'
    try {
      if (objective.prompt) {
        const run = await runFlow(this.store, pid, oid, builtinPromptFlow(objective.prompt))
        resultStatus = run.status === 'completed' ? 'achieved' : 'failed'
      } else if (objective.planPath) {
        const project = this.store.readProject(pid)
        const repoDir = project?.repoPath ?? pid
        const probe = objective.acceptance[0]?.probe ?? 'plan.progress'
        const result = await continuePlanLoop(this.store, pid, oid, objective, {
          planPath: objective.planPath,
          probe,
          maxIterations: objective.maxIterations ?? 10,
          signal: controller.signal,
        })
        resultStatus = result.status
      } else {
        const project = this.store.readProject(pid)
        if (!project) throw new Error(`project ${pid} not found`)
        const flowDef = this.flowDefs[oid] ?? builtinFlow('verify', project.repoPath)
        const run = await runFlow(this.store, pid, oid, flowDef)
        if (run.status === 'completed') {
          resultStatus = 'achieved'
        } else if (run.status === 'paused') {
          const current = this.store.readObjective(pid, oid)
          resultStatus = current?.status === 'blocked' ? 'blocked' : 'awaiting'
        } else {
          resultStatus = 'failed'
        }
      }
    } catch {
      resultStatus = 'failed'
    }
    this.controllers.delete(key)
    const wasCancelled = this.cancelled.has(key)
    this.cancelled.delete(key)
    if (wasCancelled) {
      this.markAbandoned(pid, oid)
    } else {
      let nextStatus: Objective['status'] = resultStatus
      if (resultStatus === 'failed' && !this.stopped && objective.planPath) {
        const usedAttempts = this.store
          .listFlowRuns(pid, oid)
          .filter((r) => r.flowDefId === 'continue-plan-loop').length
        const maxAttempts = objective.maxAttempts ?? 1
        if (usedAttempts < maxAttempts) {
          nextStatus = 'active'
          this.store.appendDecision(
            pid,
            oid,
            newDecision(
              undefined,
              'retry',
              `plan objective failed on attempt ${usedAttempts}/${maxAttempts}; auto-retry queued after bounded delay`,
              'agent',
            ),
          )
          this.scheduleRetry(pid, oid, usedAttempts)
        } else if (maxAttempts > 1) {
          this.store.appendDecision(
            pid,
            oid,
            newDecision(
              undefined,
              'escalate',
              `plan objective failed; auto-retry attempts exhausted (${usedAttempts}/${maxAttempts})`,
              'agent',
            ),
          )
        }
      }
      // Graceful stop leaves in-flight work resumable; only explicit
      // cancel (handled above) abandons.
      if (this.stopped && nextStatus === 'failed') nextStatus = 'active'
      const updated = this.store.readObjective(pid, oid)
      if (updated) {
        updated.status = nextStatus
        updated.updated = now()
        this.store.writeObjective(pid, updated)
      }
    }
    lane.current = null
  }

  private scheduleRetry(pid: string, oid: string, usedAttempts: number): void {
    const key = keyOf(pid, oid)
    const delay = Math.min(this.retryDelayMs * Math.max(1, usedAttempts), 60_000)
    const timer = setTimeout(() => {
      this.retryTimers.delete(timer)
      if (this.stopped || this.cancelled.has(key)) return
      const latest = this.store.readObjective(pid, oid)
      if (!latest || latest.status !== 'active') return
      this.enqueue(pid, oid)
    }, delay)
    this.retryTimers.add(timer)
  }

  private markAbandoned(pid: string, oid: string): void {
    const objective = this.store.readObjective(pid, oid)
    if (objective) {
      objective.status = 'abandoned'
      objective.updated = now()
      this.store.writeObjective(pid, objective)
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}