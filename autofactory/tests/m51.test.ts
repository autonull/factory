import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { runFlow } from '../packages/core/src/flow.js'
import { builtinFlow } from '../packages/core/src/flows.js'
import { authorize, compileControlModel } from '../packages/core/src/policy.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-m51-'))

function makeValidRepo(dir: string): string {
  const repo = path.join(dir, 'repo')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.writeFileSync(
    path.join(repo, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }),
    'utf8',
  )
  fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const x = 1\n', 'utf8')
  return repo
}

describe('authorize (cmd.exec allowlist)', () => {
  const allowed = { enabled: true, scope: { commands: ['pnpm', 'node'] } }
  const open = { enabled: true }

  it('allows a command in the allowlist', () => {
    expect(authorize(allowed, 'exec', 'pnpm typecheck').allowed).toBe(true)
  })

  it('denies a command not in the allowlist', () => {
    const d = authorize(allowed, 'exec', 'git push')
    expect(d.allowed).toBe(false)
    expect(d.reason).toBe('command not in allowlist')
  })

  it('denies when grant is not enabled', () => {
    expect(authorize({ enabled: false }, 'exec', 'pnpm').allowed).toBe(false)
  })

  it('allows exec when no commands allowlist is configured', () => {
    expect(authorize(open, 'exec', 'anything').allowed).toBe(true)
  })
})

describe('policy snapshot on run', () => {
  it('compiles and snapshots a policy from objective autonomy', async () => {
    const store = new FileStore(path.join(root, 'snap1'))
    const repo = makeValidRepo(path.join(root, 'snap1'))
    const project = newProject('proj', 'Proj', repo)
    store.writeProject(project)
    const objective = newObjective('proj', 'obj', 'Verify', 'tc', { autonomy: 'L3' })
    store.writeObjective('proj', objective)

    const flowDef = builtinFlow('verify', repo)
    const run = await runFlow(store, 'proj', 'obj', flowDef)

    expect(run.status).toBe('completed')
    expect(run.policy).toBeDefined()
    expect(run.policy!.grants['repo.write']?.enabled).toBe(true)
    expect(run.policy!.grants['git.push']).toBeUndefined() // push off by default
  })

  it('compileControlModel thrift preset keeps git.push off', () => {
    const model = compileControlModel('m', 'm', 'L2')
    expect(model.grants['git.push']).toBeUndefined()
  })
})
