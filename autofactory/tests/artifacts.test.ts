import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { newObjective, newProject } from '../packages/core/src/types.js'
import {
  isVideoArtifact,
  resolveArtifactPath,
  registerArtifact,
  curateArtifact,
  pruneArtifacts,
} from '../packages/core/src/artifacts.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-artifacts-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function setup(name: string, artifacts?: { dir?: string; retentionDays?: number }) {
  const repo = path.join(root, name, 'repo')
  fs.mkdirSync(repo, { recursive: true })
  const store = new FileStore(path.join(root, name, 'data'))
  const project = newProject('proj', 'Proj', repo)
  if (artifacts) project.artifacts = artifacts
  store.writeProject(project)
  store.writeObjective('proj', newObjective('proj', 'obj', 'Obj', 'obj'))
  return { store, project, repo }
}

describe('artifact registry', () => {
  it('resolves durable repo paths from project config vs scratch', () => {
    const { store, project, repo } = setup('paths', { dir: 'out/artifacts' })
    expect(
      resolveArtifactPath(project, store, 'proj', 'obj', 'shot.png', true),
    ).toBe(path.join(repo, 'out/artifacts', 'shot.png'))
    expect(
      resolveArtifactPath(project, store, 'proj', 'obj', 'shot.png', false),
    ).toBe(path.join(store.objectiveDir('proj', 'obj'), 'scratch', 'shot.png'))
  })

  it('registers metadata with durable flag, mime/size and retention', () => {
    const { store } = setup('register', { retentionDays: 7 })
    const { artifact, absolutePath } = registerArtifact(store, 'proj', 'obj', {
      kind: 'screenshot',
      fileName: 'home.png',
      durable: true,
      mime: 'image/png',
      sizeBytes: 1234,
    })
    expect(artifact.durable).toBe(true)
    expect(artifact.keep).toBe(true)
    expect(artifact.mime).toBe('image/png')
    expect(artifact.sizeBytes).toBe(1234)
    expect(artifact.retentionUntil).toBeDefined()
    expect(absolutePath).toContain(path.join('artifacts', 'home.png'))
    expect(store.listArtifacts('proj', 'obj')).toHaveLength(1)
  })

  it('rejects durable and scratch path traversal escapes', () => {
    const { store } = setup('escape', { dir: 'artifacts' })
    expect(() => registerArtifact(store, 'proj', 'obj', {
      kind: 'log', fileName: '../outside.log', durable: true,
    })).toThrow(/escapes/)
    expect(() => registerArtifact(store, 'proj', 'obj', {
      kind: 'log', fileName: '../../outside.log', durable: false,
    })).toThrow(/escapes/)
  })

  it('never allows durable video artifacts', () => {
    const { store } = setup('video')
    expect(isVideoArtifact('recording', 'clip.mp4')).toBe(true)
    expect(isVideoArtifact('log', 'clip.webm')).toBe(true)
    expect(isVideoArtifact('screenshot', 'shot.png')).toBe(false)
    expect(() => registerArtifact(store, 'proj', 'obj', {
      kind: 'recording', fileName: 'demo.mp4', durable: true,
    })).toThrow(/video/)
    const scratch = registerArtifact(store, 'proj', 'obj', {
      kind: 'recording', fileName: 'demo.mp4', durable: false,
    })
    expect(scratch.artifact.durable).toBe(false)
    expect(scratch.absolutePath).toContain(path.join('scratch', 'demo.mp4'))
  })

  it('curates keep/discard and prunes discarded or expired artifacts', () => {
    const { store } = setup('curate', { retentionDays: 1 })
    const first = registerArtifact(store, 'proj', 'obj', {
      kind: 'log', fileName: 'a.log', durable: false,
    }).artifact
    const second = registerArtifact(store, 'proj', 'obj', {
      kind: 'log', fileName: 'b.log', durable: false,
    }).artifact

    const discarded = curateArtifact(store, 'proj', 'obj', first.id, false)
    expect(discarded?.keep).toBe(false)
    const removedDiscard = pruneArtifacts(store, 'proj', 'obj')
    expect(removedDiscard).toContain(first.id)
    expect(store.listArtifacts('proj', 'obj').map((a) => a.id)).toEqual([second.id])

    const future = Date.now() + 3 * 86_400_000
    const removedExpired = pruneArtifacts(store, 'proj', 'obj', future)
    expect(removedExpired).toContain(second.id)
    expect(store.listArtifacts('proj', 'obj')).toHaveLength(0)
  })
})
