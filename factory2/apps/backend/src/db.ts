import {
  createDb, listEvents as coreListEvents,
  snapshot as coreSnapshot, newId, DISPATCHES, requireProject, requireTask,
  seedModelQueue, addModelRow, addModels, clearAllModels, removeModelRow, setModelEnabled, reorderModels,
  reorderTasks, requireModel, clearModelCooldown, modelHealth,
  type EventFields, type Dispatch, type TaskRow,
} from '../../../packages/core/src/store.js';
import { limitsOf, type SnapshotLimits } from '../../../packages/core/src/config.js';
import { config } from './config.js';

export const db = createDb();
seedModelQueue(db, [config.model, ...config.fallbackModels]);
export const limits: SnapshotLimits = limitsOf(config);

export const snapshot = (model: string) => ({ ...coreSnapshot(db, model), limits });
export const listEvents = (filters: Parameters<typeof coreListEvents>[1]) => coreListEvents(db, filters);
export const health = () => modelHealth(db);

export {
  DISPATCHES, newId, requireProject, requireTask, addModelRow, addModels, clearAllModels, removeModelRow,
  setModelEnabled, reorderModels, reorderTasks, requireModel, clearModelCooldown,
};
export type { EventFields, Dispatch, TaskRow };
