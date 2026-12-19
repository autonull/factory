import type { Database } from 'better-sqlite3';
import type { FactoryConfig, SnapshotLimits } from './config.js';
import { recordEvent, snapshot, type EventFields, type EventRow, type Snapshot } from './store.js';
import { emit } from './events.js';

export interface EventLoggerDeps {
  db: Database;
  config: FactoryConfig;
  /** Override the snapshot broadcast shape (e.g. backend adds limits). */
  snapshot?: () => Snapshot & { limits?: SnapshotLimits };
}

/**
 * Single emission point: persist the event with the configured retention,
 * then broadcast it and the current snapshot over the WebSocket bus.
 */
export function createEventLogger(deps: EventLoggerDeps) {
  function record(type: string, fields: EventFields = {}): EventRow {
    const entry = recordEvent(deps.db, type, fields, deps.config.eventRetention);
    emit('event', entry);
    return entry;
  }

  function emitSnapshot(): void {
    emit('snapshot', deps.snapshot ? deps.snapshot() : snapshot(deps.db, deps.config.model));
  }

  return { record, emitSnapshot };
}

export type EventLogger = ReturnType<typeof createEventLogger>;
