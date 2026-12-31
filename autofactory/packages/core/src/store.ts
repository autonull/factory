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
  type ControlModel,
  ControlModelSchema,
  type Observation,
  ObservationSchema,
  type Decision,
  DecisionSchema,
  type Proposal,
  ProposalSchema,
  type Artifact,
  ArtifactSchema,
  type Feedback,
  FeedbackSchema,
  type Usage,
  UsageSchema,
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

  private writeJsonl(filePath: string, entries: unknown[]): void {
    const dir = path.dirname(filePath)
    fs.mkdirSync(dir, { recursive: true })
    const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`)
    fs.writeFileSync(
      tmp,
      entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''),
      'utf8',
    )
    fs.renameSync(tmp, filePath)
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

  archiveObjective(pid: string, oid: string): string {
    const src = this.objectiveDir(pid, oid)
    if (!fs.existsSync(src)) throw new Error(`objective not found: ${pid}/${oid}`)
    const archiveBase = path.join(this.projectDir(pid), 'archive')
    fs.mkdirSync(archiveBase, { recursive: true })
    let dest = path.join(archiveBase, oid)
    if (fs.existsSync(dest)) dest = path.join(archiveBase, `${oid}-${Date.now()}`)
    fs.renameSync(src, dest)
    this.appendEvent({
      kind: 'objective.archive',
      project: pid,
      objective: oid,
      path: dest,
      at: new Date().toISOString(),
    })
    return dest
  }

  deleteObjective(pid: string, oid: string): void {
    const dir = this.objectiveDir(pid, oid)
    if (!fs.existsSync(dir)) throw new Error(`objective not found: ${pid}/${oid}`)
    fs.rmSync(dir, { recursive: true, force: true })
    this.appendEvent({
      kind: 'objective.delete',
      project: pid,
      objective: oid,
      at: new Date().toISOString(),
    })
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

  /* ---------- control models ---------- */
  controlModelsDir(): string {
    return path.join(this.dataDir, 'control-models')
  }

  controlModelPath(id: string): string {
    return path.join(this.controlModelsDir(), `${id}.json`)
  }

  writeControlModel(model: ControlModel): void {
    this.writeJson(this.controlModelPath(model.id), {
      ...model,
      updated: new Date().toISOString(),
    })
    this.appendEvent({
      kind: 'control-model.write',
      controlModel: model.id,
      level: model.level,
      at: new Date().toISOString(),
    })
  }

  readControlModel(id: string): ControlModel | undefined {
    return this.readOptional(this.controlModelPath(id), ControlModelSchema, {
      schemaVersion: 2,
    })
  }

  listControlModels(): ControlModel[] {
    const dir = this.controlModelsDir()
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => this.readControlModel(f.replace(/\.json$/, ''))!)
  }

  /* ---------- per-objective JSONL logs ---------- */
  objectiveLogDir(pid: string, oid: string): string {
    return path.join(this.objectiveDir(pid, oid))
  }

  observationsPath(pid: string, oid: string): string {
    return path.join(this.objectiveLogDir(pid, oid), 'observations.jsonl')
  }

  decisionsPath(pid: string, oid: string): string {
    return path.join(this.objectiveLogDir(pid, oid), 'decisions.jsonl')
  }

  proposalsPath(pid: string, oid: string): string {
    return path.join(this.objectiveLogDir(pid, oid), 'proposals.jsonl')
  }

  feedbackPath(pid: string, oid: string): string {
    return path.join(this.objectiveLogDir(pid, oid), 'feedback.jsonl')
  }

  usagePath(pid: string, oid: string): string {
    return path.join(this.objectiveLogDir(pid, oid), 'usage.jsonl')
  }

  artifactsPath(pid: string, oid: string): string {
    return path.join(this.objectiveLogDir(pid, oid), 'artifacts.jsonl')
  }

  appendObservation(pid: string, oid: string, obs: Observation): void {
    this.appendJsonl(this.observationsPath(pid, oid), obs)
    this.appendEvent({ kind: 'observation', project: pid, objective: oid, at: obs.at })
  }

  appendDecision(pid: string, oid: string, dec: Decision): void {
    this.appendJsonl(this.decisionsPath(pid, oid), dec)
    this.appendEvent({ kind: 'decision', project: pid, objective: oid, type: dec.type, at: dec.at })
  }

  appendProposal(pid: string, oid: string, prop: Proposal): void {
    this.appendJsonl(this.proposalsPath(pid, oid), prop)
    this.appendEvent({ eventKind: 'proposal', project: pid, objective: oid, kind: prop.kind, status: prop.status, at: prop.at })
  }

  appendFeedback(pid: string, oid: string, fb: Feedback): void {
    this.appendJsonl(this.feedbackPath(pid, oid), fb)
    this.appendEvent({ eventKind: 'feedback', project: pid, objective: oid, kind: fb.kind, at: fb.at })
  }

  appendUsage(pid: string, oid: string, use: Usage): void {
    this.appendJsonl(this.usagePath(pid, oid), use)
    this.appendEvent({ kind: 'usage', project: pid, objective: oid, model: use.model, at: use.at })
  }

  appendArtifact(pid: string, oid: string, art: Artifact): void {
    this.appendJsonl(this.artifactsPath(pid, oid), art)
    this.appendEvent({ eventKind: 'artifact', project: pid, objective: oid, kind: art.kind, path: art.path, at: art.at })
  }

  readJsonl<T>(filePath: string, schema: z.ZodType<T>): T[] {
    try {
      const raw = fs.readFileSync(filePath, 'utf8')
      return raw.split('\n').filter(Boolean).map((line) => schema.parse(JSON.parse(line)))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
  }

  listObservations(pid: string, oid: string): Observation[] {
    return this.readJsonl(this.observationsPath(pid, oid), ObservationSchema)
  }

  listDecisions(pid: string, oid: string): Decision[] {
    return this.readJsonl(this.decisionsPath(pid, oid), DecisionSchema)
  }

  listProposals(pid: string, oid: string): Proposal[] {
    return this.readJsonl(this.proposalsPath(pid, oid), ProposalSchema)
  }

  updateProposal(
    pid: string,
    oid: string,
    id: string,
    patch: Partial<Proposal>,
  ): Proposal | undefined {
    const items = this.listProposals(pid, oid)
    const idx = items.findIndex((p) => p.id === id)
    if (idx < 0) return undefined
    items[idx] = ProposalSchema.parse({ ...items[idx], ...patch })
    this.writeJsonl(this.proposalsPath(pid, oid), items)
    this.appendEvent({
      kind: 'proposal.update',
      project: pid,
      objective: oid,
      proposalId: id,
      status: items[idx].status,
      at: new Date().toISOString(),
    })
    return items[idx]
  }

  listFeedback(pid: string, oid: string): Feedback[] {
    return this.readJsonl(this.feedbackPath(pid, oid), FeedbackSchema)
  }

  listUsage(pid: string, oid: string): Usage[] {
    return this.readJsonl(this.usagePath(pid, oid), UsageSchema)
  }

  listArtifacts(pid: string, oid: string): Artifact[] {
    return this.readJsonl(this.artifactsPath(pid, oid), ArtifactSchema)
  }

  updateArtifact(
    pid: string,
    oid: string,
    id: string,
    patch: Partial<Artifact>,
  ): Artifact | undefined {
    const items = this.listArtifacts(pid, oid)
    const idx = items.findIndex((a) => a.id === id)
    if (idx < 0) return undefined
    items[idx] = ArtifactSchema.parse({ ...items[idx], ...patch })
    this.writeJsonl(this.artifactsPath(pid, oid), items)
    this.appendEvent({
      kind: 'artifact.update',
      project: pid,
      objective: oid,
      artifactId: id,
      keep: items[idx].keep,
      at: new Date().toISOString(),
    })
    return items[idx]
  }

  replaceArtifacts(pid: string, oid: string, artifacts: Artifact[]): void {
    this.writeJsonl(this.artifactsPath(pid, oid), artifacts)
  }

  /* ---------- log ---------- */
  private eventListeners: Array<(entry: unknown) => void> = []

  /** Subscribe to events appended anywhere through this store. */
  onEvent(listener: (entry: unknown) => void): () => void {
    this.eventListeners.push(listener)
    return () => {
      this.eventListeners = this.eventListeners.filter((l) => l !== listener)
    }
  }

  appendEvent(entry: unknown): void {
    this.appendJsonl(this.eventsPath(), entry)
    for (const listener of this.eventListeners) {
      try {
        listener(entry)
      } catch {
        // listener failures must not break the writer
      }
    }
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
