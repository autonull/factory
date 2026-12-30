import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'
import { parsePlanProgress } from '../packages/core/src/plan.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-m62-'))

describe('M6.2 self-host setup', () => {
  it('registers the autofactory project and creates the complete-todo5 objective', () => {
    const store = new FileStore(path.join(root, 'selfhost'))

    // Register the project (mirrors `autofactory init /home/me/bizagent/autofactory`)
    const project = newProject(
      'autofactory',
      'autofactory',
      '/home/me/bizagent/autofactory',
    )
    store.writeProject(project)

    const readBack = store.readProject('autofactory')!
    expect(readBack.id).toBe('autofactory')
    expect(readBack.repoPath).toBe('/home/me/bizagent/autofactory')

    // Create the self-build objective (mirrors `autofactory objective autofactory complete-todo5 ... --plan TODO5.md --probe verify`)
    const objective = newObjective(
      'autofactory',
      'complete-todo5',
      'Complete TODO5 slices',
      'Implement TODO5.md slice by slice, verified by pnpm verify.',
      {
        planPath: 'TODO5.md',
        autonomy: 'L3',
        acceptance: [{ probe: 'verify', op: 'pass', target: true }],
      },
    )
    store.writeObjective('autofactory', objective)

    const readObj = store.readObjective('autofactory', 'complete-todo5')!
    expect(readObj.id).toBe('complete-todo5')
    expect(readObj.planPath).toBe('TODO5.md')
    expect(readObj.acceptance[0]).toEqual({
      probe: 'verify',
      op: 'pass',
      target: true,
    })
    expect(readObj.autonomy).toBe('L3')
  })

  it('parses TODO5.md plan checkboxes (done/total/next/complete)', () => {
    const text = fs.readFileSync(path.join('/home/me/bizagent/autofactory', 'TODO5.md'), 'utf8')
    const p = parsePlanProgress(text)

    // TODO5.md should have checkboxes; all slices including M6.2 are ticked
    expect(p.total).toBeGreaterThan(0)
    expect(p.done).toBeGreaterThan(0)
    expect(p.done).toBe(p.total)
    expect(p.complete).toBe(true)
    expect(p.next).toBeUndefined()
  })

  it('lists the self-host project and objective through the store', () => {
    const store = new FileStore(path.join(root, 'selfhost2'))
    const project = newProject('autofactory', 'autofactory', '/home/me/bizagent/autofactory')
    store.writeProject(project)

    const objective = newObjective(
      'autofactory',
      'complete-todo5',
      'Complete TODO5 slices',
      'Implement TODO5.md slice by slice.',
      { planPath: 'TODO5.md', autonomy: 'L3' },
    )
    store.writeObjective('autofactory', objective)

    const projects = store.listProjects()
    expect(projects.map((p) => p.id)).toContain('autofactory')

    const objectives = store.listObjectives('autofactory')
    expect(objectives.map((o) => o.id)).toContain('complete-todo5')

    const obj = store.readObjective('autofactory', 'complete-todo5')!
    expect(obj.planPath).toBe('TODO5.md')
  })
})
