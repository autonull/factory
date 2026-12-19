import { EventEmitter } from 'eventemitter3';
import type { SnapshotLimits } from './config.js';
import type { EventRow, Snapshot } from './store.js';

interface FactorySnapshot extends Snapshot {
  limits?: SnapshotLimits;
}

export interface FactoryEvents {
  snapshot: [data: FactorySnapshot];
  event: [data: EventRow];
  output: [data: { runId: string; text: string }];
  context: [data: { runId: string; contextTokens: number; contextWindow: number; source?: 'api' | 'cache' | 'fallback' }];
}

type FactoryHandlers = { [K in keyof FactoryEvents]: (...args: FactoryEvents[K]) => void };

const eventBus = new EventEmitter<FactoryHandlers>();

export function on<K extends keyof FactoryEvents>(event: K, listener: (...args: FactoryEvents[K]) => void) {
  eventBus.on(event, listener);
}

export function emit<K extends keyof FactoryEvents>(event: K, ...args: FactoryEvents[K]) {
  (eventBus.emit as (event: K, ...args: FactoryEvents[K]) => boolean)(event, ...args);
}
