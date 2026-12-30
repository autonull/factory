/*
events.ts — in-process event bus mirrored to events.jsonl (TODO5 §7/M3.1).

A single bus instance is shared by the CLI and the server. `emit` appends to
the store's events.jsonl and fans out to local subscribers; the server forwards
those fan-out messages over WebSocket so the dashboard can stream live.
*/

import * as fs from 'node:fs'
import { EventEmitter } from 'node:events'
import { type FileStore } from './store.js'

export interface BusEvent {
  kind: string
  at: string
  [key: string]: unknown
}

export interface Bus {
  emit(event: BusEvent): void
  on(listener: (event: BusEvent) => void): () => void
  listRecent(n: number): BusEvent[]
}

function parseJsonl<T>(filePath: string): T[] {
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as T
        } catch {
          return null
        }
      })
      .filter((x): x is T => x !== null)
  } catch {
    return []
  }
}

export function createBus(store: FileStore): Bus {
  const emitter = new EventEmitter()
  emitter.setMaxListeners(50)

  // Mirror every event appended through the store (members, runner, flows)
  // onto the bus, not only explicit bus.emit calls.
  store.onEvent((entry) => emitter.emit('event', entry as BusEvent))

  const emit = (event: BusEvent): void => {
    store.appendEvent(event)
  }

  const on = (listener: (event: BusEvent) => void): (() => void) => {
    emitter.on('event', listener)
    return () => emitter.off('event', listener)
  }

  const listRecent = (n: number): BusEvent[] => {
    const events = parseJsonl<BusEvent>(store.eventsPath())
    return events.slice(Math.max(0, events.length - n))
  }

  return { emit, on, listRecent }
}
