#!/usr/bin/env tsx
import * as path from 'node:path'

import { FileStore } from '../../../packages/core/src/store.js'
import {
  newObjective,
  newProject,
} from '../../../packages/core/src/types.js'
import { builtinFlow, builtinPromptFlow } from '../../../packages/core/src/flows.js'
import { runFlow } from '../../../packages/core/src/flow.js'
import { seedModels, loadModels, saveModels, syncModels, reorderModels } from '../../../packages/core/src/models.js'
import { getPreset, renderPreset } from '../../../packages/core/src/prompts.js'
import { superviseObjective } from '../../../packages/core/src/supervise.js'
import { runPreflight } from '../../../packages/core/src/preflight.js'
import { cleanupAll, cleanupObjective, cleanupProject } from '../../../packages/core/src/retention.js'
import { continuePlanLoop } from '../../../packages/core/src/planloop.js'
import { PLAN_PROGRESS } from '../../../packages/core/src/probes.js'
import { createBus } from '../../../packages/core/src/events.js'
import { createServer } from '../../../packages/core/src/server.js'

const dataDir = process.env.AUTOFACTORY_DATA_DIR ?? path.join(process.cwd(), 'data')
const store = new FileStore(dataDir)

const [cmd, ...args] = process.argv.slice(2)

function slugify(s: string): string {
  return path
    .basename(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'project'
}

/** Split args into positionals and --flags (supports --flag value and --flag=value). */
function parseFlags(
  args: string[],
): { positionals: string[]; flags: Record<string, string | true> } {
  const positionals: string[] = []
  const flags: Record<string, string | true> = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      const name = a.slice(2, eq >= 0 ? eq : a.length)
      if (eq >= 0) {
        flags[name] = a.slice(eq + 1)
      } else if (i + 1 < args.length && !args[i + 1].startsWith('-')) {
        flags[name] = args[++i]
      } else {
        flags[name] = true
      }
    } else {
      positionals.push(a)
    }
  }
  return { positionals, flags }
}

async function main(): Promise<void> {
  switch (cmd) {
    case 'init': {
      const [repoPath] = args
      if (!repoPath) {
        console.error('usage: autofactory init <repo-path>')
        process.exit(2)
      }
      const id = slugify(repoPath)
      const project = newProject(id, id, path.resolve(repoPath))
      store.writeProject(project)
      const envModels = [
        process.env.AUTOFACTORY_MODEL ?? '',
        ...(process.env.FACTORY_FALLBACK_MODELS ?? '').split(','),
      ]
      const seeded = seedModels(
        dataDir,
        envModels.map((s) => s.trim()).filter(Boolean),
      )
      console.log(`initialized project ${id} (${project.repoPath})`)
      if (seeded.length > 0) {
        console.log(`seeded models.json with ${seeded.length} model(s)`)
      }
      break
    }
    case 'objective': {
      const { positionals, flags } = parseFlags(args)
      const [pid, oid, title, ...statementParts] = positionals
      if (!pid || !oid || !title) {
        console.error(
          'usage: autofactory objective <project> <id> <title> [statement] [--plan <path> | --prompt <text>] [--probe <name>] [--autonomy-preset <name>] [--routing-mode <mode>] [--max-iterations <n>] [--max-attempts <n>] [--deadline <YYYY-MM-DD>]',
        )
        process.exit(2)
      }
      const planFlag = typeof flags.plan === 'string' ? flags.plan : undefined
      const promptFlag = typeof flags.prompt === 'string' ? flags.prompt : undefined
      const presetId = typeof flags.preset === 'string' ? flags.preset : undefined
      if (planFlag && promptFlag) {
        console.error('objective: use either --plan or --prompt, not both')
        process.exit(2)
      }
      if (promptFlag && presetId) {
        console.error('objective: use either --prompt or --preset, not both')
        process.exit(2)
      }
      let effectivePlan = planFlag
      let effectivePrompt = promptFlag
      if (presetId) {
        const preset = getPreset(presetId)
        if (!preset) {
          console.error(`objective: unknown preset: ${presetId}`)
          process.exit(2)
        }
        if (preset.needsPlan && !planFlag) {
          console.error(`objective: preset ${presetId} requires --plan`)
          process.exit(2)
        }
        if (!preset.needsPlan && planFlag) {
          console.error(`objective: preset ${presetId} does not use --plan`)
          process.exit(2)
        }
        effectivePrompt = renderPreset(preset, { plan: planFlag ?? '' })
        effectivePlan = undefined
      }
      const project = store.readProject(pid)
      if (!project) {
        console.error(`project ${pid} not found`)
        process.exit(1)
      }
      const probe = (typeof flags.probe === 'string' ? flags.probe : PLAN_PROGRESS)
      const rawDispatch = typeof flags.dispatch === 'string' ? flags.dispatch : undefined
      const sessionDispatch =
        rawDispatch === 'fresh' || rawDispatch === 'fork' || rawDispatch === 'continue'
          ? rawDispatch
          : undefined
      const rawAutonomyPreset =
        typeof flags['autonomy-preset'] === 'string' ? flags['autonomy-preset'] : undefined
      const autonomyPreset =
        rawAutonomyPreset === 'interactive' ||
        rawAutonomyPreset === 'balanced' ||
        rawAutonomyPreset === 'flow' ||
        rawAutonomyPreset === 'overnight'
          ? rawAutonomyPreset
          : undefined
      if (rawAutonomyPreset && !autonomyPreset) {
        console.error(`objective: unknown autonomy preset: ${rawAutonomyPreset}`)
        process.exit(2)
      }
      const rawRoutingMode =
        typeof flags['routing-mode'] === 'string' ? flags['routing-mode'] : undefined
      const routingMode =
        rawRoutingMode === 'priority' ||
        rawRoutingMode === 'frugal' ||
        rawRoutingMode === 'balanced' ||
        rawRoutingMode === 'quality'
          ? rawRoutingMode
          : undefined
      if (rawRoutingMode && !routingMode) {
        console.error(`objective: unknown routing mode: ${rawRoutingMode}`)
        process.exit(2)
      }
      const qualityFloor =
        typeof flags['quality-floor'] === 'string' &&
        Number.isFinite(Number(flags['quality-floor']))
          ? Number(flags['quality-floor'])
          : undefined
      const rawAutonomy = typeof flags.autonomy === 'string' ? flags.autonomy : undefined
      const maxIterationsRaw =
        typeof flags['max-iterations'] === 'string' ? flags['max-iterations'] : undefined
      const maxAttemptsRaw =
        typeof flags['max-attempts'] === 'string' ? flags['max-attempts'] : undefined
      const parsePositiveInt = (raw: string | undefined, name: string): number | undefined => {
        if (raw === undefined) return undefined
        const value = Number(raw)
        if (!Number.isInteger(value) || value <= 0) {
          console.error(`objective: invalid ${name}: ${raw}`)
          process.exit(2)
        }
        return value
      }
      const maxIterations = parsePositiveInt(maxIterationsRaw, 'max-iterations')
      const maxAttempts = parsePositiveInt(maxAttemptsRaw, 'max-attempts')
      const deadline = typeof flags.deadline === 'string' && flags.deadline ? flags.deadline : undefined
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
        console.error(`objective: unknown autonomy level: ${rawAutonomy}`)
        process.exit(2)
      }
      const objective = newObjective(pid, oid, title, statementParts.join(' ') || title, {
        ...(effectivePlan ? { planPath: effectivePlan } : {}),
        ...(effectivePrompt ? { prompt: effectivePrompt } : {}),
        acceptance: [
          { probe, op: 'pass' as const, target: true },
        ],
        ...(sessionDispatch ? { sessionDispatch } : {}),
        ...(autonomy ? { autonomy } : {}),
        ...(autonomyPreset ? { autonomyPreset } : {}),
        ...(routingMode ? { routingMode } : {}),
        ...(qualityFloor !== undefined ? { qualityFloor } : {}),
        ...(maxIterations !== undefined ? { maxIterations } : {}),
        ...(maxAttempts !== undefined ? { maxAttempts } : {}),
        ...(deadline ? { deadline } : {}),
      })
      store.writeObjective(pid, objective)
      console.log(
        `objective ${oid} created in project ${pid} (plan=${objective.planPath ?? '-'}, prompt=${objective.prompt ? 'yes' : '-'}, probe=${probe}${sessionDispatch ? `, dispatch=${sessionDispatch}` : ''})`,
      )
      break
    }
    case 'run': {
      const [pid, oid, flowId = 'verify'] = args
      if (!pid || !oid) {
        console.error('usage: autofactory run <project> <objective> [flow-id]')
        process.exit(2)
      }
      const project = store.readProject(pid)
      if (!project) {
        console.error(`project ${pid} not found`)
        process.exit(1)
      }
      let objective = store.readObjective(pid, oid)
      if (!objective) {
        objective = newObjective(pid, oid, oid, oid)
        store.writeObjective(pid, objective)
      }
      objective.status = 'active'
      store.writeObjective(pid, objective)

      const start = Date.now()
      let runId: string | undefined
      let status: string

      if (flowId === 'supervise') {
        const result = await superviseObjective(store, pid, oid, objective, {
          probes: objective.acceptance.map((a) => a.probe),
          binary: process.env.AUTOFACTORY_OPENCODE_BIN,
        })
        runId = result.flowRunId
        status = result.status
        console.log(
          `supervise ${runId} status=${status} replans=${result.replans} baseline=${result.baselinePassed ? 'pass' : 'fail'}`,
        )
      } else if (objective.prompt) {
        const run = await runFlow(store, pid, oid, builtinPromptFlow(objective.prompt))
        runId = run.id
        status = run.status
        const objectiveAfterPrompt = store.readObjective(pid, oid)
        if (objectiveAfterPrompt) {
          objectiveAfterPrompt.status = run.status === 'completed' ? 'achieved' : 'failed'
          objectiveAfterPrompt.updated = new Date().toISOString()
          store.writeObjective(pid, objectiveAfterPrompt)
        }
        console.log(`prompt flow ${run.id} status=${run.status}`)
      } else if (objective.planPath) {
        // continue-plan-loop: lm -> plan.progress -> repeat
        const probe = objective.acceptance[0]?.probe ?? PLAN_PROGRESS
        const result = await continuePlanLoop(store, pid, oid, objective, {
          planPath: objective.planPath,
          probe,
          maxIterations: objective.maxIterations ?? 10,
        })
        runId = result.flowRunId
        status = result.status
        console.log(
          `continue-plan-loop ${runId} status=${status} iterations=${result.iterations}`,
        )
      } else {
        const flowDef = builtinFlow(flowId, project.repoPath)
        const run = await runFlow(store, pid, oid, flowDef)
        runId = run.id
        status = run.status
        const objectiveAfterFlow = store.readObjective(pid, oid)
        if (objectiveAfterFlow) {
          objectiveAfterFlow.status = run.status === 'completed' ? 'achieved' : 'failed'
          objectiveAfterFlow.updated = new Date().toISOString()
          store.writeObjective(pid, objectiveAfterFlow)
        }
        console.log(`flow ${run.id} status=${run.status}`)
        if (run.status === 'completed') {
          console.log('report: data/projects/' + pid + '/objectives/' + oid + '/report.md')
        }
      }

      const objectiveAfter = store.readObjective(pid, oid)
      console.log(`objective ${oid} status=${objectiveAfter?.status}`)
      console.log(`elapsed=${Date.now() - start} ms`)
      break
    }
    case 'status': {
      const { positionals, flags } = parseFlags(args)
      const [pid, oid] = positionals
      if (!pid || !oid) {
        console.error('usage: autofactory status <project> <objective> [--json]')
        process.exit(2)
      }
      const project = store.readProject(pid)
      if (!project) {
        console.error(`project ${pid} not found`)
        process.exit(1)
      }
      const objective = store.readObjective(pid, oid)
      if (!objective) {
        console.error(`objective ${oid} not found`)
        process.exit(1)
      }
      const flowRuns = store.listFlowRuns(pid, oid).sort(
        (a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''),
      )
      const latest = flowRuns[0]
      const data = {
        project,
        objective,
        latestRun: latest
          ? {
              id: latest.id,
              status: latest.status,
              startedAt: latest.startedAt,
              completedAt: latest.completedAt,
              cursor: latest.cursor,
            }
          : null,
        flowRuns: flowRuns.map((r) => ({ id: r.id, status: r.status })),
      }
      if (flags.json) {
        console.log(JSON.stringify(data, null, 2))
      } else {
        console.log(`project ${pid} (${project.repoPath})`)
        console.log(`objective ${oid}: status=${objective.status} plan=${objective.planPath ?? '-'}`)
        console.log(`latest run: ${latest?.id ?? '-'} status=${latest?.status ?? '-'}`)
      }
      break
    }
    case 'list': {
      for (const project of store.listProjects()) {
        console.log(`${project.id}\t${project.name}\t${project.repoPath}`)
      }
      break
    }
    case 'preflight': {
      const { positionals, flags } = parseFlags(args)
      const repoPath = positionals[0]
      const result = runPreflight({
        repoPath,
        dataDir,
        binary: typeof flags.binary === 'string' ? flags.binary : undefined,
        artifactDir:
          typeof flags['artifact-dir'] === 'string' ? flags['artifact-dir'] : undefined,
      })
      for (const check of result.checks) {
        console.log(`${check.ok ? 'ok' : 'FAIL'}\t${check.name}\t${check.detail}`)
      }
      if (!result.ok) process.exit(1)
      break
    }
    case 'models': {
      const { positionals, flags } = parseFlags(args)
      if (positionals.length > 0) {
        console.error('usage: autofactory models [--sync] [--enable <id>] [--order <id1>,<id2>,...] [--max-concurrency <id>:<n>] [--context-window <id>:<n>]')
        process.exit(2)
      }
      const sync = flags.sync === true
      const enableId =
        typeof flags.enable === 'string' && flags.enable ? flags.enable : undefined
      const orderIds =
        typeof flags.order === 'string' && flags.order
          ? flags.order.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined
      const maxConcurrencyIds =
        typeof flags['max-concurrency'] === 'string' && flags['max-concurrency']
          ? flags['max-concurrency'].split(',').map((s) => s.trim()).filter(Boolean)
          : undefined
      const contextWindowIds =
        typeof flags['context-window'] === 'string' && flags['context-window']
          ? flags['context-window'].split(',').map((s) => s.trim()).filter(Boolean)
          : undefined
      let models = loadModels(dataDir)
      if (sync) {
        models = syncModels(dataDir)
      }
      if (enableId) {
        const found = models.find((m) => m.id === enableId)
        if (!found) {
          console.error(`models: model not found: ${enableId}`)
          process.exit(1)
        }
        found.enabled = true
        saveModels(dataDir, models)
      }
      if (orderIds) {
        models = reorderModels(dataDir, orderIds)
      }
      if (maxConcurrencyIds) {
        for (const pair of maxConcurrencyIds) {
          const [id, nStr] = pair.split(':')
          if (!id || !nStr) {
            console.error(`models: invalid --max-concurrency format, expected <id>:<n>, got "${pair}"`)
            process.exit(1)
          }
          const n = Number(nStr)
          if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) {
            console.error(`models: maxConcurrency must be a positive integer, got "${nStr}"`)
            process.exit(1)
          }
          const found = models.find((m) => m.id === id)
          if (!found) {
            console.error(`models: model not found: ${id}`)
            process.exit(1)
          }
          found.maxConcurrency = n
        }
        saveModels(dataDir, models)
      }
      if (contextWindowIds) {
        for (const pair of contextWindowIds) {
          const [id, nStr] = pair.split(':')
          if (!id || !nStr) {
            console.error(`models: invalid --context-window format, expected <id>:<n>, got "${pair}"`)
            process.exit(1)
          }
          const n = Number(nStr)
          if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) {
            console.error(`models: contextWindow must be a positive integer, got "${nStr}"`)
            process.exit(1)
          }
          const found = models.find((m) => m.id === id)
          if (!found) {
            console.error(`models: model not found: ${id}`)
            process.exit(1)
          }
          found.contextWindow = n
        }
        saveModels(dataDir, models)
      }
      console.log('id\tprovider\tenabled\tquality\tpriority\tmaxConcurrency\tcontextWindow')
      for (const m of models) {
        console.log(
          `${m.id}\t${m.provider}\t${m.enabled !== false}\t${m.quality ?? ''}\t${
            m.priority ?? ''
          }\t${m.maxConcurrency ?? 1}\t${m.contextWindow ?? ''}`,
        )
      }
      break
    }
    case 'cleanup': {
      const { positionals, flags } = parseFlags(args)
      const pid = positionals[0]
      const oid = positionals[1]
      const keepRuns =
        typeof flags['keep-runs'] === 'string' && Number.isFinite(Number(flags['keep-runs']))
          ? Number(flags['keep-runs'])
          : undefined
      const keepLogs =
        typeof flags['keep-logs'] === 'string' && Number.isFinite(Number(flags['keep-logs']))
          ? Number(flags['keep-logs'])
          : undefined
      const keepScratchDays =
        typeof flags['keep-scratch-days'] === 'string' &&
        Number.isFinite(Number(flags['keep-scratch-days']))
          ? Number(flags['keep-scratch-days'])
          : undefined
      const options = { keepRuns, keepLogs, keepScratchDays }
      const result =
        pid && oid
          ? cleanupObjective(store, pid, oid, options)
          : pid
            ? cleanupProject(store, pid, options)
            : cleanupAll(store, options)
      console.log(JSON.stringify(result, null, 2))
      break
    }
    case 'serve': {
      const { positionals, flags } = parseFlags(args)
      if (positionals.length > 0) {
        console.error('usage: autofactory serve [--port <port>]')
        process.exit(2)
      }
      const port = Number(
        typeof flags.port === 'string' ? flags.port : process.env.AUTOFACTORY_PORT ?? 8093,
      )
      if (!Number.isFinite(port)) {
        console.error('serve: invalid port')
        process.exit(2)
      }
      const bus = createBus(store)
      const seeded = seedModels(
        dataDir,
        [process.env.AUTOFACTORY_MODEL ?? '', ...(process.env.FACTORY_FALLBACK_MODELS ?? '').split(',')]
          .map((s) => s.trim())
          .filter(Boolean),
      )
      if (seeded.length > 0) console.log(`seeded models.json with ${seeded.length} model(s)`)
      const server = await createServer(store, bus, { port })
      await server.start()
      console.log(`autofactory serve on http://127.0.0.1:${port} (WS /ws)`)
      await new Promise<void>((resolve) => {
        const onSignal = (): void => resolve()
        process.once('SIGTERM', onSignal)
        process.once('SIGINT', onSignal)
      })
      await server.stop()
      console.log('autofactory serve stopped')
      break
    }
    default: {
      console.log('autofactory (factory3) — control metamodel backend')
      console.log('')
      console.log(
        'usage: autofactory init <repo-path> | objective <project> <id> <title> [statement] [--plan <path> | --prompt <text> | --preset <id>] [--probe <name>] [--autonomy L0..L5] [--autonomy-preset <name>] [--routing-mode <mode>] [--max-iterations <n>] [--max-attempts <n>] | run <project> <objective> [verify|prompt|supervise] | status <project> <objective> [--json] | list | preflight [repo] | models [--sync] [--enable <id>] | cleanup [project] [objective] | serve [--port <port>]',
      )
      process.exit(0)
    }
  }
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
