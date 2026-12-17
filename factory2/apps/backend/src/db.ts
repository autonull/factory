import {
  createDb, recordEvent as coreRecordEvent, listEvents as coreListEvents,
  snapshot as coreSnapshot, newId, DISPATCHES, requireProject, requireTask,
  type EventFields, type Dispatch, type TaskRow,
} from '../../../packages/core/src/store.js';
import { limitsOf, type SnapshotLimits } from '../../../packages/core/src/config.js';
import { config } from './config.js';

export const db = createDb();
export const limits: SnapshotLimits = limitsOf(config);

export const snapshot = (model: string) => ({ ...coreSnapshot(db, model), limits });
export const listEvents = (filters: Parameters<typeof coreListEvents>[1]) => coreListEvents(db, filters);
export const recordEvent = (type: string, fields: EventFields = {}) =>
  coreRecordEvent(db, type, fields, config.eventRetention);

export { DISPATCHES, newId, requireProject, requireTask };
export type { EventFields, Dispatch, TaskRow };
