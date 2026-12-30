/*
runner.ts — single-threaded FIFO runner + recovery (TODO5 §7/M3.2).

Owns a queue of runnable objectives (oldest first) and runs them one at a
time: continue-plan-loop when the objective has a planPath, otherwise the
built-in verify flow. Objective status moves active -> achieved/failed based
on the flow result. `retry` re-enqueues an objective (new FlowRun, same
session); `remove` marks it abandoned.

On start, any FlowRun left `running` from a previous crash is healed to
`abandoned` so the queue cannot stay stuck. `stop` finishes the in-flight
objective then drains no further queue items (the runner does not kill an
in-flight LM process mid-step in v1; that is the opencode process boundary).
*/

import { FileStore } from './store.js'
import { continuePlanLoop } from './planloop.js'
import { runFlow } from './flow.js'
import { builtinFlow } from './flows.js'
import { newObjective, now, type Objective } from './types.js'

export interface RunnerOptions {
  pollIntervalMs?: number
}

export interface QueuedObjective {
  pid: string
  oid: string
}

export class Runner {
  private readonly store: FileStore
  private readonly pollIntervalMs: number
  private readonly queue: QueuedObjective[] = []
  private stopped = false
  private running = false
  private current: QueuedObjective | null = null

  constructor(store: FileStore, options: RunnerOptions = {}) {
    this.store = store
    this.pollIntervalMs = options.pollIntervalMs ?? 500
  }

  enqueue(pid: string, oid: string): void {
    this.queue.push({ pid, oid })
  }

  getCurrent(): QueuedObjective | null {
    return this.current
  }

  getQueue(): QueuedObjective[] {
    return [...this.queue]
  }

  isRunning(): boolean {
    return this.running
  }

  stop(): void {
    this.stopped = true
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

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    this.stopped = false
    await this.heal()

    while (!this.stopped) {
      const next = this.queue.shift()
      if (!next) {
        await this.sleep(this.pollIntervalMs)
        continue
      }
      await this.runObjective(next.pid, next.oid)
    }

    this.running = false
    this.current = null
  }

  private async runObjective(pid: string, oid: string): Promise<void> {
    this.current = { pid, oid }
    const objective = this.store.readObjective(pid, oid)
    if (!objective) {
      this.current = null
      return
    }

    objective.status = 'active'
    objective.updated = now()
    this.store.writeObjective(pid, objective)

    let resultStatus: 'achieved' | 'failed' = 'failed'
    try {
      if (objective.planPath) {
        const project = this.store.readProject(pid)
        const repoDir = project?.repoPath ?? pid
        const probe = objective.acceptance[0]?.probe ?? 'plan.progress'
        const result = await continuePlanLoop(this.store, pid, oid, objective, {
          planPath: objective.planPath,
          probe,
          maxIterations: 10,
        })
        resultStatus = result.status
      } else {
        const project = this.store.readProject(pid)
        if (!project) throw new Error(`project ${pid} not found`)
        const flowDef = builtinFlow('verify', project.repoPath)
        const run = await runFlow(this.store, pid, oid, flowDef)
        resultStatus = run.status === 'completed' ? 'achieved' : 'failed'
      }
    } catch {
      resultStatus = 'failed'
    }

    const updated = this.store.readObjective(pid, oid)
    if (updated) {
      updated.status = resultStatus
      updated.updated = now()
      this.store.writeObjective(pid, updated)
    }

    this.current = null
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
