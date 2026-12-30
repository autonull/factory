import { describe, it, expect, afterAll } from 'vitest'
import {
  parsePlanProgress,
  readPlanProgress,
  findTodoPlans,
  type PlanProgress,
} from '../packages/core/src/plan.js'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'

describe('parsePlanProgress', () => {
  it('empty text => zero progress', () => {
    expect(parsePlanProgress('')).toEqual({
      done: 0,
      total: 0,
      next: undefined,
      complete: false,
    })
  })

  it('counts checked / unchecked and reports next', () => {
    const text = [
      '# Plan',
      '',
      '- [x] first item',
      '- [ ] second item',
      '- [X] third item',
      '- [ ] fourth item',
      'not a checkbox',
      '   - [ ] indented unchecked',
    ].join('\n')
    const p = parsePlanProgress(text)
    expect(p.done).toBe(2)
    expect(p.total).toBe(5) // indented item counts too
    expect(p.next).toBe('second item')
    expect(p.complete).toBe(false)
  })

  it('complete when all checked and total > 0', () => {
    expect(parsePlanProgress('- [x] only one').complete).toBe(true)
    expect(parsePlanProgress('- [x] a\n- [X] b').complete).toBe(true)
  })

  it('not complete when total is 0 even though done is 0', () => {
    expect(parsePlanProgress('nothing here').complete).toBe(false)
  })

  it('next is undefined when everything is checked', () => {
    expect(parsePlanProgress('- [x] a\n- [x] b').next).toBeUndefined()
  })

  it('strips surrounding whitespace from item text', () => {
    expect(parsePlanProgress('- [x] spaced ').next).toBeUndefined()
    expect(parsePlanProgress('- [ ] spaced ').next).toBe('spaced ')
  })
})

describe('readPlanProgress', () => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'af-plan-'))
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

  it('reads a plan file from disk', () => {
    const file = path.join(root, 'TODO5.md')
    fs.writeFileSync(file, '- [x] done\n- [ ] todo\n', 'utf8')
    const p = readPlanProgress(file)
    expect(p.done).toBe(1)
    expect(p.total).toBe(2)
    expect(p.next).toBe('todo')
  })
})

describe('findTodoPlans', () => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'af-todo-'))
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

  it('detects top-level TODO*.md files, sorted', () => {
    fs.writeFileSync(path.join(root, 'TODO5.md'), '', 'utf8')
    fs.writeFileSync(path.join(root, 'TODO1.md'), '', 'utf8')
    fs.writeFileSync(path.join(root, 'README.md'), '', 'utf8')
    fs.writeFileSync(path.join(root, 'notes.todo.md'), '', 'utf8')
    fs.writeFileSync(path.join(root, 'TODO8.oc.md'), 'handoff note', 'utf8')
    const sub = path.join(root, 'sub')
    fs.mkdirSync(sub)
    fs.writeFileSync(path.join(sub, 'TODO.md'), '', 'utf8')

    const found = findTodoPlans(root)
    expect(found.map((f) => path.basename(f))).toEqual(['TODO1.md', 'TODO5.md'])
    expect(found.every((f) => f.startsWith(root))).toBe(true)
  })

  it('returns empty for a missing dir', () => {
    expect(findTodoPlans(path.join(root, 'does-not-exist'))).toEqual([])
  })
})
