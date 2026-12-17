import {
  createDb, recordEvent as coreRecordEvent, listEvents as coreListEvents,
  snapshot as coreSnapshot, newId, DISPATCHES,
  type ProjectRow, type TaskRow, type EventRow, type Dispatch,
} from '../../../packages/core/src/store.js';
import { config } from './config.js';

export const db = createDb(config);
export const limits = {
  totalMs: config.timeoutMs,
  firstOutputMs: config.firstOutputTimeoutMs,
  stallMs: config.stallTimeoutMs,
  autoContinue: config.autoContinue,
  contextThresholdPercent: config.contextThresholdPercent,
  contextWindowTokens: config.contextWindowTokens,
  continuePrompt: config.continuePrompt,
  maxIterations: config.maxIterations,
};

export const snapshot = (model: string) => ({ ...coreSnapshot(db, model), limits });
export const listEvents = (filters: { projectId?: string; level?: string; limit?: number } = {}) =>
  coreListEvents(db, filters);
export const recordEvent = (type: string, fields: {
  projectId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  level?: 'info' | 'warn' | 'error';
  payload?: unknown;
}) => coreRecordEvent(db, type, fields, config.eventRetention);

export { DISPATCHES, newId };
export type { ProjectRow, TaskRow, EventRow, Dispatch };
export type EventLevel = 'info' | 'warn' | 'error';