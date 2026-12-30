#!/usr/bin/env tsx
import * as path from 'node:path'

import { FileStore } from '../../../packages/core/src/store.ts'
import {
  newObjective,
  newProject,
} from '../../../packages/core/src/types.js'
import { builtinFlow } from '../../../packages/core/src/flows.js'
import { runFlow } from '../../../packages/core/src/flow.js'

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
      console.log(`initialized project ${id} (${project.repoPath})`)
      break
    }
    case 'objective': {
      const [pid, oid, title, ...rest] = args
      if (!pid || !oid || !title) {
        console.error('usage: autofactory objective <project> <id> <title> [statement]')
        process.exit(2)
      }
      const project = store.readProject(pid)
      if (!project) {
        console.error(`project ${pid} not found`)
        process.exit(1)
      }
      const objective = newObjective(pid, oid, title, rest.join(' ') || title)
      store.writeObjective(pid, objective)
      console.log(`objective ${oid} created in project ${pid}`)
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

      const flowDef = builtinFlow(flowId, project.repoPath)
      const run = await runFlow(store, pid, oid, flowDef)
      console.log(`flow ${run.id} status=${run.status}`)
      if (run.status === 'completed') {
        console.log('report: data/projects/' + pid + '/objectives/' + oid + '/report.md')
      }
      break
    }
    case 'list': {
      for (const project of store.listProjects()) {
        console.log(`${project.id}\t${project.name}\t${project.repoPath}`)
      }
      break
    }
    default: {
      console.log('autofactory (factory3) — control metamodel backend')
      console.log('')
      console.log('usage: autofactory init <repo-path> | objective <project> <id> <title> [statement] | run <project> <objective> [flow-id] | list')
      process.exit(0)
    }
  }
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
