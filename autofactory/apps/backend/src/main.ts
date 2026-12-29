#!/usr/bin/env tsx
import * as fs from 'node:fs'
import * as path from 'node:path'
import { FileStore } from '../../../packages/core/src/store.ts'
import { newProject } from '../../../packages/core/src/types.ts'

const dataDir = process.env.AUTOFACTORY_DATA_DIR ?? path.join(process.cwd(), 'data')
const store = new FileStore(dataDir)

const [cmd, ...args] = process.argv.slice(2)

function slugify(repoPath: string): string {
  return path.basename(repoPath)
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
    case 'list': {
      for (const project of store.listProjects()) {
        console.log(`${project.id}\t${project.name}\t${project.repoPath}`)
      }
      break
    }
    default: {
      console.log('autofactory (factory3) — control metamodel backend')
      console.log('')
      console.log('usage: autofactory init <repo-path> | list')
      process.exit(0)
    }
  }
}

void fs.existsSync(dataDir)
main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
