import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { FileStore } from '../packages/core/src/store.js'
import { createBus } from '../packages/core/src/events.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-events-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('createBus', () => {
  it('emits to listeners and appends to events.jsonl', () => {
    const store = new FileStore(path.join(root, 'bus1'))
    const bus = createBus(store)
    const received: unknown[] = []
    const stop = bus.on((event) => received.push(event))

    bus.emit({ kind: 'project.write', project: 'p1', at: 't1' })
    bus.emit({ kind: 'objective.write', project: 'p1', objective: 'o1', at: 't2' })

    expect(received).toEqual([
      { kind: 'project.write', project: 'p1', at: 't1' },
      { kind: 'objective.write', project: 'p1', objective: 'o1', at: 't2' },
    ])

    const events = fs.readFileSync(store.eventsPath(), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    expect(events).toEqual([
      { kind: 'project.write', project: 'p1', at: 't1' },
      { kind: 'objective.write', project: 'p1', objective: 'o1', at: 't2' },
    ])

    stop()
    bus.emit({ kind: 'project.write', project: 'p1', at: 't3' })
    expect(received).toHaveLength(2) // no longer receiving after stop
  })

  it('listRecent returns the last n events', () => {
    const store = new FileStore(path.join(root, 'bus2'))
    const bus = createBus(store)
    for (let i = 0; i < 5; i++) {
      bus.emit({ kind: 'event', index: i, at: `t${i}` })
    }
    expect(bus.listRecent(2).map((e) => e.index)).toEqual([3, 4])
    expect(bus.listRecent(100).length).toBe(5)
  })
})
