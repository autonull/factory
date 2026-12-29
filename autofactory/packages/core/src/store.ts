import * as fs from 'node:fs'
import * as path from 'node:path'
import { z } from 'zod'
import {
  type Objective,
  ObjectiveSchema,
  type FlowDef,
  FlowDefSchema,
  type FlowRun,
  FlowRunSchema,
  type Project,
  ProjectSchema,
  type StepRun,
  StepRunSchema,
} from './types.js'

export class FileStore {
  readonly dataDir: string

  constructor(public root: string) {
    this.dataDir = root
  }

  /* ---------- layout ---------- */
  projectsDir(): string {
    return path.join(this.dataDir, 'projects')
  }

  projectDir(pid: string): string {
    return path.join(this.projectsDir(), pid)
  }

  projectPath(pid: string): string {
    return path.join(this.projectDir(pid), 'project.json')
  }

  objectivesDir(pid: string): string {
    return path.join(this.projectDir(pid), 'objectives')
  }

  objectiveDir(pid: string, oid: string): string {
    return path.join(this.objectivesDir(pid), oid)
  }

  objectivePath(pid: string, oid: string): string {
    return path.join(this.objectiveDir(pid, oid), 'objective.json')
  }

  flowRunsDir(pid: string, oid: string): string {
    return path.join(this.objectiveDir(pid, oid), 'flow-runs')
  }

  flowRunPath(pid: string, oid: string, rid: string): string {
    return path.join(this.flowRunsDir(pid, oid), rid, 'flow-run.json')
  }

  stepsDir(pid: string, oid: string, rid: string): string {
    return path.join(this.flowRunsDir(pid, oid), rid, 'steps')
  }

  stepPath(pid: string, oid: string, rid: string, sid: string): string {
    return path.join(this.stepsDir(pid, oid, rid), `${sid}.json`)
  }

  eventsPath(): string {
    return path.join(this.dataDir, 'events.jsonl')
  }

  modelsPath(): string {
    return path.join(this.dataDir, 'models.json')
  }

  /* ---------- atomic json ---------- */
  writeJson<T>(filePath: string, data: T): void {
    const dir = path.dirname(filePath)
    fs.mkdirSync(dir, { recursive: true })
    const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`)
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, filePath)
  }

  readJson<T>(filePath: string, schema: z.ZodType<T>, defaults: Record<string, unknown> = {}): T {
    const raw = fs.readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(raw)
    return schema.parse({ ...defaults, ...parsed })
  }

  appendJsonl(filePath: string, entry: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.appendFileSync(filePath, JSON.stringify(entry) + '\n', 'utf8')
  }

  /* ---------- project ---------- */
  writeProject(project: Project): void {
    this.writeJson(this.projectPath(project.id), { ...project, updated: new Date().toISOString() })
    this.appendEvent({ kind: 'project.write', project: project.id, at: new Date().toISOString() })
  }

  readProject(pid: string): Project | undefined {
    return this.readOptional(this.projectPath(pid), ProjectSchema, { schemaVersion: 2 })
  }

  listProjects(): Project[] {
    const dir = this.projectsDir()
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir)
      .filter((id) => fs.existsSync(this.projectPath(id)))
      .map((id) => this.readProject(id)!)
  }

  /* ---------- objective ---------- */
  writeObjective(pid: string, objective: Objective): void {
    this.writeJson(this.objectivePath(pid, objective.id), {
      ...objective,
      updated: new Date().toISOString(),
    })
    this.appendEvent({
      kind: 'objective.write',
      project: pid,
      objective: objective.id,
      at: new Date().toISOString(),
    })
  }

  readObjective(pid: string, oid: string): Objective | undefined {
    return this.readOptional(this.objectivePath(pid, oid), ObjectiveSchema, {
      schemaVersion: 2,
    })
  }

  listObjectives(pid: string): Objective[] {
    const dir = this.objectivesDir(pid)
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir)
      .filter((oid) => fs.existsSync(this.objectivePath(pid, oid)))
      .map((oid) => this.readObjective(pid, oid)!)
  }

  /* ---------- flow runs ---------- */
  writeFlowRun(pid: string, oid: string, run: FlowRun): void {
    this.writeJson(this.flowRunPath(pid, oid, run.id), run)
    this.appendEvent({
      kind: 'flow-run.write',
      project: pid,
      objective: oid,
      flowRun: run.id,
      status: run.status,
      at: new Date().toISOString(),
    })
  }

  readFlowRun(pid: string, oid: string, rid: string): FlowRun | undefined {
    return this.readOptional(this.flowRunPath(pid, oid, rid), FlowRunSchema, {
      schemaVersion: 2,
    })
  }

  listFlowRuns(pid: string, oid: string): FlowRun[] {
    const dir = this.flowRunsDir(pid, oid)
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir)
      .filter((rid) => fs.existsSync(this.flowRunPath(pid, oid, rid)))
      .map((rid) => this.readFlowRun(pid, oid, rid)!)
  }

  /* ---------- step runs ---------- */
  writeStepRun(pid: string, oid: string, rid: string, stepRun: StepRun): void {
    this.writeJson(this.stepPath(pid, oid, rid, stepRun.stepId), stepRun)
    this.appendEvent({
      kind: 'step-run.write',
      flowRun: rid,
      step: stepRun.stepId,
      status: stepRun.status,
      at: new Date().toISOString(),
    })
  }

  readStepRun(pid: string, oid: string, rid: string, sid: string): StepRun | undefined {
    return this.readOptional(this.stepPath(pid, oid, rid, sid), StepRunSchema, {
      schemaVersion: 2,
    })
  }

  listStepRuns(pid: string, oid: string, rid: string): StepRun[] {
    const dir = this.stepsDir(pid, oid, rid)
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => this.readStepRun(pid, oid, rid, f.replace(/\.json$/, ''))!)
  }

  /* ---------- log ---------- */
  appendEvent(entry: unknown): void {
    this.appendJsonl(this.eventsPath(), entry)
  }

  /* ---------- internals ---------- */
  private readOptional<T>(filePath: string, schema: z.ZodType<T>, defaults: Record<string, unknown>): T | undefined {
    try {
      return this.readJson(filePath, schema, defaults)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw err
    }
  }
}
