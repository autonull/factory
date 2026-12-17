import { createDb, recordEvent as coreRecordEvent, listEvents as coreListEvents, snapshot as coreSnapshot, newId, type ProjectRow, type TaskRow, type RunRow, type EventRow, type Dispatch, DISPATCHES } from '../../../packages/core/src/store.js';
import { config } from './config.js';

export const db = createDb(config);

export function snapshot(model: string) {
  return coreSnapshot(db, model);
}

export function recordEvent(type: string, fields: {
  projectId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  level?: 'info' | 'warn' | 'error';
  payload?: unknown;
}) {
  return coreRecordEvent(db, type, fields, config.eventRetention);
}

export function listEvents(filters: { projectId?: string; level?: string; limit?: number } = {}) {
  return coreListEvents(db, filters);
}

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed';
export type TaskKind = 'plan' | 'prompt';
export type RunStatus = 'running' | 'done' | 'failed';
export type EventLevel = 'info' | 'warn' | 'error';

export interface ProjectRowExt extends ProjectRow {}
export interface TaskRowExt extends TaskRow {}
export interface RunRowExt extends RunRow {}
export interface RunWithOutput extends RunRow { output: string; }
export interface EventRowExt extends EventRow {}

export { DISPATCHES, newId };
export type { ProjectRow, TaskRow, RunRow, EventRow, Dispatch };