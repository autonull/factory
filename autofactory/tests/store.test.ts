import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newProject, newObjective } from '../packages/core/src/types.js'

function freshStore() {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'af-store-'))
  const store = new FileStore(root)
  return { store, root, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }
}

afterEach(() => {
  // nothing global to clean; each test owns its dir
})

describe('FileStore', () => {
  it('round-trips a project through atomic write/read', () => {
    const { store, cleanup } = freshStore()
    try {
      const project = newProject('acme-app', 'Acme App', '/tmp/repos/acme-app')
      store.writeProject(project)

      const got = store.readProject('acme-app')
      expect(got).toBeDefined()
      expect(got!.id).toBe('acme-app')
      expect(got!.name).toBe('Acme App')
      expect(got!.schemaVersion).toBe(2)

      expect(store.listProjects().map((p) => p.id)).toEqual(['acme-app'])
    } finally {
      cleanup()
    }
  })

  it('rejects non-kebab ids', () => {
    expect(() => newProject('Bad Id', 'x', '/tmp/r')).toThrow()
    expect(() => newProject('under_score', 'x', '/tmp/r')).toThrow()
    expect(() => newProject('-leading', 'x', '/tmp/r')).toThrow()
    expect(() => newProject('trailing-', 'x', '/tmp/r')).toThrow()
  })

  it('accepts valid kebab ids', () => {
    expect(() => newProject('acme-app', 'x', '/tmp/r')).not.toThrow()
    expect(() => newProject('a', 'x', '/tmp/r')).not.toThrow()
    expect(() => newProject('acme-app-v2', 'x', '/tmp/r')).not.toThrow()
  })

  it('fills missing fields with defaults on read', () => {
    const { store, root, cleanup } = freshStore()
    try {
      fs.mkdirSync(path.dirname(store.projectPath('legacy-1')), { recursive: true })
      fs.writeFileSync(
        store.projectPath('legacy-1'),
        JSON.stringify({
          id: 'legacy-1',
          name: 'Legacy',
          repoPath: '/tmp/r',
          created: '2026-12-29T09:00:00.000Z',
          updated: '2026-12-29T09:30:00.000Z',
        }),
        'utf8',
      )
      const got = store.readProject('legacy-1')
      expect(got!.schemaVersion).toBe(2)
      expect(got!.id).toBe('legacy-1')
      expect(got!.name).toBe('Legacy')
    } finally {
      cleanup()
    }
  })

  it('objective write/read/list round-trips', () => {
    const { store, cleanup } = freshStore()
    try {
      store.writeProject(newProject('acme-app', 'Acme App', '/tmp/r'))
      const objective = newObjective('acme-app', 'fix-types', 'Fix types', 'Remove unused imports', {
        autonomy: 'L1',
      })
      store.writeObjective('acme-app', objective)

      expect(store.readObjective('acme-app', 'fix-types')?.title).toBe('Fix types')
      expect(store.listObjectives('acme-app')).toHaveLength(1)
    } finally {
      cleanup()
    }
  })

  it('appends JSONL events', () => {
    const { store, root, cleanup } = freshStore()
    try {
      fs.writeFileSync(store.eventsPath(), '', 'utf8')
      store.appendEvent({ kind: 'test.event', at: 't1' })
      store.appendEvent({ kind: 'test.event', at: 't2' })
      const lines = fs.readFileSync(store.eventsPath(), 'utf8').split('\n').filter(Boolean)
      expect(lines).toHaveLength(2)
      expect(JSON.parse(lines[0]).kind).toBe('test.event')
    } finally {
      cleanup()
    }
  })

  it('leaves no .tmp files behind', () => {
    const { store, root, cleanup } = freshStore()
    try {
      store.writeProject(newProject('acme-app', 'Acme App', '/tmp/r'))
      const tmp = fs.readdirSync(root).filter((f) => f.endsWith('.tmp'))
      expect(tmp).toHaveLength(0)
    } finally {
      cleanup()
    }
  })
})
